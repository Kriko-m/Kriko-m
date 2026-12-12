-- ============================================================================
--  Scouts Kriko-M: volledig databaseschema (Supabase / PostgreSQL)
--
--  DIT BESTAND IS DE BRON VAN WAARHEID. Het beschrijft de live database zoals
--  ze nu is, en bouwt ze op een LEGE database volledig opnieuw op (tabellen,
--  standaardwaarden, constraints, indexen, RLS-policies, trigger, buckets).
--
--  Stand: de live database NA deze drie migraties:
--    migrations/20261209_opkuis.sql     gedraaid en gecontroleerd op 2026-12-10
--    migrations/20261208_content.sql    nog te draaien (vóór deploy van de content-code)
--    migrations/20261208_security.sql   nog te draaien (direct ná de deploy)
--    migrations/20261212_evenementen.sql nog te draaien (vóór deploy van de evenementen-code)
--  Tot die twee gedraaid zijn, verschilt live nog van dit bestand: de 6
--  content-kolommen in settings, portal_account_secrets, rate_limits,
--  hit_rate_limit() ontbreken, en de oude policies/rechten voor anon bestaan nog.
--  Elke nieuwe migratie in migrations/ moet hier ook verwerkt worden.
--
--  NIET op de live database draaien: alles bestaat daar al.
--  Bevat geen persoonsgegevens, geen echte tokens en geen inhoud
--  (alleen één lege settings-rij).
-- ============================================================================


-- ── Extensies ───────────────────────────────────────────────────────────────
-- Standaard aanwezig in elk Supabase-project (schema "extensions"):
-- pgcrypto, uuid-ossp, pg_stat_statements, supabase_vault.
-- gen_random_uuid() hieronder zit in PostgreSQL zelf; geen extensie nodig.


-- ── Toegang ─────────────────────────────────────────────────────────────────
-- De app leest en schrijft ALLES server-side met de service_role-sleutel (die
-- negeert RLS). De publieke anon-sleutel dient enkel om in te loggen (Supabase
-- Auth). Daarom: RLS aan op elke tabel, GEEN policies, en geen tabelrechten
-- voor anon/authenticated (zie onderaan).
--
-- Opgelet: Supabase geeft nieuwe tabellen in "public" automatisch alle rechten
-- voor anon/authenticated. Bij elke nieuwe tabel dus ook:
--   REVOKE ALL ON public.<tabel> FROM anon, authenticated;
--
-- Supabase-project-instelling (beheerd door Supabase, niet zelf aanmaken):
-- functie public.rls_auto_enable() + event trigger "ensure_rls" zetten RLS
-- automatisch aan op elke nieuwe tabel in "public". De overige event triggers
-- (pgrst_*, issue_pg_*, issue_graphql_placeholder) zijn standaard Supabase.


-- ============================================================================
--  1. SETTINGS: één rij (id = 1) met alle site-instellingen
-- ============================================================================
CREATE TABLE public.settings (
  id                              integer       NOT NULL DEFAULT 1,
  scouts_year                     text          NOT NULL DEFAULT '2026-2027',  -- actief werkjaar
  bank_iban                       text          NOT NULL DEFAULT '',
  bank_bic                        text          NOT NULL DEFAULT '',
  bank_holder                     text          NOT NULL DEFAULT '',
  contact_email                   text          NOT NULL DEFAULT '',
  contact_phone                   text          NOT NULL DEFAULT '',
  contact_address                 text          NOT NULL DEFAULT '',
  reg_fee_first                   numeric(8,2)  NOT NULL DEFAULT 50.00,        -- lidgeld
  -- Per tak: name, email, description, photo, whatsapp_url, leaders[]
  -- (+ sleutels "groepsleiding" en "opslag" met enkel leaders/photo).
  takken                          jsonb         NOT NULL DEFAULT '{}'::jsonb,
  leiding_ics_token               text          NOT NULL DEFAULT '',           -- geheim: /api/leiding/ics/[token]
  home_leiding_foto               text          NOT NULL DEFAULT '/images/leiding_25-26.jpg',
  webshop_email                   text          NOT NULL DEFAULT '',           -- ontvangt bestelmeldingen
  groepsleiding_ics_token         text          NOT NULL DEFAULT '',           -- geheim: /api/groepsleiding/ics/[token]
  webshop_financial_email         text          NOT NULL DEFAULT 'financieel@kriko-m.be',
  webshop_phone                   text          NOT NULL DEFAULT '',           -- uniformverantwoordelijke
  -- LEGACY: vroeger vergaarbak voor velden zonder kolom. Blijft leeg dankzij
  -- de trigger hieronder; mag weg zodra de code niet meer naar deze kolom schrijft.
  portal_backgrounds              jsonb         NOT NULL DEFAULT '{}'::jsonb,
  webshop_enable_customer_email   boolean       NOT NULL DEFAULT true,
  webshop_enable_financial_email  boolean       NOT NULL DEFAULT true,
  webshop_enable_team_email       boolean       NOT NULL DEFAULT true,
  home_title_leiding              text          NOT NULL DEFAULT '',
  home_subtitle_leiding           text          NOT NULL DEFAULT '',
  home_title_groepsleiding        text          NOT NULL DEFAULT '',
  home_subtitle_groepsleiding     text          NOT NULL DEFAULT '',
  portal_login_foto               text          NOT NULL DEFAULT '',
  -- Publieke gegevens van de vzw (20261208_content.sql; NULL toegelaten).
  facebook_url                    text,
  instagram_url                   text,
  kampas_url                      text,
  verhuur_email                   text,
  groepsadmin_inschrijf_url       text,
  kbo_number                      text,
  CONSTRAINT settings_pkey       PRIMARY KEY (id),
  CONSTRAINT settings_single_row CHECK (id = 1)
);

-- TIJDELIJK (zie migrations/20261209_opkuis.sql): verhuist velden die de code
-- nog in portal_backgrounds schrijft naar hun eigen kolom.
CREATE FUNCTION public.settings_move_legacy_fields()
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

CREATE TRIGGER settings_move_legacy_fields
  BEFORE INSERT OR UPDATE ON public.settings
  FOR EACH ROW EXECUTE FUNCTION public.settings_move_legacy_fields();

-- De enige rij, met nieuwe willekeurige ICS-tokens. Echte waarden (IBAN,
-- e-mails, takken, ...) vul je in via het portaal.
INSERT INTO public.settings (id, leiding_ics_token, groepsleiding_ics_token)
VALUES (1, replace(gen_random_uuid()::text, '-', ''), replace(gen_random_uuid()::text, '-', ''));


-- ============================================================================
--  2. SITE_CONTENT: bewerkbare teksten en foto's van de publieke site
--     key = "<pagina>.<blok>.<veld>", bv. "home.welcome.title"
--     NULL = niet aangepast (standaardtekst uit de code), '' = bewust leeg
-- ============================================================================
CREATE TABLE public.site_content (
  key         text  NOT NULL,
  page        text  NOT NULL,
  section     text  NOT NULL,
  title       text,
  content     text,
  image_url   text,
  updated_at  timestamptz DEFAULT now(),
  updated_by  text,
  CONSTRAINT site_content_pkey PRIMARY KEY (key)
);


-- ============================================================================
--  3. CALENDAR: één tabel voor de 3 agenda's; zichtbaarheid via audience-tags
--     'groep' = publiek (website + /api/kalender/ics)
--     'grl'   = enkel groepsleiding
--     overige = leiding (leiding, kapoenen, welpen, jonggivers, givers)
-- ============================================================================
CREATE TABLE public.calendar (
  id                  text        NOT NULL DEFAULT ('cal_' || gen_random_uuid()),
  title               text        NOT NULL,
  date                date        NOT NULL,
  time                text        NOT NULL DEFAULT '',
  location            text        NOT NULL DEFAULT '',
  description         text        NOT NULL DEFAULT '',
  created_at          timestamptz NOT NULL DEFAULT now(),
  werkjaar            text        NOT NULL DEFAULT '',
  audience            text[]      NOT NULL DEFAULT '{}'::text[],
  is_evenement        boolean     NOT NULL DEFAULT false,
  document_url        text                 DEFAULT '',
  datum_tot           date,                                    -- einddatum (meerdaags), anders NULL
  facebook_event_url  text,
  external_link_url   text,
  banner_image        text                 DEFAULT '',
  facebook_post_url   text,
  icon                text,
  CONSTRAINT calendar_pkey PRIMARY KEY (id),
  CONSTRAINT calendar_audience_valid CHECK (
    audience <@ ARRAY['leiding', 'kapoenen', 'welpen', 'jonggivers', 'givers', 'groep', 'grl']::text[]
  )
);

CREATE INDEX calendar_audience_idx ON public.calendar USING gin (audience);
CREATE INDEX calendar_werkjaar_idx ON public.calendar USING btree (werkjaar);


-- ============================================================================
--  4. ECHOS: Kriko Echo (PDF per tak per maand), bestanden in bucket "echos"
-- ============================================================================
CREATE TABLE public.echos (
  id           text        NOT NULL DEFAULT ('echo_' || gen_random_uuid()),
  title        text        NOT NULL,
  month        smallint    NOT NULL,
  year         smallint    NOT NULL,
  tak          text        NOT NULL,
  file_name    text        NOT NULL,
  approved     boolean     NOT NULL DEFAULT false,   -- goedgekeurd door groepsleiding
  uploaded_at  timestamptz NOT NULL DEFAULT now(),
  werkjaar     text        NOT NULL DEFAULT '',
  CONSTRAINT echos_pkey PRIMARY KEY (id),
  CONSTRAINT echos_month_check CHECK (month >= 1 AND month <= 12),
  CONSTRAINT echos_tak_check CHECK (tak = ANY (ARRAY['kapoenen', 'welpen', 'jonggivers', 'givers']))
);

CREATE INDEX echos_werkjaar_idx ON public.echos USING btree (werkjaar);


-- ============================================================================
--  5. SHOP_PRODUCTS: artikelen van de webwinkel
--     stock = {"<maat>": aantal}; artikel zonder maat gebruikt sleutel "default"
-- ============================================================================
CREATE TABLE public.shop_products (
  id           text          NOT NULL DEFAULT ('item_' || gen_random_uuid()),
  name         text          NOT NULL,
  price        numeric(8,2)  NOT NULL,
  description  text          NOT NULL DEFAULT '',
  sizes        text[]        NOT NULL DEFAULT '{}'::text[],
  image        text          NOT NULL DEFAULT '',
  category     text          NOT NULL DEFAULT 'kledij',
  active       boolean       NOT NULL DEFAULT true,
  sort_order   integer       NOT NULL DEFAULT 0,
  stock        jsonb         NOT NULL DEFAULT '{}'::jsonb,
  CONSTRAINT shop_products_pkey PRIMARY KEY (id)
);


-- ============================================================================
--  6. ORDERS: accountloze bestellingen
--     order_ref = betaalmededeling "KM-0001" (vrije mededeling, bewuste keuze)
-- ============================================================================
CREATE SEQUENCE public.order_number_seq START 1;

CREATE TABLE public.orders (
  id              text           NOT NULL DEFAULT ('ord_' || gen_random_uuid()),
  order_number    integer        NOT NULL DEFAULT nextval('public.order_number_seq'::regclass),
  status          text           NOT NULL DEFAULT 'niet_betaald',
  customer_name   text           NOT NULL,
  child_name      text           NOT NULL DEFAULT '',
  child_tak       text           NOT NULL DEFAULT '',
  email           text           NOT NULL DEFAULT '',   -- optioneel: '' als enkel gsm opgegeven
  items           jsonb          NOT NULL DEFAULT '[]'::jsonb,
  total           numeric(10,2)  NOT NULL DEFAULT 0,
  communication   text           NOT NULL DEFAULT '',
  created_at      timestamptz    NOT NULL DEFAULT now(),
  payment_method  text           NOT NULL DEFAULT 'overschrijving',
  order_ref       text GENERATED ALWAYS AS ('KM-' || lpad(order_number::text, 4, '0')) STORED,
  phone           text           NOT NULL DEFAULT '',
  stock_deducted  boolean        NOT NULL DEFAULT false, -- voorkomt dubbele voorraad-aftrek
  CONSTRAINT orders_pkey PRIMARY KEY (id),
  CONSTRAINT orders_order_number_key UNIQUE (order_number),
  CONSTRAINT orders_status_check CHECK (status IN ('niet_betaald', 'betaald', 'afgehaald')),
  CONSTRAINT orders_payment_method_check CHECK (payment_method IN ('overschrijving', 'cash'))
);

CREATE INDEX orders_email_idx  ON public.orders USING btree (email);
CREATE INDEX orders_status_idx ON public.orders USING btree (status);


-- ============================================================================
--  7. PORTAL_RESOURCES: documenten & snelkoppelingen in het leidingsportaal
-- ============================================================================
CREATE TABLE public.portal_resources (
  id           text        NOT NULL DEFAULT ('res_' || gen_random_uuid()),
  type         text        NOT NULL,
  category     text        NOT NULL DEFAULT 'Algemeen',
  label        text        NOT NULL,
  description  text        NOT NULL DEFAULT '',
  url          text        NOT NULL DEFAULT '',
  icon         text        NOT NULL DEFAULT 'fa-solid fa-file',
  sort_order   integer     NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT portal_resources_pkey PRIMARY KEY (id),
  CONSTRAINT portal_resources_type_check CHECK (type = ANY (ARRAY['quicklink', 'document']))
);


-- ============================================================================
--  8. PORTAL_ACCOUNT_SECRETS: portaalwachtwoorden van de 5 gedeelde accounts,
--     AES-256-GCM-versleuteld met PORTAL_PASSWORD_KEY (env-variabele in
--     Vercel, NIET in de database). Enkel de server kan erbij.
-- ============================================================================
CREATE TABLE public.portal_account_secrets (
  role          text        NOT NULL,
  password_enc  text        NOT NULL,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT portal_account_secrets_pkey PRIMARY KEY (role),
  CONSTRAINT portal_account_secrets_role_check CHECK (role IN ('leiding', 'groepsleiding', 'webshop', 'evenementen', 'verhuur'))
);


-- ============================================================================
--  9. RATE_LIMITS: tellers voor /api/orders en /api/contact
--     key bevat enkel een HMAC-hash van het IP-adres, nooit het IP zelf.
-- ============================================================================
CREATE TABLE public.rate_limits (
  key           text        NOT NULL,
  window_start  timestamptz NOT NULL,
  count         integer     NOT NULL DEFAULT 0,
  CONSTRAINT rate_limits_pkey PRIMARY KEY (key, window_start)
);

-- Telt één verzoek in het huidige tijdvenster; true zolang de limiet niet
-- overschreden is. Ruimt af en toe rijen ouder dan 1 dag op.
CREATE FUNCTION public.hit_rate_limit(p_key text, p_window_seconds integer, p_limit integer)
RETURNS boolean
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_window timestamptz;
  v_count  integer;
BEGIN
  v_window := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);

  INSERT INTO public.rate_limits (key, window_start, count)
  VALUES (p_key, v_window, 1)
  ON CONFLICT (key, window_start) DO UPDATE SET count = public.rate_limits.count + 1
  RETURNING count INTO v_count;

  IF random() < 0.05 THEN
    DELETE FROM public.rate_limits WHERE window_start < now() - interval '1 day';
  END IF;

  RETURN v_count <= p_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.hit_rate_limit(text, integer, integer) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hit_rate_limit(text, integer, integer) TO service_role;


-- ============================================================================
--  10. EVENT_FORMS + EVENT_REGISTRATIONS: inschrijvingen voor groepsevenementen
--      (BBQ, Bidongfeesten, Kubb-toernooi). Formulier hangt aan een kalenderitem;
--      publiek op /evenementen/<slug>, beheer in /portaal/evenementen.
-- ============================================================================
CREATE TABLE public.event_forms (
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

CREATE INDEX event_forms_calendar_idx ON public.event_forms USING btree (calendar_id);



CREATE TABLE public.event_registrations (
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

CREATE INDEX event_registrations_form_idx ON public.event_registrations USING btree (form_id);


-- Volgnummer per formulier (mededeling <prefix>-<nr>).
-- Atomair: de UPDATE vergrendelt de rij, dus twee gelijktijdige inschrijvingen
-- krijgen nooit hetzelfde nummer. Een mislukte inschrijving laat hooguit een
-- nummer over, dat is geen probleem.
CREATE FUNCTION public.next_event_registration_number(p_form_id text)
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


-- ============================================================================
--  VERHUUR (migrations/20261212b_verhuur.sql)
--  rental_periods: periodes die de verhuurverantwoordelijke te huur zet.
--  Aankomst = eerste nacht, vertrek = dag van vertrek (geen nacht meer).
--  Periodes kunnen elkaar nooit overlappen (exclusion constraint).
-- ============================================================================
CREATE TABLE public.rental_periods (
  id          text         NOT NULL DEFAULT ('rp_' || gen_random_uuid()),
  arrival     date         NOT NULL,
  departure   date         NOT NULL,
  whole_only  boolean      NOT NULL DEFAULT true,      -- false = huurder kiest data binnen de periode
  min_nights  integer      NOT NULL DEFAULT 1,
  status      text         NOT NULL DEFAULT 'te_huur', -- concept | te_huur | in_optie | bezet
  group_name  text         NOT NULL DEFAULT '',        -- intern: wie huurt
  note        text         NOT NULL DEFAULT '',        -- interne notitie
  created_at  timestamptz  NOT NULL DEFAULT now(),
  updated_at  timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT rental_periods_pkey PRIMARY KEY (id),
  CONSTRAINT rental_periods_dates_check CHECK (departure > arrival),
  CONSTRAINT rental_periods_min_nights_check CHECK (min_nights >= 1),
  CONSTRAINT rental_periods_status_check CHECK (status IN ('concept', 'te_huur', 'in_optie', 'bezet')),
  CONSTRAINT rental_periods_no_overlap EXCLUDE USING gist (daterange(arrival, departure, '[)') WITH &&)
);

CREATE INDEX rental_periods_arrival_idx ON public.rental_periods USING btree (arrival);

-- Eén rij met tarieven en instellingen van de verhuur.
CREATE TABLE public.rental_settings (
  id                 integer        NOT NULL DEFAULT 1,
  price_pp_night     numeric(8,2)   NOT NULL DEFAULT 0,
  min_persons        integer        NOT NULL DEFAULT 0,
  max_persons        integer        NOT NULL DEFAULT 100,
  forfaits           jsonb          NOT NULL DEFAULT '[]'::jsonb,  -- [{id, label, amount, per: 'verblijf'|'nacht'}]
  deposit            numeric(8,2)   NOT NULL DEFAULT 0,            -- waarborg
  egw_rates          jsonb          NOT NULL DEFAULT '[]'::jsonb,  -- [{id, label, unit, price}]
  bank_iban          text           NOT NULL DEFAULT 'BE28 7370 2296 7320',
  reglement_url      text           NOT NULL DEFAULT '',
  public_note        text           NOT NULL DEFAULT '',
  notify_email       text           NOT NULL DEFAULT '',            -- meldingen van aanvragen; leeg = settings.verhuur_email
  contract_days      integer        NOT NULL DEFAULT 14,            -- getekend contract terug binnen X dagen
  ics_token          text           NOT NULL DEFAULT replace(gen_random_uuid()::text, '-', ''), -- geheim: /api/verhuur/ics/[token]
  updated_at         timestamptz    NOT NULL DEFAULT now(),
  CONSTRAINT rental_settings_pkey PRIMARY KEY (id),
  CONSTRAINT rental_settings_single_row CHECK (id = 1)
);

INSERT INTO public.rental_settings (id) VALUES (1);

-- ── Verhuuraanvragen (migrations/20261212c_verhuur_aanvragen.sql) ──────────
-- Aanvragen.
CREATE SEQUENCE public.rental_request_number_seq START 1;

CREATE TABLE public.rental_requests (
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
  -- Afrekening van de waarborg (migrations/20261212d_verhuur_afrekening.sql)
  meter_readings         jsonb         NOT NULL DEFAULT '[]'::jsonb, -- [{id, label, unit, price, start, end}]
  extra_costs            jsonb         NOT NULL DEFAULT '[]'::jsonb, -- [{id, label, amount}]
  deposit_settled        boolean       NOT NULL DEFAULT false,       -- waarborg teruggestort = afgehandeld
  settlement_sent_at     timestamptz,                                -- afrekening gemaild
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
CREATE UNIQUE INDEX rental_requests_one_active_per_period
  ON public.rental_requests (period_id)
  WHERE status IN ('nieuw', 'goedgekeurd', 'contract_verstuurd', 'bevestigd', 'afgehandeld');
CREATE INDEX rental_requests_arrival_idx ON public.rental_requests USING btree (arrival);


-- "Mail me als het vrijkomt".
CREATE TABLE public.rental_watchers (
  id          text         NOT NULL DEFAULT ('rw_' || gen_random_uuid()),
  period_id   text         NOT NULL REFERENCES public.rental_periods(id) ON DELETE CASCADE,
  email       text         NOT NULL,   -- altijd in kleine letters
  created_at  timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT rental_watchers_pkey PRIMARY KEY (id),
  CONSTRAINT rental_watchers_period_email_key UNIQUE (period_id, email)
);


-- Aanvraag maken (periode reserveren).
-- Fouten (SQLSTATE P0001, tekst = code): periode_niet_gevonden, periode_niet_vrij, data_ongeldig.
CREATE FUNCTION public.rental_request_create(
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


-- Status van een aanvraag wijzigen.
-- Fouten (SQLSTATE P0001): aanvraag_niet_gevonden, aanvraag_afgesloten, status_ongeldig.
CREATE FUNCTION public.rental_request_set_status(p_request_id text, p_status text)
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


-- ============================================================================
--  ROW LEVEL SECURITY & RECHTEN
--  RLS staat op elke tabel aan en er bestaan GEEN policies: anon en
--  authenticated kunnen niets lezen of schrijven. Daarbovenop hebben ze geen
--  tabelrechten. Alleen de server (service_role) heeft toegang.
--  Voeg geen policies toe voor anon/authenticated: de site heeft ze niet nodig.
-- ============================================================================
ALTER TABLE public.settings                ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_content            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calendar                ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.echos                   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_products           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.portal_resources        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.portal_account_secrets  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rate_limits             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_forms             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_registrations     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rental_periods          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rental_settings         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rental_requests         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rental_watchers         ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.rental_request_number_seq FROM anon, authenticated;


-- ============================================================================
--  STORAGE-BUCKETS
--  Alle drie publiek leesbaar via URL, zonder grootte- of typelimiet.
--  Geen policies op storage.objects: alleen de server (service_role) uploadt
--  en verwijdert. Bestanden staan in de root van elke bucket.
--
--  De namen "kamp-*" zijn historisch (kampfeature bestaat niet meer) maar
--  worden bewust behouden: hernoemen = alle bestanden verplaatsen en elke
--  opgeslagen URL in de database aanpassen.
--    echos           PDF's van de Kriko Echo
--    kamp-fotos      alle foto's (tak-, leiding-, home-, login-, activiteit- en productfoto's)
--    kamp-bestanden  overige geüploade bestanden (bv. documenten bij activiteiten)
-- ============================================================================
INSERT INTO storage.buckets (id, name, public) VALUES
  ('echos',          'echos',          true),
  ('kamp-fotos',     'kamp-fotos',     true),
  ('kamp-bestanden', 'kamp-bestanden', true)
ON CONFLICT (id) DO NOTHING;
