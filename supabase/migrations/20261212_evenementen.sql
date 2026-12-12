-- ============================================================================
--  20261212_evenementen.sql: eigen inschrijvingen voor groepsevenementen
--
--  Draaien: Supabase → SQL Editor → New query → dit hele bestand plakken → Run.
--  Alles loopt in één transactie: faalt één stap, dan verandert er niets.
--  Mag opnieuw gedraaid worden (idempotent).
--
--  Waarom: de BBQ, de Bidongfeesten en het Kubb-toernooi gebruikten Google
--  Forms. Inschrijven gebeurt voortaan op de website zelf, beheerd in het
--  portaal door groepsleiding en het nieuwe gedeelde account "evenementen".
--
--  Wat het doet:
--    1. event_forms: een inschrijfformulier, altijd gekoppeld aan een
--       kalenderitem. Rubrieken met artikelen (prijs, jetons) en extra vragen
--       staan als JSONB in het formulier zelf.
--    2. event_registrations: één inschrijving per gezin/groep, met een vaste
--       kopie van de gekozen artikelen en prijzen op het moment van inschrijven.
--    3. next_event_registration_number(): geeft per formulier het volgende
--       volgnummer (voor de mededeling, bv. BBQ27-042), zonder dubbels.
--    4. portal_account_secrets: rol "evenementen" toegelaten (4de gedeeld account).
--    5. RLS aan, geen policies, geen rechten voor anon/authenticated
--       (enkel de server met de service_role-sleutel kan erbij).
-- ============================================================================

BEGIN;

-- ── 1. Inschrijfformulieren ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.event_forms (
  id                text          NOT NULL DEFAULT ('evf_' || gen_random_uuid()),
  -- RESTRICT: een kalenderitem met een formulier kan niet zomaar weg.
  calendar_id       text          NOT NULL REFERENCES public.calendar(id) ON DELETE RESTRICT,
  slug              text          NOT NULL,                     -- publieke URL: /evenementen/<slug>
  title             text          NOT NULL,
  intro             text          NOT NULL DEFAULT '',          -- tekst boven het formulier
  confirmation_text text          NOT NULL DEFAULT '',          -- extra tekst na inschrijven (pagina + mail)
  status            text          NOT NULL DEFAULT 'concept',   -- concept | open | gesloten
  closes_on         date,                                       -- inschrijven kan t/m deze dag (NULL = geen deadline)
  ref_prefix        text          NOT NULL,                     -- mededeling = <prefix>-<nr>, bv. BBQ27-042
  bank_iban         text          NOT NULL DEFAULT '',
  allow_pay_on_site boolean       NOT NULL DEFAULT true,        -- ook "betalen aan de kassa" aanbieden
  -- [{id, title, description, type: 'aantal'|'keuze', required, items: [{id, name, description, price, jetons}]}]
  sections          jsonb         NOT NULL DEFAULT '[]'::jsonb,
  -- [{id, label, help, type: 'text'|'textarea', required}]
  fields            jsonb         NOT NULL DEFAULT '[]'::jsonb,
  next_number       integer       NOT NULL DEFAULT 0,           -- laatst uitgedeeld volgnummer
  sheet_token       text          NOT NULL DEFAULT replace(gen_random_uuid()::text, '-', ''), -- geheim: live CSV voor Google Sheets
  created_at        timestamptz   NOT NULL DEFAULT now(),
  updated_at        timestamptz   NOT NULL DEFAULT now(),
  CONSTRAINT event_forms_pkey PRIMARY KEY (id),
  CONSTRAINT event_forms_slug_key UNIQUE (slug),
  CONSTRAINT event_forms_ref_prefix_key UNIQUE (ref_prefix),
  CONSTRAINT event_forms_sheet_token_key UNIQUE (sheet_token),
  CONSTRAINT event_forms_status_check CHECK (status IN ('concept', 'open', 'gesloten')),
  CONSTRAINT event_forms_slug_format CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  CONSTRAINT event_forms_ref_prefix_format CHECK (ref_prefix ~ '^[A-Z0-9]{2,10}$')
);

CREATE INDEX IF NOT EXISTS event_forms_calendar_idx ON public.event_forms USING btree (calendar_id);


-- ── 2. Inschrijvingen ──────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.event_registrations (
  id              text           NOT NULL DEFAULT ('evr_' || gen_random_uuid()),
  -- RESTRICT: een formulier met inschrijvingen kan niet zomaar weg.
  form_id         text           NOT NULL REFERENCES public.event_forms(id) ON DELETE RESTRICT,
  number          integer        NOT NULL,
  reference       text           NOT NULL,                      -- betaalmededeling, bv. BBQ27-042 (vrije mededeling)
  voornaam        text           NOT NULL,
  naam            text           NOT NULL,
  email           text           NOT NULL DEFAULT '',            -- '' mag bij manueel toegevoegde inschrijvingen
  -- Vaste kopie: [{item_id, section_id, section, name, price, quantity, jetons}]
  lines           jsonb          NOT NULL DEFAULT '[]'::jsonb,
  -- [{id, label, value}]
  answers         jsonb          NOT NULL DEFAULT '[]'::jsonb,
  total           numeric(10,2)  NOT NULL DEFAULT 0,
  jetons          integer        NOT NULL DEFAULT 0,
  payment_choice  text           NOT NULL DEFAULT 'overschrijving', -- wat de inschrijver koos
  status          text           NOT NULL DEFAULT 'open',            -- open | betaald | geannuleerd
  paid_via        text,                                              -- hoe er effectief betaald werd
  note            text           NOT NULL DEFAULT '',                -- interne notitie (enkel portaal)
  source          text           NOT NULL DEFAULT 'online',          -- online | manueel
  created_at      timestamptz    NOT NULL DEFAULT now(),
  updated_at      timestamptz    NOT NULL DEFAULT now(),
  CONSTRAINT event_registrations_pkey PRIMARY KEY (id),
  CONSTRAINT event_registrations_form_number_key UNIQUE (form_id, number),
  CONSTRAINT event_registrations_payment_choice_check CHECK (payment_choice IN ('overschrijving', 'ter_plaatse')),
  CONSTRAINT event_registrations_status_check CHECK (status IN ('open', 'betaald', 'geannuleerd')),
  CONSTRAINT event_registrations_paid_via_check CHECK (paid_via IS NULL OR paid_via IN ('overschrijving', 'cash', 'payconiq')),
  CONSTRAINT event_registrations_source_check CHECK (source IN ('online', 'manueel'))
);

CREATE INDEX IF NOT EXISTS event_registrations_form_idx ON public.event_registrations USING btree (form_id);


-- ── 3. Volgnummer per formulier ────────────────────────────────────────────
-- Atomair: de UPDATE vergrendelt de rij, dus twee gelijktijdige inschrijvingen
-- krijgen nooit hetzelfde nummer. Een mislukte inschrijving laat hooguit een
-- nummer over, dat is geen probleem.
CREATE OR REPLACE FUNCTION public.next_event_registration_number(p_form_id text)
RETURNS integer
LANGUAGE sql
SET search_path = public
AS $$
  UPDATE public.event_forms
  SET next_number = next_number + 1
  WHERE id = p_form_id
  RETURNING next_number;
$$;

REVOKE ALL ON FUNCTION public.next_event_registration_number(text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.next_event_registration_number(text) TO service_role;


-- ── 4. Vierde gedeeld account: evenementen ─────────────────────────────────
ALTER TABLE public.portal_account_secrets DROP CONSTRAINT IF EXISTS portal_account_secrets_role_check;
ALTER TABLE public.portal_account_secrets ADD CONSTRAINT portal_account_secrets_role_check
  CHECK (role IN ('leiding', 'groepsleiding', 'webshop', 'evenementen'));


-- ── 5. Rechten ─────────────────────────────────────────────────────────────
ALTER TABLE public.event_forms          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_registrations  ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.event_forms         FROM anon, authenticated;
REVOKE ALL ON public.event_registrations FROM anon, authenticated;

COMMIT;

-- ── Controle (apart draaien na de migratie) ────────────────────────────────
-- SELECT table_name, column_name, data_type FROM information_schema.columns
--   WHERE table_name IN ('event_forms', 'event_registrations') ORDER BY table_name, ordinal_position;
-- SELECT tablename, rowsecurity FROM pg_tables WHERE tablename LIKE 'event_%';
-- SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'portal_account_secrets_role_check';
