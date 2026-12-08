-- Regle K-RE : un remboursement rend au client le PRIX VIP (vip_subtotal_cents)
-- et ne rend PAS les frais de service. Stripe ne restitue pas ses propres frais
-- sur un remboursement ; les frais de service couvrent ce cout.
--
-- Migration additive : aucune table, colonne ou donnee n'est modifiee.
-- Deux fonctions sont reecrites a partir de leur definition ACTIVE
-- (CREATE OR REPLACE conserve les droits existants) :
--   * prepare_full_payment_refunds   : le montant du remboursement prepare
--                                      devient vip_subtotal_cents ; un
--                                      remboursement deja termine n'est jamais
--                                      modifie par un nouvel appel.
--   * complete_full_payment_refund   : controle p_amount = vip_subtotal_cents.
-- Chaque remplacement echoue bruyamment s'il ne trouve pas son texte cible.

do $migration$
declare
  v_def text;
  v_new text;
begin

  -- ------------------------------------------------------------
  -- 1. prepare_full_payment_refunds
  -- ------------------------------------------------------------
  select pg_get_functiondef(p.oid)
  into v_def
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname = 'prepare_full_payment_refunds';

  if v_def is null then
    raise exception 'prepare_full_payment_refunds introuvable.';
  end if;

  v_new := replace(
    v_def,
    't.total_customer_cents,',
    't.vip_subtotal_cents,'
  );

  if v_new = v_def then
    raise exception 'prepare_full_payment_refunds : insertion du montant introuvable.';
  end if;

  v_def := v_new;

  v_new := regexp_replace(
    v_def,
    'amount =\s+excluded\.amount,',
    'amount = case when vip_refunds.status = ''refunded'' then vip_refunds.amount else excluded.amount end,'
  );

  if v_new = v_def then
    raise exception 'prepare_full_payment_refunds : clause de mise a jour du montant introuvable.';
  end if;

  execute v_new;

  -- ------------------------------------------------------------
  -- 2. complete_full_payment_refund
  -- ------------------------------------------------------------
  select pg_get_functiondef(p.oid)
  into v_def
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname = 'complete_full_payment_refund';

  if v_def is null then
    raise exception 'complete_full_payment_refund introuvable.';
  end if;

  v_new := replace(
    v_def,
    'p_amount <> t.total_customer_cents',
    'p_amount <> t.vip_subtotal_cents'
  );

  if v_new = v_def then
    raise exception 'complete_full_payment_refund : controle du montant introuvable.';
  end if;

  execute v_new;

end
$migration$;
