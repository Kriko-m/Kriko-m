-- ============================================================================
--  20261212d_verhuur_afrekening.sql: verhuur fase 3 (afrekening van de waarborg)
--
--  Draaien: Supabase → SQL Editor → New query → dit hele bestand plakken → Run.
--  Vereist: 20261212c_verhuur_aanvragen.sql. Mag opnieuw gedraaid worden.
--
--  Waarom: na het verblijf rekent de verhuurverantwoordelijke de waarborg af:
--  meterstanden bij aankomst en vertrek (verbruik × tarief = EGW), plus schade
--  en andere kosten. Waarborg − EGW − kosten = terug te storten (of nog te
--  betalen). De afrekening gaat als PDF naar de groep; het vinkje "waarborg
--  teruggestort" zet de verhuur op afgehandeld. Zie PLAN_VERHUUR.md.
--
--  Wat het doet: vier kolommen bij rental_requests. Geen nieuwe tabellen, de
--  live site merkt er niets van.
-- ============================================================================

BEGIN;

-- Meterstanden met een vaste kopie van het tarief op het moment van invullen:
-- [{id, label, unit, price, start, end}]  (start/end: getal of null)
ALTER TABLE public.rental_requests ADD COLUMN IF NOT EXISTS meter_readings     jsonb        NOT NULL DEFAULT '[]'::jsonb;
-- Schade en andere kosten: [{id, label, amount}]
ALTER TABLE public.rental_requests ADD COLUMN IF NOT EXISTS extra_costs        jsonb        NOT NULL DEFAULT '[]'::jsonb;
-- Waarborg teruggestort (of bijbetaling ontvangen): de verhuur is afgehandeld.
ALTER TABLE public.rental_requests ADD COLUMN IF NOT EXISTS deposit_settled    boolean      NOT NULL DEFAULT false;
-- Wanneer de afrekening (PDF) naar de groep gemaild werd.
ALTER TABLE public.rental_requests ADD COLUMN IF NOT EXISTS settlement_sent_at timestamptz;

COMMIT;

-- ── Controle (apart draaien na de migratie) ────────────────────────────────
-- SELECT column_name, data_type FROM information_schema.columns
--   WHERE table_name = 'rental_requests'
--     AND column_name IN ('meter_readings', 'extra_costs', 'deposit_settled', 'settlement_sent_at');
--   → 4 rijen
