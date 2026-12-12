-- ============================================================================
--  20261213_verhuur_nachten.sql: verhuur per nacht in plaats van vaste periodes
--
--  Draaien: Supabase → SQL Editor → New query → dit hele bestand plakken → Run.
--  Vereist: 20261212b/c/d (verhuur fase 1-3). Alles in één transactie: faalt één
--  stap, dan verandert er niets. Mag opnieuw gedraaid worden.
--
--  Waarom: groepen huren niet in vaste periodes. Ze kiezen zelf een aankomst- en
--  vertrekdag, en dat kan zolang elke nacht daartussen te huur staat en nog vrij
--  is. Standaard is elke nacht dicht; de verhuurverantwoordelijke zet nachten
--  open in een kalender in het portaal. Of een nacht in optie of bezet is, volgt
--  uit de aanvragen. Het splitsen en samenvoegen van periodes valt daardoor weg.
--
--  Wat het doet:
--    1. rental_open_nights: de nachten die te huur staan (een nacht = de datum
--       waarop ze begint; za 13/3 = de nacht van zaterdag op zondag).
--    2. rental_settings.min_nights: minimum aantal nachten per aanvraag.
--    3. rental_requests.manual: boeking die in het portaal is ingevoerd (bv. via
--       Kampas), zonder formulier of mails.
--    4. Bestaande periodes omzetten: hun nachten worden open nachten; een periode
--       in optie of bezet zonder aanvraag wordt een manuele boeking.
--    5. rental_requests: twee lopende aanvragen kunnen nooit dezelfde nacht
--       hebben (de databank weigert het, foutcode 23P01).
--    6. rental_watchers ("mail me als het vrijkomt"): hangt aan een aankomst- en
--       vertrekdatum in plaats van aan een periode.
--    7. Functies: rental_request_create() en rental_request_set_status() worden
--       eenvoudiger, rental_nights_set() zet nachten open of dicht.
--
--  De oude tabel rental_periods blijft nog staan (niet meer gebruikt); een latere
--  migratie ruimt ze op.
-- ============================================================================

BEGIN;

-- ── 1. Open nachten ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.rental_open_nights (
  night       date         NOT NULL,
  created_at  timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT rental_open_nights_pkey PRIMARY KEY (night)
);


-- ── 2. Minimum aantal nachten ──────────────────────────────────────────────
ALTER TABLE public.rental_settings ADD COLUMN IF NOT EXISTS min_nights integer NOT NULL DEFAULT 1;
ALTER TABLE public.rental_settings DROP CONSTRAINT IF EXISTS rental_settings_min_nights_check;
ALTER TABLE public.rental_settings ADD CONSTRAINT rental_settings_min_nights_check CHECK (min_nights >= 1);


-- ── 3. Manuele boekingen ───────────────────────────────────────────────────
ALTER TABLE public.rental_requests ADD COLUMN IF NOT EXISTS manual boolean NOT NULL DEFAULT false;


-- ── 4. Bestaande periodes omzetten ─────────────────────────────────────────
-- Alles wat niet in concept stond, was te huur: die nachten worden open.
INSERT INTO public.rental_open_nights (night)
SELECT gs::date
FROM public.rental_periods p,
     generate_series(p.arrival, p.departure - 1, interval '1 day') AS gs
WHERE p.status <> 'concept'
ON CONFLICT (night) DO NOTHING;

-- Een periode die met de hand in optie of bezet stond (zonder aanvraag) wordt een
-- manuele boeking. period_id onthoudt de bron, zodat opnieuw draaien niets verdubbelt.
INSERT INTO public.rental_requests (
  period_id, arrival, departure, status, group_name, contact_first, contact_last, contact_email,
  note, manual, approved_at, confirmed_at
)
SELECT
  p.id, p.arrival, p.departure,
  CASE WHEN p.status = 'bezet' THEN 'bevestigd' ELSE 'goedgekeurd' END,
  COALESCE(NULLIF(p.group_name, ''), 'Manuele boeking'), '', '', '',
  p.note, true, now(),
  CASE WHEN p.status = 'bezet' THEN now() END
FROM public.rental_periods p
WHERE p.status IN ('in_optie', 'bezet')
  AND NOT EXISTS (SELECT 1 FROM public.rental_requests r WHERE r.period_id = p.id);


-- ── 5. Geen twee lopende aanvragen op dezelfde nacht ───────────────────────
-- Vervangt "één aanvraag per periode". '[)' = de vertrekdag telt niet mee, dus
-- een groep kan aankomen op de dag dat de vorige vertrekt.
DROP INDEX IF EXISTS public.rental_requests_one_active_per_period;
ALTER TABLE public.rental_requests DROP CONSTRAINT IF EXISTS rental_requests_no_overlap;
ALTER TABLE public.rental_requests ADD CONSTRAINT rental_requests_no_overlap
  EXCLUDE USING gist (daterange(arrival, departure, '[)') WITH &&)
  WHERE (status IN ('nieuw', 'goedgekeurd', 'contract_verstuurd', 'bevestigd', 'afgehandeld'));


-- ── 6. "Mail me als het vrijkomt" per datum ────────────────────────────────
ALTER TABLE public.rental_watchers ADD COLUMN IF NOT EXISTS arrival   date;
ALTER TABLE public.rental_watchers ADD COLUMN IF NOT EXISTS departure date;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'rental_watchers' AND column_name = 'period_id') THEN
    UPDATE public.rental_watchers w
       SET arrival = p.arrival, departure = p.departure
      FROM public.rental_periods p
     WHERE w.period_id = p.id AND w.arrival IS NULL;
  END IF;
END $$;

DELETE FROM public.rental_watchers WHERE arrival IS NULL OR departure IS NULL;
ALTER TABLE public.rental_watchers ALTER COLUMN arrival   SET NOT NULL;
ALTER TABLE public.rental_watchers ALTER COLUMN departure SET NOT NULL;
ALTER TABLE public.rental_watchers DROP CONSTRAINT IF EXISTS rental_watchers_period_email_key;
ALTER TABLE public.rental_watchers DROP COLUMN IF EXISTS period_id;
ALTER TABLE public.rental_watchers DROP CONSTRAINT IF EXISTS rental_watchers_dates_check;
ALTER TABLE public.rental_watchers ADD CONSTRAINT rental_watchers_dates_check CHECK (departure > arrival);
ALTER TABLE public.rental_watchers DROP CONSTRAINT IF EXISTS rental_watchers_email_range_key;
ALTER TABLE public.rental_watchers ADD CONSTRAINT rental_watchers_email_range_key UNIQUE (email, arrival, departure);


-- ── 7a. Aanvraag maken ─────────────────────────────────────────────────────
-- Fouten (SQLSTATE P0001, tekst = code):
--   data_ongeldig  vertrek niet na aankomst
--   te_kort        minder nachten dan rental_settings.min_nights
--   niet_open      niet elke nacht staat te huur
--   niet_vrij      er loopt al een aanvraag op een van de nachten
-- p_data.manual = true: boeking uit het portaal. Geen controle op open nachten of
-- minimum, status uit p_data.status (standaard bevestigd).
DROP FUNCTION IF EXISTS public.rental_request_create(text, date, date, jsonb);

CREATE OR REPLACE FUNCTION public.rental_request_create(
  p_arrival   date,
  p_departure date,
  p_data      jsonb
)
RETURNS public.rental_requests
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_manual boolean := COALESCE((p_data->>'manual')::boolean, false);
  v_nights integer;
  v_min    integer;
  v_open   integer;
  v_status text;
  r        public.rental_requests;
BEGIN
  IF p_arrival IS NULL OR p_departure IS NULL OR p_departure <= p_arrival THEN
    RAISE EXCEPTION 'data_ongeldig';
  END IF;
  v_nights := p_departure - p_arrival;

  -- Eén ding tegelijk aan de nachten: niet aanvragen terwijl er nachten dichtgaan.
  PERFORM pg_advisory_xact_lock(hashtext('rental_nights'));

  IF v_manual THEN
    v_status := COALESCE(p_data->>'status', 'bevestigd');
    IF v_status NOT IN ('nieuw', 'goedgekeurd', 'contract_verstuurd', 'bevestigd') THEN
      v_status := 'bevestigd';
    END IF;
  ELSE
    v_status := 'nieuw';
    SELECT min_nights INTO v_min FROM public.rental_settings WHERE id = 1;
    IF v_nights < COALESCE(v_min, 1) THEN RAISE EXCEPTION 'te_kort'; END IF;
    SELECT count(*) INTO v_open FROM public.rental_open_nights
      WHERE night >= p_arrival AND night < p_departure;
    IF v_open < v_nights THEN RAISE EXCEPTION 'niet_open'; END IF;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.rental_requests
    WHERE status IN ('nieuw', 'goedgekeurd', 'contract_verstuurd', 'bevestigd', 'afgehandeld')
      AND daterange(arrival, departure, '[)') && daterange(p_arrival, p_departure, '[)')
  ) THEN
    RAISE EXCEPTION 'niet_vrij';
  END IF;

  INSERT INTO public.rental_requests (
    arrival, departure, status, manual, group_name, group_type, group_city, members, leaders,
    contact_first, contact_last, contact_email, contact_phone, campfire, remarks, note, price,
    reglement_accepted_at, approved_at, contract_sent_at, confirmed_at
  ) VALUES (
    p_arrival, p_departure, v_status, v_manual,
    COALESCE(p_data->>'group_name', ''), COALESCE(p_data->>'group_type', ''), COALESCE(p_data->>'group_city', ''),
    COALESCE((p_data->>'members')::integer, 0), COALESCE((p_data->>'leaders')::integer, 0),
    COALESCE(p_data->>'contact_first', ''), COALESCE(p_data->>'contact_last', ''),
    COALESCE(p_data->>'contact_email', ''), COALESCE(p_data->>'contact_phone', ''),
    COALESCE((p_data->>'campfire')::boolean, false), COALESCE(p_data->>'remarks', ''),
    COALESCE(p_data->>'note', ''),
    COALESCE(p_data->'price', '{}'::jsonb),
    CASE WHEN v_manual THEN NULL ELSE now() END,
    CASE WHEN v_status <> 'nieuw' THEN now() END,
    CASE WHEN v_status = 'contract_verstuurd' THEN now() END,
    CASE WHEN v_status = 'bevestigd' THEN now() END
  )
  RETURNING * INTO r;
  RETURN r;
END;
$$;


-- ── 7b. Status van een aanvraag wijzigen ───────────────────────────────────
-- Fouten (SQLSTATE P0001): aanvraag_niet_gevonden, aanvraag_afgesloten, status_ongeldig.
-- De nachten volgen vanzelf: een lopende aanvraag houdt ze vast, een geweigerde of
-- ingetrokken niet meer.
CREATE OR REPLACE FUNCTION public.rental_request_set_status(p_request_id text, p_status text)
RETURNS public.rental_requests
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  r public.rental_requests;
BEGIN
  IF p_status NOT IN ('nieuw', 'goedgekeurd', 'contract_verstuurd', 'bevestigd', 'afgehandeld', 'geweigerd', 'ingetrokken') THEN
    RAISE EXCEPTION 'status_ongeldig';
  END IF;

  SELECT * INTO r FROM public.rental_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'aanvraag_niet_gevonden'; END IF;
  -- Geweigerd of ingetrokken is definitief: de nachten kunnen intussen al door iemand anders gevraagd zijn.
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

  -- Definitief verhuurd: wie op (een deel van) deze nachten wachtte, hoeft niets meer te horen.
  IF p_status IN ('bevestigd', 'afgehandeld') THEN
    DELETE FROM public.rental_watchers
      WHERE daterange(arrival, departure, '[)') && daterange(r.arrival, r.departure, '[)');
  END IF;

  RETURN r;
END;
$$;


-- ── 7c. Nachten openzetten of sluiten ──────────────────────────────────────
-- Openzetten: nachten die al open stonden, blijven gewoon open.
-- Sluiten: een nacht waarop een lopende aanvraag ligt, blijft open en komt terug in "held".
-- Geeft {"changed": aantal gewijzigd, "held": [datums die niet dicht konden]}.
CREATE OR REPLACE FUNCTION public.rental_nights_set(p_nights date[], p_open boolean)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_changed integer := 0;
  v_held    date[];
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('rental_nights'));

  IF p_open THEN
    INSERT INTO public.rental_open_nights (night)
    SELECT DISTINCT n FROM unnest(p_nights) AS n WHERE n IS NOT NULL
    ON CONFLICT (night) DO NOTHING;
    GET DIAGNOSTICS v_changed = ROW_COUNT;
    RETURN jsonb_build_object('changed', v_changed, 'held', '[]'::jsonb);
  END IF;

  SELECT array_agg(DISTINCT n ORDER BY n) INTO v_held
  FROM unnest(p_nights) AS n
  WHERE EXISTS (
    SELECT 1 FROM public.rental_requests r
    WHERE r.status IN ('nieuw', 'goedgekeurd', 'contract_verstuurd', 'bevestigd', 'afgehandeld')
      AND r.arrival <= n AND r.departure > n
  );

  DELETE FROM public.rental_open_nights
  WHERE night = ANY (p_nights)
    AND NOT (night = ANY (COALESCE(v_held, '{}'::date[])));
  GET DIAGNOSTICS v_changed = ROW_COUNT;

  RETURN jsonb_build_object('changed', v_changed, 'held', to_jsonb(COALESCE(v_held, '{}'::date[])));
END;
$$;

REVOKE ALL ON FUNCTION public.rental_request_create(date, date, jsonb)  FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.rental_request_set_status(text, text)    FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.rental_nights_set(date[], boolean)       FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rental_request_create(date, date, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.rental_request_set_status(text, text)   TO service_role;
GRANT EXECUTE ON FUNCTION public.rental_nights_set(date[], boolean)      TO service_role;


-- ── 8. Rechten ─────────────────────────────────────────────────────────────
ALTER TABLE public.rental_open_nights ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rental_open_nights FROM anon, authenticated;

COMMIT;

-- De API (PostgREST) de nieuwe functies meteen laten zien.
NOTIFY pgrst, 'reload schema';

-- ── Controle (apart draaien na de migratie) ────────────────────────────────
-- SELECT count(*) AS open_nachten, min(night) AS eerste, max(night) AS laatste FROM public.rental_open_nights;
-- SELECT min_nights FROM public.rental_settings;
-- SELECT conname FROM pg_constraint WHERE conname IN ('rental_requests_no_overlap', 'rental_watchers_email_range_key');
-- SELECT pg_get_function_identity_arguments(oid) AS args, proname FROM pg_proc
--   WHERE proname IN ('rental_request_create', 'rental_request_set_status', 'rental_nights_set');
