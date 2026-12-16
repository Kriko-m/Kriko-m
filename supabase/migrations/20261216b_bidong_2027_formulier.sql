-- ============================================================================
--  Bidongfeesten 2027: het inschrijfformulier zoals de Google Form van 2026
--
--  Waarom: het formulier "bidong-2027" bevatte nog testblokken en twee
--  testinschrijvingen. Dit zet het om naar de echte inschrijving, met dezelfde
--  vragen als de Google Form van 2026 (volwassen- en kindermenu per gerecht,
--  jetons, tafelen bij een andere familie). Voornaam, naam en e-mail vraagt
--  het formulier altijd zelf.
--
--  Enkel event_forms en event_registrations van dit formulier: het
--  kalenderitem (datum, uur, plaats) blijft onaangeroerd. Het formulier houdt
--  zijn id, link (/evenementen/bidong-2027) en mededeling (BIDONG27-001 ...).
-- ============================================================================

BEGIN;

-- 1. Testinschrijvingen weg, nummering opnieuw vanaf 1.
DELETE FROM public.event_registrations
WHERE form_id = 'evf_b18ab1e7-5a80-4ce9-96d3-e54edf436ade';

-- 2. Formulier zoals de Google Form, voor 2027.
UPDATE public.event_forms SET
  title = 'Bidongfeesten 2027',
  closes_on = '2027-03-09',
  next_number = 0,
  bank_iban = 'BE28 7370 2296 7320',
  allow_pay_on_site = true,
  sections = '[]'::jsonb,
  fields = '[]'::jsonb,
  intro = $intro$🍽 Bidongfeesten 2027 – Kom genieten bij Kriko-M! 🍷

Op zaterdag 13 maart staan de leiding en groepsleiding van Kriko-M weer voor jullie klaar met heerlijke maaltijden en verfrissende drankjes tijdens de Bidongfeesten 2027!

Wat staat er op het menu?
🕕 18u-20u: À volonté eetfestijn met keuze uit:
• Stoofvlees
• Vol-au-vent
• Vegetarisch/vegan stoofpotje
→ Geserveerd met frietjes en een frisse salade (appelmoes voor de kids)

🍰 20u: Dessertbuffet & bingo georganiseerd door de givers
🍻 21u: Gezellige sfeer aan onze buitenbar, inclusief speciale biertjes
🎧 23u: DJ en feest tot in de late uurtjes!

Wil je samen zitten met vrienden of familie? Geef dit door bij je reservatie!

We kijken ernaar uit jullie te verwelkomen!
Leiding & Groepsleiding Kriko-M$intro$,
  confirmation_text = 'Dan ontvangen we je graag op zaterdag 13 maart!',
  blocks = $blocks$[
    {
      "id": "blok_volwassen",
      "type": "selectie",
      "title": "Volwassen menu",
      "description": "Kies per gerecht voor hoeveel volwassenen.",
      "required": false,
      "options": [
        { "id": "opt_vw_volauvent", "label": "Vol-au-vent", "price": 21, "jetons": 0 },
        { "id": "opt_vw_stoofvlees", "label": "Stoofvlees", "price": 21, "jetons": 0 },
        { "id": "opt_vw_vege", "label": "Vegetarisch/vegan stoofpotje", "price": 21, "jetons": 0 }
      ],
      "price_mode": "per_optie",
      "price": 0,
      "jetons": 0,
      "quantities": true,
      "counts_people": true
    },
    {
      "id": "blok_kinder",
      "type": "selectie",
      "title": "Kindermenu (tot 12 jaar)",
      "description": "Kies per gerecht voor hoeveel kinderen.",
      "required": false,
      "options": [
        { "id": "opt_ki_volauvent", "label": "Vol-au-vent", "price": 15, "jetons": 0 },
        { "id": "opt_ki_stoofvlees", "label": "Stoofvlees", "price": 15, "jetons": 0 },
        { "id": "opt_ki_vege", "label": "Vegetarisch/vegan stoofpotje", "price": 15, "jetons": 0 }
      ],
      "price_mode": "per_optie",
      "price": 0,
      "jetons": 0,
      "quantities": true,
      "counts_people": true
    },
    {
      "id": "blok_jetons",
      "type": "meerkeuze",
      "title": "Jetons",
      "description": "",
      "required": false,
      "options": [
        { "id": "opt_jetons10", "label": "10 jetons", "price": 13, "jetons": 10 },
        { "id": "opt_jetons20", "label": "20 jetons", "price": 26, "jetons": 20 }
      ],
      "price_mode": "per_optie",
      "price": 0,
      "jetons": 0,
      "quantities": false,
      "counts_people": false
    },
    {
      "id": "blok_tafelen",
      "type": "kort",
      "title": "Wil je graag bij een andere familie tafelen? Welke?",
      "description": "Bij de tafelschikking proberen we hier zoveel mogelijk rekening mee te houden.",
      "required": false,
      "options": [],
      "price_mode": "geen",
      "price": 0,
      "jetons": 0,
      "quantities": false,
      "counts_people": false
    }
  ]$blocks$::jsonb,
  updated_at = now()
WHERE id = 'evf_b18ab1e7-5a80-4ce9-96d3-e54edf436ade';

COMMIT;

-- Controle:
-- SELECT slug, title, status, closes_on, next_number, jsonb_array_length(blocks) AS blokken,
--        (SELECT count(*) FROM public.event_registrations r WHERE r.form_id = f.id) AS inschrijvingen
-- FROM public.event_forms f WHERE id = 'evf_b18ab1e7-5a80-4ce9-96d3-e54edf436ade';
-- Verwacht: bidong-2027 | Bidongfeesten 2027 | open | 2027-03-09 | 0 | 4 | 0
