-- ============================================================================
--  Kriko-M BBQ 2027: kalenderitem (evenement) + inschrijfformulier
--
--  Waarom: de BBQ krijgt, net als de Bidongfeesten, een eigen inschrijving op
--  de website in plaats van de Google Form. Dit maakt het evenement aan
--  (zaterdag 25 september 2027: het laatste weekend voor de start van het
--  academiejaar aan de UGent op 27 september) en een formulier gebaseerd op
--  de Google Form van 2026: basispakket per persoon, vleesjes, veggie/vegan,
--  sponsorpakket, voorverkoop jetons en extra info.
--
--  Idempotent: draait niets dubbel (ON CONFLICT op de vaste ids).
-- ============================================================================

BEGIN;

INSERT INTO public.calendar (id, title, date, time, location, description, werkjaar, audience, is_evenement, icon)
VALUES (
  'cal_d7c061ad-4441-42aa-94ed-97515c23f359',
  'KRIKO-M BBQ',
  '2027-09-25',
  '15:00 - 23:00',
  'VP-Plein',
  'De jaarlijkse groepsbarbecue van onze scouts. Kom zeker langs voor het KUBB-toernooi, het lekkere eten of een drankje achteraf. Ook voor de nachtuilen organiseren we nog een legendarisch feest.',
  '2027-2028',
  ARRAY['groep']::text[],
  true,
  'fa-star'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.event_forms (id, calendar_id, slug, title, intro, confirmation_text, status, closes_on, ref_prefix, bank_iban, allow_pay_on_site, blocks)
VALUES (
  'evf_27153fbd-9fc9-4e69-a180-ccc3c8e925a2',
  'cal_d7c061ad-4441-42aa-94ed-97515c23f359',
  'bbq-2027',
  'Inschrijving Kriko-M BBQ 2027',
  $intro$Superleuk dat jullie mee komen BBQ-en op zaterdag 25 september!

Je stelt je menu volledig zelf samen. Kies eerst per persoon een basispakket: daarin zitten de groenten, salades, sauzen en brood. Daarna vul je aan met vlees, veggie of vegan.
Halal? Zet het onderaan bij de extra info.

PLANNING
• 17u: KUBB-toernooi
• 18u-20u: BBQ
• 22u30-3u: DJ's

Ps: het aperitiefje bij aankomst wordt voorzien door de oudertak!

Steun je onze scouts graag met je bedrijf? Onderaan kies je een sponsorpakket. Na betaling krijg je van ons een bewijs van sponsoring onder de naam 'publiciteit'.

TOT DAN! :)
De Groepsleiding$intro$,
  'Tot zaterdag 25 september!',
  'open',
  '2027-09-19',
  'BBQ27',
  'BE28 7370 2296 7320',
  true,
  $blocks$[
    {
      "id": "blok_basis",
      "type": "selectie",
      "title": "Basispakket",
      "description": "Eén per persoon: groenten, salades, sauzen en brood.",
      "required": true,
      "options": [
        { "id": "opt_basis_volw", "label": "Volwassene", "price": 9, "jetons": 0 },
        { "id": "opt_basis_kind", "label": "Kind (jonger dan 12)", "price": 6, "jetons": 0 }
      ],
      "price_mode": "per_optie", "price": 0, "jetons": 0,
      "quantities": true, "counts_people": true
    },
    {
      "id": "blok_vlees",
      "type": "selectie",
      "title": "Echte vleesjes",
      "description": "",
      "required": false,
      "options": [
        { "id": "opt_worst", "label": "BBQ-worst met kaas", "price": 4.5, "jetons": 0 },
        { "id": "opt_kipfilet", "label": "Kipfilet", "price": 4.5, "jetons": 0 },
        { "id": "opt_kinderworst", "label": "Kinderworst (chipolata)", "price": 4, "jetons": 0 },
        { "id": "opt_sate", "label": "Rundssaté", "price": 5, "jetons": 0 },
        { "id": "opt_ribbetjes", "label": "Ribbetjes", "price": 6.5, "jetons": 0 },
        { "id": "opt_zalm", "label": "Zalmpapillot", "price": 8.5, "jetons": 0 }
      ],
      "price_mode": "per_optie", "price": 0, "jetons": 0,
      "quantities": true, "counts_people": false
    },
    {
      "id": "blok_veggie",
      "type": "selectie",
      "title": "Voor veggie- en veganlovers",
      "description": "De puntpaprika is veggie (feta). Liever vegan? Zet het onderaan bij de extra info.",
      "required": false,
      "options": [
        { "id": "opt_vegiburger", "label": "Vege spinazie-kaasburger", "price": 4.5, "jetons": 0 },
        { "id": "opt_veganburger", "label": "Vegan burger", "price": 4.5, "jetons": 0 },
        { "id": "opt_puntpaprika", "label": "Gevulde puntpaprika", "price": 5.5, "jetons": 0 },
        { "id": "opt_portobello", "label": "Portobello met kruidenkaas", "price": 5.5, "jetons": 0 }
      ],
      "price_mode": "per_optie", "price": 0, "jetons": 0,
      "quantities": true, "counts_people": false
    },
    {
      "id": "blok_jetons",
      "type": "meerkeuze",
      "title": "Voorverkoop jetons",
      "description": "",
      "required": false,
      "options": [
        { "id": "opt_jetons10", "label": "10 jetons", "price": 14, "jetons": 10 },
        { "id": "opt_jetons20", "label": "20 jetons", "price": 28, "jetons": 20 }
      ],
      "price_mode": "per_optie", "price": 0, "jetons": 0,
      "quantities": false, "counts_people": false
    },
    {
      "id": "blok_sponsor",
      "type": "keuzelijst",
      "title": "Sponsorpakket",
      "description": "Kapoen: je logo op de placemat die iedereen tijdens de BBQ gebruikt.\nWelp: logo op de placemat + 10 drankbonnetjes.\nJogi: logo op de placemats + 2 BBQ-menu's (2 vleesjes) + 20 drankbonnetjes.\nGiver: logo op de placemats én banner + 4 BBQ-menu's (2 vleesjes) + 30 drankbonnetjes.",
      "required": false,
      "options": [
        { "id": "opt_sp_kapoen", "label": "Kapoen", "price": 75, "jetons": 0 },
        { "id": "opt_sp_welp", "label": "Welp", "price": 100, "jetons": 10 },
        { "id": "opt_sp_jogi", "label": "Jogi", "price": 185, "jetons": 20 },
        { "id": "opt_sp_giver", "label": "Giver", "price": 265, "jetons": 30 }
      ],
      "price_mode": "per_optie", "price": 0, "jetons": 0,
      "quantities": false, "counts_people": false
    },
    {
      "id": "blok_extra",
      "type": "lang",
      "title": "Extra informatie",
      "description": "Halal, liever vegan, bedrijfsnaam voor het sponsorpakket, …",
      "required": false,
      "options": [],
      "price_mode": "geen", "price": 0, "jetons": 0,
      "quantities": false, "counts_people": false
    }
  ]$blocks$::jsonb
)
ON CONFLICT (id) DO NOTHING;

COMMIT;

-- Controle:
-- SELECT c.title, c.date, c.audience, c.is_evenement, f.slug, f.status, f.closes_on, f.ref_prefix, jsonb_array_length(f.blocks) AS blokken
-- FROM public.calendar c JOIN public.event_forms f ON f.calendar_id = c.id
-- WHERE c.id = 'cal_d7c061ad-4441-42aa-94ed-97515c23f359';
-- Verwacht: KRIKO-M BBQ | 2027-09-25 | {groep} | true | bbq-2027 | open | 2027-09-19 | BBQ27 | 6
