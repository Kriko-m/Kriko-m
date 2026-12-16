-- Verhuur: uur van aankomst en uur van vertrek bij een aanvraag (richtuur, 'HH:MM').
-- Leeg ('') bij oudere aanvragen en bij boekingen die in het portaal ingevoerd zijn.
-- Idempotent: mag meerdere keren lopen.

ALTER TABLE public.rental_requests ADD COLUMN IF NOT EXISTS arrival_time   text NOT NULL DEFAULT '';
ALTER TABLE public.rental_requests ADD COLUMN IF NOT EXISTS departure_time text NOT NULL DEFAULT '';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rental_requests_times_check') THEN
    ALTER TABLE public.rental_requests ADD CONSTRAINT rental_requests_times_check CHECK (
      (arrival_time = '' OR arrival_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
      AND (departure_time = '' OR departure_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
    );
  END IF;
END $$;

-- rental_request_create() neemt de uren mee uit p_data.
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
    arrival_time, departure_time,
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
    COALESCE(p_data->>'arrival_time', ''), COALESCE(p_data->>'departure_time', ''),
    CASE WHEN v_manual THEN NULL ELSE now() END,
    CASE WHEN v_status <> 'nieuw' THEN now() END,
    CASE WHEN v_status = 'contract_verstuurd' THEN now() END,
    CASE WHEN v_status = 'bevestigd' THEN now() END
  )
  RETURNING * INTO r;
  RETURN r;
END;
$$;

REVOKE ALL ON FUNCTION public.rental_request_create(date, date, jsonb) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rental_request_create(date, date, jsonb) TO service_role;
