-- Connexion Stripe souple : séparer le RATTACHEMENT d'un compte de son
-- ACTIVATION FINANCIÈRE.
--
-- Migration purement ADDITIVE sur le plan des données : aucune colonne ni
-- aucune fonction existante n'est supprimée ou modifiée. Les garde-fous
-- financiers existants (ouverture des ventes, règlement des soirées,
-- transferts) continuent de lire stripe_charges_enabled /
-- stripe_payouts_enabled exactement comme avant.
--
-- Contenu :
--   1. stripe_account_snapshot : instantané du compte (diagnostic).
--   2. link_club_stripe_oauth_account_v2 : rattache un compte même s'il
--      n'est pas encore opérationnel, SANS forcer les drapeaux financiers.
--      L'ancienne fonction est conservée telle quelle.
--   3. reset_club_stripe_connection : permet de repartir de zéro tant
--      qu'aucun argent n'est en jeu.
--   4. Garde-fou : plus aucune NOUVELLE réservation à acompte.
begin;

-- ======================================================================
-- 1. INSTANTANÉ DU COMPTE STRIPE (privé)
-- ======================================================================

alter table public.clubs
  add column if not exists stripe_account_snapshot jsonb;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'clubs_stripe_account_snapshot_is_object'
      and conrelid = 'public.clubs'::regclass
  ) then
    alter table public.clubs
      add constraint clubs_stripe_account_snapshot_is_object
      check (
        stripe_account_snapshot is null
        or jsonb_typeof(stripe_account_snapshot) = 'object'
      );
  end if;
end;
$$;

comment on column public.clubs.stripe_account_snapshot is
  'Instantane normalise du compte Stripe (pays, capacites, informations demandees). Sert uniquement a expliquer a l''organisateur ce qui manque. Ne decide JAMAIS d''une operation financiere : seuls stripe_charges_enabled / stripe_payouts_enabled le font. Colonne privee : la table clubs n''expose en lecture publique qu''une liste blanche de colonnes.';

-- ======================================================================
-- 2. RATTACHEMENT D'UN COMPTE OAUTH (v2)
-- ======================================================================
--
-- Différences avec la v1 :
--   - p_ready (calculé par le serveur) remplace le forçage à true de
--     stripe_charges_enabled / stripe_payouts_enabled. Un compte relié
--     mais pas encore validé par Stripe n'ouvre AUCUNE vente.
--   - un compte OAuth non opérationnel, sans historique financier, peut
--     être remplacé par un autre (erreur de sélection, compte inadapté).
--   - un compte Express en cours de vérification (informations déjà
--     soumises) peut lui aussi être remplacé.
-- Tout le reste (permissions, état OAuth consommé, verrous, révocations,
-- unicité du compte, session obsolète) est identique à la v1.

create or replace function public.link_club_stripe_oauth_account_v2(
  p_club_id uuid,
  p_user_id uuid,
  p_expected_account_id text,
  p_stripe_account_id text,
  p_state_id uuid,
  p_ready boolean,
  p_details_submitted boolean,
  p_snapshot jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_club public.clubs%rowtype;
  v_state public.stripe_oauth_states%rowtype;
  v_has_history boolean;
begin

  -- 1. Verification des parametres

  if p_stripe_account_id is null
     or p_stripe_account_id !~ '^acct_[A-Za-z0-9]+$'
  then
    raise exception 'Compte Stripe invalide.'
      using errcode = '22023';
  end if;

  if p_ready is null or p_details_submitted is null then
    raise exception 'Etat Stripe invalide.'
      using errcode = '22023';
  end if;

  if p_snapshot is not null and jsonb_typeof(p_snapshot) <> 'object' then
    raise exception 'Instantane Stripe invalide.'
      using errcode = '22023';
  end if;

  -- 2. Verification des permissions

  if p_user_id is null or not (
    exists (
      select 1
      from public.profiles
      where id = p_user_id
        and role = 'manager'
    )
    or exists (
      select 1
      from public.club_memberships
      where user_id = p_user_id
        and club_id = p_club_id
        and role = 'admin'
        and status = 'active'
    )
  ) then
    raise exception 'Acces refuse.'
      using errcode = '42501';
  end if;

  -- 3. Verification de la session OAuth consommee

  select *
  into v_state
  from public.stripe_oauth_states
  where id = p_state_id
    and club_id = p_club_id
    and user_id = p_user_id
    and expected_account_id
        is not distinct from p_expected_account_id
    and consumed_at is not null
    and expires_at > clock_timestamp()
  for update;

  if not found then
    raise exception 'Session OAuth invalide.'
      using errcode = '55000';
  end if;

  -- 4. Verrou partage avec le traitement des revocations

  perform pg_advisory_xact_lock(
    hashtextextended(
      'kre:stripe:oauth:' || p_stripe_account_id,
      0
    )
  );

  -- 5. Refuser toute revocation pendant la tentative OAuth

  if exists (
    select 1
    from public.stripe_oauth_revocations
    where stripe_account_id = p_stripe_account_id
      and revoked_at + interval '1 second'
          > v_state.created_at
  ) then
    raise exception 'Revocation Stripe pendant la connexion.'
      using errcode = '55000';
  end if;

  -- 6. Verrouillage du club

  select *
  into v_club
  from public.clubs
  where id = p_club_id
  for update;

  if not found then
    raise exception 'Club introuvable.';
  end if;

  -- 7. Protection contre les modifications concurrentes

  if v_club.stripe_account_id
     is distinct from p_expected_account_id
  then
    raise exception 'Le compte Stripe du club a change.'
      using errcode = '55000';
  end if;

  select exists (
    select 1
    from public.payment_transactions
    where club_id = p_club_id
  )
  into v_has_history;

  -- 8. Regles de rattachement

  if v_club.stripe_connection_type = 'oauth' then

    if v_club.stripe_oauth_revoked_at is not null then

      -- Reconnexion apres revocation : uniquement le meme compte,
      -- meme avec un historique financier (comportement inchange).
      if v_club.stripe_account_id
         is distinct from p_stripe_account_id
      then
        raise exception 'Reconnexion Stripe non autorisee.'
          using errcode = '55000';
      end if;

    else

      -- Compte OAuth actif : remplacable uniquement si NI les paiements NI
      -- les versements ne sont actives et qu'aucun argent n'a circule.
      if v_club.stripe_charges_enabled is true
         or v_club.stripe_payouts_enabled is true
         or v_has_history
      then
        raise exception 'Reconnexion Stripe non autorisee.'
          using errcode = '55000';
      end if;

    end if;

  else

    -- Compte Express ou aucun compte : remplacable tant qu'il n'est
    -- pas operationnel et sans historique financier. Avoir deja soumis
    -- ses informations (verification en cours) n'est plus bloquant.
    if v_club.stripe_charges_enabled is true
       or v_club.stripe_payouts_enabled is true
       or v_club.stripe_onboarding_status = 'complete'
    then
      raise exception 'Ce compte Stripe ne peut pas etre remplace.'
        using errcode = '55000';
    end if;

    if v_has_history then
      raise exception 'Ce club possede deja un historique financier.'
        using errcode = '55000';
    end if;

  end if;

  -- 9. Protection contre les doubles associations

  if exists (
    select 1
    from public.clubs
    where stripe_account_id = p_stripe_account_id
      and id <> p_club_id
  ) then
    raise exception 'Ce compte Stripe est deja associe.'
      using errcode = '23505';
  end if;

  -- 10. Interdire une ancienne session apres une reconnexion

  if v_club.stripe_oauth_connected_at is not null
     and v_club.stripe_oauth_connected_at >= v_state.created_at
  then
    raise exception 'Session OAuth obsolete.'
      using errcode = '55000';
  end if;

  -- 11. Association. Les drapeaux financiers refletent l'etat REEL
  --     valide par le serveur : vrais uniquement si le compte est pret.

  update public.clubs
  set
    stripe_account_id = p_stripe_account_id,
    stripe_connection_type = 'oauth',
    stripe_oauth_connected_at = v_state.created_at,
    stripe_oauth_revoked_at = null,
    stripe_onboarding_status =
      case when p_ready then 'complete' else 'pending' end,
    stripe_charges_enabled = p_ready,
    stripe_payouts_enabled = p_ready,
    stripe_details_submitted = p_details_submitted,
    stripe_account_snapshot = p_snapshot,
    stripe_account_updated_at = clock_timestamp()
  where id = p_club_id;

  return jsonb_build_object(
    'success', true,
    'club_id', p_club_id,
    'stripe_account_id', p_stripe_account_id,
    'ready', p_ready
  );

end;
$$;

revoke all on function public.link_club_stripe_oauth_account_v2(
  uuid, uuid, text, text, uuid, boolean, boolean, jsonb
) from public, anon, authenticated;

grant execute on function public.link_club_stripe_oauth_account_v2(
  uuid, uuid, text, text, uuid, boolean, boolean, jsonb
) to service_role;

-- ======================================================================
-- 3. REPARTIR DE ZERO (tant qu'aucun argent n'est en jeu)
-- ======================================================================
--
-- Debloque un organisateur qui a relie un mauvais compte ou un compte
-- inadapte : le club revient a l'etat « paiements non actives » et peut
-- choisir de nouveau entre compte existant et compte dedie K-RE.
--
-- Refuse si le club a un historique financier (meme une tentative de
-- paiement en attente) ou si son compte est deja operationnel.

create or replace function public.reset_club_stripe_connection(
  p_club_id uuid,
  p_user_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_club public.clubs%rowtype;
begin

  if p_user_id is null or not (
    exists (
      select 1
      from public.profiles
      where id = p_user_id
        and role = 'manager'
    )
    or exists (
      select 1
      from public.club_memberships
      where user_id = p_user_id
        and club_id = p_club_id
        and role = 'admin'
        and status = 'active'
    )
  ) then
    raise exception 'Acces refuse.'
      using errcode = '42501';
  end if;

  select *
  into v_club
  from public.clubs
  where id = p_club_id
  for update;

  if not found then
    raise exception 'Club introuvable.';
  end if;

  if v_club.stripe_account_id is null then
    return jsonb_build_object('success', true, 'reset', false);
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(
      'kre:stripe:oauth:' || v_club.stripe_account_id,
      0
    )
  );

  if exists (
    select 1
    from public.payment_transactions
    where club_id = p_club_id
  ) then
    raise exception 'Ce club possede deja un historique financier.'
      using errcode = '55000';
  end if;

  if v_club.stripe_charges_enabled is true
     or v_club.stripe_payouts_enabled is true
  then
    raise exception 'Ce compte Stripe est deja operationnel.'
      using errcode = '55000';
  end if;

  update public.clubs
  set
    stripe_account_id = null,
    stripe_connection_type = null,
    stripe_onboarding_status = 'not_started',
    stripe_charges_enabled = false,
    stripe_payouts_enabled = false,
    stripe_details_submitted = false,
    stripe_oauth_connected_at = null,
    stripe_oauth_revoked_at = null,
    stripe_account_snapshot = null,
    stripe_account_updated_at = clock_timestamp()
  where id = p_club_id;

  return jsonb_build_object(
    'success', true,
    'reset', true,
    'previous_account_id', v_club.stripe_account_id
  );

end;
$$;

revoke all on function public.reset_club_stripe_connection(uuid, uuid)
  from public, anon, authenticated;

grant execute on function public.reset_club_stripe_connection(uuid, uuid)
  to service_role;

-- ======================================================================
-- 4. GARDE-FOU : PLUS DE NOUVELLE RESERVATION A ACOMPTE
-- ======================================================================
--
-- create_vip_reservation (modele historique « acompte + restant sur
-- place ») ne verifie pas l'etat Stripe du club et ne conserve aucun
-- snapshot de commission. L'interface ne l'utilise plus, mais la route
-- /api/reservations reste appelable directement. Ce declencheur ferme
-- definitivement la creation de NOUVELLES reservations a acompte, au
-- niveau de la base, quel que soit le code appelant.
--
-- N'AFFECTE PAS : la lecture, la confirmation, le remboursement, le
-- suivi des reservations a acompte deja existantes (UPDATE), ni la
-- reprise d'une tentative existante (create_vip_reservation renvoie
-- alors la ligne existante sans rien inserer).
--
-- Echappatoire explicite et limitee a la transaction courante, pour les
-- jeux de donnees de test : select set_config('kre.allow_legacy_deposit_insert','on',true);

create or replace function public.block_new_legacy_deposit_reservations()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.payment_model = 'legacy_deposit'
     and coalesce(
           current_setting('kre.allow_legacy_deposit_insert', true),
           'off'
         ) <> 'on'
  then
    raise exception
      'Ce parcours de reservation n''est plus disponible. Utilisez le paiement integral.'
      using errcode = '55000';
  end if;

  return new;
end;
$$;

create or replace trigger block_new_legacy_deposit_reservations
  before insert on public.reservations
  for each row
  execute function public.block_new_legacy_deposit_reservations();

commit;
