-- ============================================================================
--  20261212b_verhuur.sql: verhuur van het lokaal in eigen beheer (fase 1)
--
--  Draaien: Supabase → SQL Editor → New query → dit hele bestand plakken → Run.
--  Alles loopt in één transactie: faalt één stap, dan verandert er niets.
--  Mag opnieuw gedraaid worden (idempotent).
--
--  Waarom: op de website was niet te zien of het lokaal vrij is, waardoor
--  verhuur@ en de groepsleiding overspoeld werden met mails. De
--  verhuurverantwoordelijke zet voortaan zelf periodes te huur in het portaal;
--  de website toont ze met hun status (vrij / in optie / bezet) en de prijzen.
--  Zie PLAN_VERHUUR.md.
--
--  Wat het doet:
--    1. rental_periods: de periodes die te huur staan. Periodes kunnen elkaar
--       nooit overlappen (de databank weigert het), dus dubbel verhuren kan niet.
--    2. rental_settings: één rij met tarieven, forfaits, waarborg, EGW-tarieven,
--       rekeningnummer, reglement en het geheime token van de iCal-feed.
--    3. portal_account_secrets: rol "verhuur" toegelaten (5de gedeeld account).
--    4. RLS aan, geen policies, geen rechten voor anon/authenticated
--       (enkel de server met de service_role-sleutel kan erbij).
-- ============================================================================

BEGIN;

-- ── 1. Periodes ────────────────────────────────────────────────────────────
-- Een periode loopt van aankomst (eerste nacht) tot vertrek (dag van vertrek,
-- geen nacht meer). Nachten = vertrek - aankomst.
CREATE TABLE IF NOT EXISTS public.rental_periods (
  id          text         NOT NULL DEFAULT ('rp_' || gen_random_uuid()),
  arrival     date         NOT NULL,
  departure   date         NOT NULL,
  -- true = enkel als geheel te huur; false = huurder kiest data binnen de periode
  whole_only  boolean      NOT NULL DEFAULT true,
  min_nights  integer      NOT NULL DEFAULT 1,
  status      text         NOT NULL DEFAULT 'te_huur',   -- concept | te_huur | in_optie | bezet
  group_name  text         NOT NULL DEFAULT '',          -- intern: wie huurt (bij in optie / bezet)
  note        text         NOT NULL DEFAULT '',          -- interne notitie (enkel portaal)
  created_at  timestamptz  NOT NULL DEFAULT now(),
  updated_at  timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT rental_periods_pkey PRIMARY KEY (id),
  CONSTRAINT rental_periods_dates_check CHECK (departure > arrival),
  CONSTRAINT rental_periods_min_nights_check CHECK (min_nights >= 1),
  CONSTRAINT rental_periods_status_check CHECK (status IN ('concept', 'te_huur', 'in_optie', 'bezet')),
  -- Geen twee periodes op dezelfde nacht. '[)' = vertrekdag telt niet mee, dus
  -- een periode mag starten op de vertrekdag van de vorige.
  CONSTRAINT rental_periods_no_overlap EXCLUDE USING gist (daterange(arrival, departure, '[)') WITH &&)
);

CREATE INDEX IF NOT EXISTS rental_periods_arrival_idx ON public.rental_periods USING btree (arrival);


-- ── 2. Instellingen (één rij) ──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.rental_settings (
  id                 integer        NOT NULL DEFAULT 1,
  price_pp_night     numeric(8,2)   NOT NULL DEFAULT 0,      -- prijs per persoon per nacht
  min_persons        integer        NOT NULL DEFAULT 0,      -- minimum aangerekend aantal personen per nacht
  max_persons        integer        NOT NULL DEFAULT 100,
  -- [{id, label, amount, per: 'verblijf'|'nacht'}], bv. afval, gebruikskosten
  forfaits           jsonb          NOT NULL DEFAULT '[]'::jsonb,
  deposit            numeric(8,2)   NOT NULL DEFAULT 0,      -- waarborg
  -- [{id, label, unit, price}], bv. elektriciteit per kWh, water per m³
  egw_rates          jsonb          NOT NULL DEFAULT '[]'::jsonb,
  bank_iban          text           NOT NULL DEFAULT 'BE28 7370 2296 7320',  -- rekening van de vzw (niet de groepskas)
  reglement_url      text           NOT NULL DEFAULT '',      -- huishoudelijk reglement (PDF)
  public_note        text           NOT NULL DEFAULT '',      -- bv. "Nieuwe periodes voor najaar 2027 verschijnen in januari."
  ics_token          text           NOT NULL DEFAULT replace(gen_random_uuid()::text, '-', ''), -- geheim: /api/verhuur/ics/[token]
  updated_at         timestamptz    NOT NULL DEFAULT now(),
  CONSTRAINT rental_settings_pkey PRIMARY KEY (id),
  CONSTRAINT rental_settings_single_row CHECK (id = 1)
);

INSERT INTO public.rental_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;


-- ── 3. Vijfde gedeeld account: verhuur ─────────────────────────────────────
ALTER TABLE public.portal_account_secrets DROP CONSTRAINT IF EXISTS portal_account_secrets_role_check;
ALTER TABLE public.portal_account_secrets ADD CONSTRAINT portal_account_secrets_role_check
  CHECK (role IN ('leiding', 'groepsleiding', 'webshop', 'evenementen', 'verhuur'));


-- ── 4. Rechten ─────────────────────────────────────────────────────────────
ALTER TABLE public.rental_periods   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rental_settings  ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rental_periods  FROM anon, authenticated;
REVOKE ALL ON public.rental_settings FROM anon, authenticated;

COMMIT;

-- ── Controle (apart draaien na de migratie) ────────────────────────────────
-- SELECT table_name, column_name, data_type FROM information_schema.columns
--   WHERE table_name IN ('rental_periods', 'rental_settings') ORDER BY table_name, ordinal_position;
-- SELECT tablename, rowsecurity FROM pg_tables WHERE tablename LIKE 'rental_%';
-- SELECT id, bank_iban, length(ics_token) AS token_lengte FROM public.rental_settings;
-- SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'portal_account_secrets_role_check';
