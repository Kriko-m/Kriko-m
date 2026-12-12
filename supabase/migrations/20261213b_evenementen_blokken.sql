-- Evenementen: formulieren als blokken (zoals Google Forms) en personen per inschrijving.
--
-- event_forms.blocks vervangt sections (rubrieken met artikelen) en fields (vragen).
-- Oude formulieren worden in de code omgezet zolang blocks leeg is; bij het opslaan
-- schrijft het portaal blocks en maakt het sections/fields leeg. De oude kolommen
-- blijven voorlopig bestaan.
--
-- event_registrations.people = som van de blokken die "telt als personen" aanhebben.

ALTER TABLE public.event_forms
  ADD COLUMN IF NOT EXISTS blocks jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.event_registrations
  ADD COLUMN IF NOT EXISTS people integer NOT NULL DEFAULT 0;

-- Controle:
-- SELECT column_name, data_type FROM information_schema.columns
--  WHERE table_schema = 'public'
--    AND ((table_name = 'event_forms' AND column_name = 'blocks')
--      OR (table_name = 'event_registrations' AND column_name = 'people'));
