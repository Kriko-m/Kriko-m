-- =============================================================================
-- 20261208_security.sql — beveiliging (review §2)
--
-- Uitvoeren in: Supabase → SQL Editor → New query → plakken → Run.
-- Het script is idempotent (mag 2× gedraaid worden), BEHALVE stap 1: elke run
-- maakt nieuwe agenda-tokens aan (leiding moet dan opnieuw abonneren).
--
-- Achtergrond: de website gebruikt de publieke anon-sleutel enkel om in te
-- loggen. Alle data loopt server-side via de service role (die RLS omzeilt).
-- Policies voor anon/authenticated zijn dus overbodig en enkel een risico:
-- de policy "settings SELECT USING (true)" liet iedereen met de (publieke)
-- anon-sleutel de ICS-tokens lezen via de REST-API.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. ICS-tokens vernieuwen (de oude zijn gelekt via /portaal en de REST-API).
--    Gevolg: elke leiding moet de leiding-/GRL-agenda opnieuw toevoegen via
--    Portaal → Agenda → "Abonneren". Oude abonnementen krijgen "Geen toegang".
-- -----------------------------------------------------------------------------
update public.settings
set
  leiding_ics_token       = replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
  groepsleiding_ics_token = replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
where id = 1;


-- -----------------------------------------------------------------------------
-- 2. RLS: alle policies in het public-schema schrappen + RLS overal aan.
--    Zonder policies kunnen anon/authenticated niets lezen of schrijven;
--    de service role (server) werkt gewoon verder.
-- -----------------------------------------------------------------------------
do $$
declare
  pol record;
  tbl record;
begin
  for pol in
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname = 'public'
  loop
    execute format('drop policy if exists %I on %I.%I', pol.policyname, pol.schemaname, pol.tablename);
  end loop;

  for tbl in
    select tablename from pg_tables where schemaname = 'public'
  loop
    execute format('alter table public.%I enable row level security', tbl.tablename);
  end loop;
end $$;

-- Extra slot op de deur: geen rechtstreekse tabeltoegang voor de publieke rollen.
revoke all on all tables in schema public from anon, authenticated;


-- -----------------------------------------------------------------------------
-- 3. Versleutelde portaalwachtwoorden (bekijkbaar door groepsleiding).
--    Inhoud = AES-256-GCM-versleuteld met PORTAL_PASSWORD_KEY (staat in Vercel,
--    NIET in de database). Enkel de service role kan erbij.
-- -----------------------------------------------------------------------------
create table if not exists public.portal_account_secrets (
  role         text primary key check (role in ('leiding', 'groepsleiding', 'webshop')),
  password_enc text not null,
  updated_at   timestamptz not null default now()
);
alter table public.portal_account_secrets enable row level security;
revoke all on public.portal_account_secrets from anon, authenticated;


-- -----------------------------------------------------------------------------
-- 4. Rate limiting voor /api/orders en /api/contact (zie lib/rate-limit.ts).
--    Sleutels bevatten enkel een HMAC-hash van het IP-adres, nooit het IP zelf.
--    Rijen ouder dan 1 dag worden automatisch opgeruimd.
-- -----------------------------------------------------------------------------
create table if not exists public.rate_limits (
  key          text        not null,
  window_start timestamptz not null,
  count        integer     not null default 0,
  primary key (key, window_start)
);
alter table public.rate_limits enable row level security;
revoke all on public.rate_limits from anon, authenticated;

-- Telt één verzoek in het huidige tijdvenster. Geeft true terug zolang de
-- limiet niet overschreden is.
create or replace function public.hit_rate_limit(p_key text, p_window_seconds integer, p_limit integer)
returns boolean
language plpgsql
set search_path = public
as $$
declare
  v_window timestamptz;
  v_count  integer;
begin
  v_window := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);

  insert into public.rate_limits (key, window_start, count)
  values (p_key, v_window, 1)
  on conflict (key, window_start) do update set count = public.rate_limits.count + 1
  returning count into v_count;

  -- Af en toe oude rijen opruimen (goedkoop, tabel blijft klein).
  if random() < 0.05 then
    delete from public.rate_limits where window_start < now() - interval '1 day';
  end if;

  return v_count <= p_limit;
end;
$$;

revoke all on function public.hit_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.hit_rate_limit(text, integer, integer) to service_role;


-- -----------------------------------------------------------------------------
-- 5. Controle (alleen lezen) — draai na de rest:
-- -----------------------------------------------------------------------------
-- a) Moet LEEG zijn (geen policies meer in public):
--    select tablename, policyname, roles, cmd from pg_policies where schemaname = 'public';
--
-- b) Policies op storage (bestanden). Verwacht: leeg. Staat hier iets met
--    roles {anon} of {public} en cmd INSERT/UPDATE/DELETE, meld het dan.
--    select policyname, roles, cmd, qual, with_check from pg_policies where schemaname = 'storage';
--
-- c) Na het openen van Portaal → Portaalinstellingen door groepsleiding (met
--    PORTAL_PASSWORD_KEY ingesteld) moeten hier 3 rijen staan:
--    select role, updated_at from public.portal_account_secrets order by role;
--
-- d) En moet portal_password overal false zijn (platte tekst gewist):
--    select email, raw_user_meta_data ? 'portal_password' as heeft_platte_tekst
--    from auth.users where email like '%@kriko-m.be' order by email;
