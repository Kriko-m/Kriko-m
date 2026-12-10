-- ============================================================================
--  20261209_opkuis.sql: opkuis na de review van december 2026
--
--  Draaien: Supabase → SQL Editor → New query → dit hele bestand plakken → Run.
--  Alles loopt in één transactie: faalt één stap, dan verandert er niets.
--  Mag opnieuw gedraaid worden (idempotent).
--
--  Wat het doet:
--    1. Bestellingen: alleen nog de statussen niet_betaald / betaald / afgehaald
--       (oude Engelse statussen worden omgezet), betaalwijze gecontroleerd,
--       e-mail nooit NULL.
--    2. Instellingen: velden die in de JSONB "portal_backgrounds" verstopt zaten,
--       krijgen een echte kolom. Een tijdelijke trigger zet wat de huidige code
--       nog in portal_backgrounds schrijft meteen in die kolommen, zodat oude
--       en nieuwe code allebei werken.
--    3. Ongebruikte kolommen weg: settings.reg_fee_extra, settings.concept,
--       calendar.cover_image / header / body.
--    4. Standaardwaarde van settings.webshop_email: geen persoonlijk adres meer.
-- ============================================================================

BEGIN;

-- ── 0. Veiligheidscontroles: stop als er data verloren zou gaan ─────────────
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.orders WHERE status = 'cancelled') THEN
    RAISE EXCEPTION 'Er zijn bestellingen met status "cancelled". Beslis eerst wat daarmee moet gebeuren.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.calendar c
    WHERE COALESCE(to_jsonb(c)->>'cover_image', '') <> ''
       OR COALESCE(to_jsonb(c)->>'header', '') <> ''
       OR COALESCE(to_jsonb(c)->>'body', '') <> ''
  ) THEN
    RAISE EXCEPTION 'calendar.cover_image/header/body bevat nog gegevens; niet verwijderd.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.settings s
    WHERE COALESCE(to_jsonb(s)->'concept', '{}'::jsonb) NOT IN ('{}'::jsonb, 'null'::jsonb)
  ) THEN
    RAISE EXCEPTION 'settings.concept is niet leeg; niet verwijderd.';
  END IF;
END $$;


-- ── 1. Bestellingen ─────────────────────────────────────────────────────────
-- Oude statussen omzetten (live waren er op 2026-12-09 geen meer).
UPDATE public.orders
SET status = CASE status
               WHEN 'pending'          THEN 'niet_betaald'
               WHEN 'waiting_approval' THEN 'niet_betaald'
               WHEN 'paid'             THEN 'betaald'
               WHEN 'completed'        THEN 'afgehaald'
             END
WHERE status IN ('pending', 'waiting_approval', 'paid', 'completed');

ALTER TABLE public.orders ALTER COLUMN status SET DEFAULT 'niet_betaald';
ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_status_check;
ALTER TABLE public.orders ADD CONSTRAINT orders_status_check
  CHECK (status IN ('niet_betaald', 'betaald', 'afgehaald'));

ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_payment_method_check;
ALTER TABLE public.orders ADD CONSTRAINT orders_payment_method_check
  CHECK (payment_method IN ('overschrijving', 'cash'));

UPDATE public.orders SET email = '' WHERE email IS NULL;
ALTER TABLE public.orders ALTER COLUMN email SET NOT NULL;


-- ── 2. Instellingen: echte kolommen i.p.v. de vergaarbak portal_backgrounds ──
ALTER TABLE public.settings
  ADD COLUMN IF NOT EXISTS webshop_enable_customer_email  boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS webshop_enable_financial_email boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS webshop_enable_team_email      boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS home_title_leiding             text    NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS home_subtitle_leiding          text    NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS home_title_groepsleiding       text    NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS home_subtitle_groepsleiding    text    NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS portal_login_foto              text    NOT NULL DEFAULT '';

-- TIJDELIJK (tot de code rechtstreeks naar de kolommen schrijft):
-- PATCH /api/admin/settings bewaart deze velden nog in portal_backgrounds.
-- Deze trigger verhuist ze bij elke INSERT/UPDATE naar hun kolom en haalt ze
-- uit de JSON, zodat portal_backgrounds leeg blijft en de kolom de enige bron is.
CREATE OR REPLACE FUNCTION public.settings_move_legacy_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  pb jsonb := COALESCE(NEW.portal_backgrounds, '{}'::jsonb);
BEGIN
  IF jsonb_typeof(pb) <> 'object' THEN
    RETURN NEW;
  END IF;

  IF pb ? 'webshop_enable_customer_email' THEN
    NEW.webshop_enable_customer_email := COALESCE((pb->>'webshop_enable_customer_email')::boolean, true);
  END IF;
  IF pb ? 'webshop_enable_financial_email' THEN
    NEW.webshop_enable_financial_email := COALESCE((pb->>'webshop_enable_financial_email')::boolean, true);
  END IF;
  IF pb ? 'webshop_enable_team_email' THEN
    NEW.webshop_enable_team_email := COALESCE((pb->>'webshop_enable_team_email')::boolean, true);
  END IF;

  IF pb ? 'home_title_leiding'          THEN NEW.home_title_leiding          := COALESCE(pb->>'home_title_leiding', '');          END IF;
  IF pb ? 'home_subtitle_leiding'       THEN NEW.home_subtitle_leiding       := COALESCE(pb->>'home_subtitle_leiding', '');       END IF;
  IF pb ? 'home_title_groepsleiding'    THEN NEW.home_title_groepsleiding    := COALESCE(pb->>'home_title_groepsleiding', '');    END IF;
  IF pb ? 'home_subtitle_groepsleiding' THEN NEW.home_subtitle_groepsleiding := COALESCE(pb->>'home_subtitle_groepsleiding', ''); END IF;
  IF pb ? 'portal_login_foto'           THEN NEW.portal_login_foto           := COALESCE(pb->>'portal_login_foto', '');           END IF;

  -- Deze drie hebben al een kolom; de code schrijft ze dubbel (kolom + JSON).
  IF pb ? 'bank_iban'     THEN NEW.bank_iban     := COALESCE(pb->>'bank_iban', NEW.bank_iban);         END IF;
  IF pb ? 'bank_holder'   THEN NEW.bank_holder   := COALESCE(pb->>'bank_holder', NEW.bank_holder);     END IF;
  IF pb ? 'webshop_phone' THEN NEW.webshop_phone := COALESCE(pb->>'webshop_phone', NEW.webshop_phone); END IF;

  NEW.portal_backgrounds := pb - ARRAY[
    'webshop_enable_customer_email', 'webshop_enable_financial_email', 'webshop_enable_team_email',
    'home_title_leiding', 'home_subtitle_leiding', 'home_title_groepsleiding', 'home_subtitle_groepsleiding',
    'portal_login_foto', 'bank_iban', 'bank_holder', 'webshop_phone'
  ];
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS settings_move_legacy_fields ON public.settings;
CREATE TRIGGER settings_move_legacy_fields
  BEFORE INSERT OR UPDATE ON public.settings
  FOR EACH ROW EXECUTE FUNCTION public.settings_move_legacy_fields();

-- Bestaande waarden nu meteen verhuizen (de trigger doet het werk).
UPDATE public.settings SET portal_backgrounds = portal_backgrounds WHERE id = 1;


-- ── 3. Ongebruikte kolommen ────────────────────────────────────────────────
-- reg_fee_extra: nergens in de code gebruikt. concept: restant van het
-- werkjaar-concept (feature weg, altijd leeg).
ALTER TABLE public.settings
  DROP COLUMN IF EXISTS reg_fee_extra,
  DROP COLUMN IF EXISTS concept;

-- cover_image / header / body: nooit door de code gelezen of geschreven
-- (de app gebruikt banner_image en description).
ALTER TABLE public.calendar
  DROP COLUMN IF EXISTS cover_image,
  DROP COLUMN IF EXISTS header,
  DROP COLUMN IF EXISTS body;


-- ── 4. Geen persoonlijk adres als standaardwaarde ──────────────────────────
-- (De ingevulde waarde in de rij blijft ongewijzigd.)
ALTER TABLE public.settings ALTER COLUMN webshop_email SET DEFAULT '';

COMMIT;
