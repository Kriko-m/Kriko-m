-- =========================================================================
--  20261213c — Verhuur: de oude periodes opruimen
-- =========================================================================
--  Sinds 20261213_verhuur_nachten werkt de verhuur per nacht (rental_open_nights).
--  De periodes van de eerste versie zijn toen omgezet naar open nachten en
--  manuele boekingen; de tabel rental_periods en de kolommen period_id en restore
--  op rental_requests worden sindsdien nergens meer gebruikt (code noch functies).
--
--  Deze migratie verwijdert ze. Idempotent: opnieuw draaien doet niets.
--  Na het draaien: supabase/schema.sql is al bijgewerkt in dezelfde commit.
-- =========================================================================

BEGIN;

-- period_id verwijst naar rental_periods: eerst de kolom (en daarmee de foreign key
-- en de index op period_id), dan de tabel.
ALTER TABLE public.rental_requests DROP COLUMN IF EXISTS period_id;
ALTER TABLE public.rental_requests DROP COLUMN IF EXISTS restore;

-- Geen CASCADE: verwijst er onverwacht nog iets naar de tabel, dan stopt de
-- migratie met een fout in plaats van stilletjes mee te verwijderen.
DROP TABLE IF EXISTS public.rental_periods;

COMMIT;
