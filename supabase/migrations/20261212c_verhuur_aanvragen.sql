-- ============================================================================
--  20261212c_verhuur_aanvragen.sql: verhuur fase 2 (aanvragen op de site)
--
--  Draaien: Supabase → SQL Editor → New query → dit hele bestand plakken → Run.
--  Vereist: 20261212b_verhuur.sql. Alles in één transactie, mag opnieuw gedraaid worden.
--
--  Waarom: groepen vragen een vrije periode voortaan aan via een formulier op
--  /verhuur in plaats van te mailen. Een aanvraag zet de periode meteen "in
--  optie" (wie eerst komt, eerst maalt). De verhuurverantwoordelijke keurt goed,
--  stuurt het contract zelf per mail en zet de aanvraag op "bevestigd" als het
--  getekende contract terug is. Wie een periode in optie wil, kan zich laten
--  verwittigen als ze terug vrijkomt. Zie PLAN_VERHUUR.md.
--
--  Wat het doet:
--    1. rental_settings: e-mailadres voor meldingen + termijn voor het contract.
--    2. rental_requests: de aanvragen (nummer VH-0001, status, groep, contact,
--       aantallen, vaste kopie van de prijs, geheime code voor de statuspagina).
--       Per periode hoogstens één lopende aanvraag (unieke index).
--    3. rental_watchers: "mail me als deze periode vrijkomt" (enkel een mailadres).
--    4. rental_request_create(): reserveert een vrije periode en maakt de
--       aanvraag in één keer. Bij een periode met vrije data wordt het gekozen
--       stuk afgesplitst; de rest blijft vrij.
--    5. rental_request_set_status(): zet een aanvraag op een nieuwe status en
--       houdt de periode in lijn (in optie / bezet / terug vrij). Een vrijgekomen
--       stuk wordt weer samengevoegd met vrije buren.
--    6. RLS aan, geen policies, geen rechten voor anon/authenticated.
-- ============================================================================

BEGIN;

-- ── 1. Extra instellingen ──────────────────────────────────────────────────
ALTER TABLE public.rental_settings ADD COLUMN IF NOT EXISTS notify_email  text    NOT NULL DEFAULT '';  -- leeg = settings.verhuur_email
ALTER TABLE public.rental_settings ADD COLUMN IF NOT EXISTS contract_days integer NOT NULL DEFAULT 14;  -- contract terug binnen X dagen


-- ── 2. Aanvragen ───────────────────────────────────────────────────────────
CREATE SEQUENCE IF NOT EXISTS public.rental_request_number_seq START 1;

CREATE TABLE IF NOT EXISTS public.rental_requests (
  id                     text          NOT NULL DEFAULT ('rr_' || gen_random_uuid()),
  number                 integer       NOT NULL DEFAULT nextval('public.rental_request_number_seq'::regclass),
  reference              text          GENERATED ALWAYS AS (
                           'VH-' || CASE WHEN number < 10000 THEN lpad(number::text, 4, '0') ELSE number::text END
                         ) STORED,
  -- Periode die deze aanvraag vasthoudt. SET NULL: een afgesloten aanvraag blijft
  -- bewaard als de periode later verwijderd wordt (de API blokkeert dat bij lopende aanvragen).
  period_id              text          REFERENCES public.rental_periods(id) ON DELETE SET NULL,
  arrival                date          NOT NULL,
  departure              date          NOT NULL,
  status                 text          NOT NULL DEFAULT 'nieuw',
  group_name             text          NOT NULL,
  group_type             text          NOT NULL DEFAULT '',
  group_city             text          NOT NULL DEFAULT '',
  members                integer       NOT NULL DEFAULT 0,       -- leden
  leaders                integer       NOT NULL DEFAULT 0,       -- leiding
  contact_first          text          NOT NULL,
  contact_last           text          NOT NULL,
  contact_email          text          NOT NULL,
  contact_phone          text          NOT NULL DEFAULT '',
  campfire               boolean       NOT NULL DEFAULT false,   -- kampvuur aangevraagd
  remarks                text          NOT NULL DEFAULT '',
  -- Vaste kopie van de prijs bij het aanvragen: {price_pp_night, min_persons, nights,
  -- persons, charged_persons, rent, forfaits: [{label, amount}], total, deposit}
  price                  jsonb         NOT NULL DEFAULT '{}'::jsonb,
  -- Hoe de periode er vóór de aanvraag uitzag, om ze bij vrijgeven te herstellen.
  restore                jsonb         NOT NULL DEFAULT '{}'::jsonb,
  status_token           text          NOT NULL DEFAULT replace(gen_random_uuid()::text, '-', ''),
  huur_betaald           boolean       NOT NULL DEFAULT false,
  waarborg_betaald       boolean       NOT NULL DEFAULT false,
  note                   text          NOT NULL DEFAULT '',      -- interne notitie
  reglement_accepted_at  timestamptz,
  approved_at            timestamptz,
  contract_sent_at       timestamptz,
  confirmed_at           timestamptz,
  closed_at              timestamptz,                            -- geweigerd / ingetrokken
  created_at             timestamptz   NOT NULL DEFAULT now(),
  updated_at             timestamptz   NOT NULL DEFAULT now(),
  CONSTRAINT rental_requests_pkey PRIMARY KEY (id),
  CONSTRAINT rental_requests_number_key UNIQUE (number),
  CONSTRAINT rental_requests_status_token_key UNIQUE (status_token),
  CONSTRAINT rental_requests_dates_check CHECK (departure > arrival),
  CONSTRAINT rental_requests_status_check CHECK (status IN
    ('nieuw', 'goedgekeurd', 'contract_verstuurd', 'bevestigd', 'afgehandeld', 'geweigerd', 'ingetrokken'))
);

-- Per periode hoogstens één lopende aanvraag.
CREATE UNIQUE INDEX IF NOT EXISTS rental_requests_one_active_per_period
  ON public.rental_requests (period_id)
  WHERE status IN ('nieuw', 'goedgekeurd', 'contract_verstuurd', 'bevestigd', 'afgehandeld');
CREATE INDEX IF NOT EXISTS rental_requests_arrival_idx ON public.rental_requests USING btree (arrival);


-- ── 3. "Mail me als het vrijkomt" ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.rental_watchers (
  id          text         NOT NULL DEFAULT ('rw_' || gen_random_uuid()),
  period_id   text         NOT NULL REFERENCES public.rental_periods(id) ON DELETE CASCADE,
  email       text         NOT NULL,   -- altijd in kleine letters
  created_at  timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT rental_watchers_pkey PRIMARY KEY (id),
  CONSTRAINT rental_watchers_period_email_key UNIQUE (period_id, email)
);


-- ── 4. Aanvraag maken (periode reserveren) ─────────────────────────────────
-- Fouten (SQLSTATE P0001, tekst = code): periode_niet_gevonden, periode_niet_vrij, data_ongeldig.
CREATE OR REPLACE FUNCTION public.rental_request_create(
  p_period_id text,
  p_arrival   date,
  p_departure date,
  p_data      jsonb
)
RETURNS public.rental_requests
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  p        public.rental_periods;
  v_target text;
  r        public.rental_requests;
BEGIN
  SELECT * INTO p FROM public.rental_periods WHERE id = p_period_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'periode_niet_gevonden'; END IF;
  IF p.status <> 'te_huur' THEN RAISE EXCEPTION 'periode_niet_vrij'; END IF;

  IF p.whole_only THEN
    IF p_arrival <> p.arrival OR p_departure <> p.departure THEN RAISE EXCEPTION 'data_ongeldig'; END IF;
    UPDATE public.rental_periods
      SET status = 'in_optie', group_name = COALESCE(p_data->>'group_name', ''), updated_at = now()
      WHERE id = p.id;
    v_target := p.id;
  ELSE
    IF p_arrival < p.arrival OR p_departure > p.departure OR p_departure <= p_arrival
       OR (p_departure - p_arrival) < p.min_nights THEN
      RAISE EXCEPTION 'data_ongeldig';
    END IF;
    IF p_arrival = p.arrival AND p_departure = p.departure THEN
      UPDATE public.rental_periods
        SET status = 'in_optie', whole_only = true, group_name = COALESCE(p_data->>'group_name', ''), updated_at = now()
        WHERE id = p.id;
      v_target := p.id;
    ELSE
      -- Splitsen: eerst de oude periode weg (anders botst de overlap-regel), dan
      -- de vrije rest ervoor/erna en het gekozen stuk in optie.
      DELETE FROM public.rental_periods WHERE id = p.id;
      IF p_arrival > p.arrival THEN
        INSERT INTO public.rental_periods (arrival, departure, whole_only, min_nights, status, note)
        VALUES (p.arrival, p_arrival, false, p.min_nights, 'te_huur', p.note);
      END IF;
      INSERT INTO public.rental_periods (arrival, departure, whole_only, min_nights, status, group_name, note)
      VALUES (p_arrival, p_departure, true, 1, 'in_optie', COALESCE(p_data->>'group_name', ''), p.note)
      RETURNING id INTO v_target;
      IF p_departure < p.departure THEN
        INSERT INTO public.rental_periods (arrival, departure, whole_only, min_nights, status, note)
        VALUES (p_departure, p.departure, false, p.min_nights, 'te_huur', p.note);
      END IF;
    END IF;
  END IF;

  INSERT INTO public.rental_requests (
    period_id, arrival, departure, group_name, group_type, group_city, members, leaders,
    contact_first, contact_last, contact_email, contact_phone, campfire, remarks, price, restore,
    reglement_accepted_at
  ) VALUES (
    v_target, p_arrival, p_departure,
    COALESCE(p_data->>'group_name', ''), COALESCE(p_data->>'group_type', ''), COALESCE(p_data->>'group_city', ''),
    COALESCE((p_data->>'members')::integer, 0), COALESCE((p_data->>'leaders')::integer, 0),
    COALESCE(p_data->>'contact_first', ''), COALESCE(p_data->>'contact_last', ''),
    COALESCE(p_data->>'contact_email', ''), COALESCE(p_data->>'contact_phone', ''),
    COALESCE((p_data->>'campfire')::boolean, false), COALESCE(p_data->>'remarks', ''),
    COALESCE(p_data->'price', '{}'::jsonb),
    jsonb_build_object('whole_only', p.whole_only, 'min_nights', p.min_nights),
    now()
  )
  RETURNING * INTO r;
  RETURN r;
END;
$$;


-- ── 5. Status van een aanvraag wijzigen ────────────────────────────────────
-- Fouten (SQLSTATE P0001): aanvraag_niet_gevonden, aanvraag_afgesloten, status_ongeldig.
CREATE OR REPLACE FUNCTION public.rental_request_set_status(p_request_id text, p_status text)
RETURNS public.rental_requests
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  r      public.rental_requests;
  p      public.rental_periods;
  b      public.rental_periods;
  v_from date;
  v_to   date;
BEGIN
  IF p_status NOT IN ('nieuw', 'goedgekeurd', 'contract_verstuurd', 'bevestigd', 'afgehandeld', 'geweigerd', 'ingetrokken') THEN
    RAISE EXCEPTION 'status_ongeldig';
  END IF;

  SELECT * INTO r FROM public.rental_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'aanvraag_niet_gevonden'; END IF;
  -- Geweigerd of ingetrokken is definitief: de periode kan intussen al door iemand anders gevraagd zijn.
  IF r.status IN ('geweigerd', 'ingetrokken') THEN RAISE EXCEPTION 'aanvraag_afgesloten'; END IF;
  IF r.status = p_status THEN RETURN r; END IF;

  UPDATE public.rental_requests SET
    status           = p_status,
    approved_at      = CASE WHEN p_status = 'goedgekeurd' AND approved_at IS NULL THEN now() ELSE approved_at END,
    contract_sent_at = CASE WHEN p_status = 'contract_verstuurd' THEN now() ELSE contract_sent_at END,
    confirmed_at     = CASE WHEN p_status = 'bevestigd' AND confirmed_at IS NULL THEN now() ELSE confirmed_at END,
    closed_at        = CASE WHEN p_status IN ('geweigerd', 'ingetrokken') THEN now() ELSE closed_at END,
    updated_at       = now()
  WHERE id = r.id
  RETURNING * INTO r;

  IF r.period_id IS NULL THEN RETURN r; END IF;
  SELECT * INTO p FROM public.rental_periods WHERE id = r.period_id FOR UPDATE;
  IF NOT FOUND THEN RETURN r; END IF;

  IF p_status IN ('nieuw', 'goedgekeurd', 'contract_verstuurd') THEN
    UPDATE public.rental_periods SET status = 'in_optie', group_name = r.group_name, updated_at = now() WHERE id = p.id;
  ELSIF p_status IN ('bevestigd', 'afgehandeld') THEN
    UPDATE public.rental_periods SET status = 'bezet', group_name = r.group_name, updated_at = now() WHERE id = p.id;
    -- Definitief verhuurd: wachtenden hoeven niets meer te horen.
    DELETE FROM public.rental_watchers WHERE period_id = p.id;
  ELSE
    -- Terug vrij, zoals de periode vóór de aanvraag was.
    UPDATE public.rental_periods SET
      status     = 'te_huur',
      group_name = '',
      whole_only = COALESCE((r.restore->>'whole_only')::boolean, p.whole_only),
      min_nights = COALESCE((r.restore->>'min_nights')::integer, p.min_nights),
      updated_at = now()
    WHERE id = p.id
    RETURNING * INTO p;

    -- Een stuk van een periode met vrije data: weer samenvoegen met vrije buren.
    IF NOT p.whole_only THEN
      v_from := p.arrival;
      v_to   := p.departure;
      SELECT * INTO b FROM public.rental_periods
        WHERE departure = p.arrival AND status = 'te_huur' AND NOT whole_only AND min_nights = p.min_nights FOR UPDATE;
      IF FOUND THEN
        v_from := b.arrival;
        DELETE FROM public.rental_periods WHERE id = b.id;
      END IF;
      SELECT * INTO b FROM public.rental_periods
        WHERE arrival = p.departure AND status = 'te_huur' AND NOT whole_only AND min_nights = p.min_nights FOR UPDATE;
      IF FOUND THEN
        v_to := b.departure;
        DELETE FROM public.rental_periods WHERE id = b.id;
      END IF;
      IF v_from <> p.arrival OR v_to <> p.departure THEN
        UPDATE public.rental_periods SET arrival = v_from, departure = v_to, updated_at = now() WHERE id = p.id;
      END IF;
    END IF;
  END IF;

  RETURN r;
END;
$$;

REVOKE ALL ON FUNCTION public.rental_request_create(text, date, date, jsonb) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.rental_request_set_status(text, text)        FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rental_request_create(text, date, date, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.rental_request_set_status(text, text)        TO service_role;


-- ── 6. Rechten ─────────────────────────────────────────────────────────────
ALTER TABLE public.rental_requests  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rental_watchers  ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rental_requests FROM anon, authenticated;
REVOKE ALL ON public.rental_watchers FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.rental_request_number_seq FROM anon, authenticated;

COMMIT;

-- ── Controle (apart draaien na de migratie) ────────────────────────────────
-- SELECT table_name, column_name FROM information_schema.columns
--   WHERE table_name IN ('rental_requests', 'rental_watchers') ORDER BY table_name, ordinal_position;
-- SELECT notify_email, contract_days FROM public.rental_settings;
-- SELECT proname FROM pg_proc WHERE proname LIKE 'rental_request_%';
-- SELECT tablename, rowsecurity FROM pg_tables WHERE tablename LIKE 'rental_%';
