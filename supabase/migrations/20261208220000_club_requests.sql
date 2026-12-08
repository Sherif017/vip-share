-- Pré-inscription : « Quel club veux-tu voir sur K-RÉ ? »
--
-- Migration purement ADDITIVE : une nouvelle table, aucune table, colonne
-- ou fonction existante n'est modifiée.
--
-- Données personnelles (e-mail) : aucun accès public. RLS activée et tous
-- les droits retirés à anon/authenticated ; seules les routes serveur
-- (service_role) lisent et écrivent.
begin;

create table if not exists public.club_requests (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  city text not null,
  club_name text not null,
  -- Clés normalisées (accents, casse, articles) pour regrouper les demandes
  -- qui désignent le même club. Calculées par l'application.
  city_key text not null,
  club_key text not null,
  source text,
  consented_at timestamptz not null default now(),
  status text not null default 'new',
  created_at timestamptz not null default now(),
  constraint club_requests_email_lower check (email = lower(email)),
  constraint club_requests_email_len check (char_length(email) between 5 and 254),
  constraint club_requests_city_len check (char_length(city) between 1 and 80),
  constraint club_requests_club_len check (char_length(club_name) between 1 and 120),
  constraint club_requests_keys_not_empty check (char_length(city_key) > 0 and char_length(club_key) > 0),
  constraint club_requests_status_check check (status in ('new', 'contacted')),
  constraint club_requests_source_len check (source is null or char_length(source) <= 40),
  constraint club_requests_unique_request unique (email, city_key, club_key)
);

create index if not exists club_requests_group_idx
  on public.club_requests (city_key, club_key);

alter table public.club_requests enable row level security;

revoke all on table public.club_requests from anon, authenticated;
grant select, insert, update, delete on table public.club_requests to service_role;

commit;
