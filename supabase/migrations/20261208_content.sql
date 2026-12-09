-- =============================================================================
-- 20261208_content.sql: website-gegevens naar settings, opkuis site_content
-- =============================================================================
-- Uitvoeren: Supabase -> SQL Editor -> New query -> dit hele bestand plakken -> Run.
-- Volgorde: VOOR je de code van branch claude/content-naar-database-7efee5 deployt
--           en VOOR 20261208_opkuis.sql (die kan settings.portal_backgrounds opruimen).
-- Herhaalbaar: elke stap vult alleen aan wat leeg is of nog bestaat.
-- Bevat geen persoonsgegevens: enkel publieke gegevens van de vzw.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. settings: nieuwe kolommen voor feiten die nu nog in de code stonden
-- -----------------------------------------------------------------------------
alter table settings add column if not exists bank_iban                 text;
alter table settings add column if not exists bank_holder               text;
alter table settings add column if not exists contact_email             text;
alter table settings add column if not exists contact_address           text;
alter table settings add column if not exists facebook_url              text;
alter table settings add column if not exists instagram_url             text;
alter table settings add column if not exists kampas_url                text;
alter table settings add column if not exists verhuur_email             text;
alter table settings add column if not exists groepsadmin_inschrijf_url text;
alter table settings add column if not exists kbo_number                text;

-- IBAN/begunstigde: eerst de waarde uit portal_backgrounds overnemen (daar schreef het
-- portaal ze vroeger ook naartoe), zodat een aangepaste waarde niet verloren gaat.
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_name = 'settings' and column_name = 'portal_backgrounds') then
    update settings
       set bank_iban = nullif(portal_backgrounds->>'bank_iban', '')
     where coalesce(bank_iban, '') = '' and coalesce(portal_backgrounds->>'bank_iban', '') <> '';
    update settings
       set bank_holder = nullif(portal_backgrounds->>'bank_holder', '')
     where coalesce(bank_holder, '') = '' and coalesce(portal_backgrounds->>'bank_holder', '') <> '';
  end if;
end $$;

-- De code heeft geen reservewaarden meer: vul lege velden met de waarden die de site
-- tot nu toe toonde. Bestaande (ingevulde) waarden blijven ongemoeid.
update settings set
  bank_iban                 = coalesce(nullif(bank_iban, ''),                 'BE59 7360 6413 2626'),
  bank_holder               = coalesce(nullif(bank_holder, ''),               'Scouts Kriko-M vzw'),
  contact_email             = coalesce(nullif(contact_email, ''),             'groepsleiding@kriko-m.be'),
  contact_address           = coalesce(nullif(contact_address, ''),           'Industriepark-Noord 33, 9100 Sint-Niklaas'),
  facebook_url              = coalesce(nullif(facebook_url, ''),              'https://www.facebook.com/ScoutsKrikoM/'),
  instagram_url             = coalesce(nullif(instagram_url, ''),             'https://www.instagram.com/scouts_kriko_m/'),
  kampas_url                = coalesce(nullif(kampas_url, ''),                'https://www.kampas.be/nl/domein/scouts-kriko-m-lokaal-terrein'),
  verhuur_email             = coalesce(nullif(verhuur_email, ''),             'verhuur@kriko-m.be'),
  groepsadmin_inschrijf_url = coalesce(nullif(groepsadmin_inschrijf_url, ''), 'https://groepsadmin.scoutsengidsenvlaanderen.be/groepsadmin/frontend/formulier/lidworden/O3108G'),
  kbo_number                = coalesce(nullif(kbo_number, ''),                'BE0409.040.288'),
  reg_fee_first             = coalesce(nullif(reg_fee_first, 0),              50);

-- Tak-e-mails: de code viel terug op <tak>@kriko-m.be; vul enkel lege aan.
do $$
declare t text;
begin
  foreach t in array array['kapoenen', 'welpen', 'jonggivers', 'givers'] loop
    update settings
       set takken = jsonb_set(takken, array[t, 'email'], to_jsonb(t || '@kriko-m.be'))
     where takken ? t and coalesce(takken->t->>'email', '') = '';
  end loop;
end $$;

-- -----------------------------------------------------------------------------
-- 2. site_content: oude sleutelnamen omzetten naar de sleutels die de code leest
-- -----------------------------------------------------------------------------
insert into site_content (key, page, section, title, updated_at, updated_by)
select 'home.welcome.title', 'home', 'welcome', title, now(), 'migratie 20261208_content'
  from site_content where key = 'home.welcome_title' and coalesce(title, '') <> ''
on conflict (key) do nothing;

insert into site_content (key, page, section, content, updated_at, updated_by)
select 'home.welcome.content', 'home', 'welcome', content, now(), 'migratie 20261208_content'
  from site_content where key = 'home.welcome_title' and coalesce(content, '') <> ''
on conflict (key) do nothing;

insert into site_content (key, page, section, title, updated_at, updated_by)
select 'home.join.title', 'home', 'join', title, now(), 'migratie 20261208_content'
  from site_content where key = 'home.join_title' and coalesce(title, '') <> ''
on conflict (key) do nothing;

insert into site_content (key, page, section, content, updated_at, updated_by)
select 'home.join.content', 'home', 'join', content, now(), 'migratie 20261208_content'
  from site_content where key = 'home.join_title' and coalesce(content, '') <> ''
on conflict (key) do nothing;

insert into site_content (key, page, section, title, updated_at, updated_by)
select 'verhuur.intro.title', 'verhuur', 'intro', title, now(), 'migratie 20261208_content'
  from site_content where key = 'verhuur.intro_title' and coalesce(title, '') <> ''
on conflict (key) do nothing;

insert into site_content (key, page, section, content, updated_at, updated_by)
select 'verhuur.intro.content', 'verhuur', 'intro', content, now(), 'migratie 20261208_content'
  from site_content where key = 'verhuur.intro_title' and coalesce(content, '') <> ''
on conflict (key) do nothing;

-- Oude sleutels (hierboven omgezet) en verweesde rijen die de code niet meer leest.
-- De verweesde info.*-rijen zijn oudere versies van teksten die sindsdien herschreven zijn.
delete from site_content where key in (
  'home.welcome_title', 'home.welcome', 'home.join_title', 'home.join',
  'verhuur.intro_title', 'verhuur.intro',
  'info.vragen', 'info.waariswat',
  'info.uniform.intro', 'info.uniform.details', 'info.uniform.webshop'
);

-- -----------------------------------------------------------------------------
-- 3. site_content: leeg = bewust leeg
-- -----------------------------------------------------------------------------
-- Vanaf nu betekent NULL "niet aangepast" (standaardtekst uit de code) en '' "bewust leeg".
-- Tot nu toe toonde de site bij '' toch de standaardtekst, dus alle bestaande '' -> NULL.
update site_content
   set title     = nullif(title, ''),
       content   = nullif(content, ''),
       image_url = nullif(image_url, '')
 where title = '' or content = '' or image_url = '';

-- Het bovenschrift op de verhuurpagina werd met "-" "leeggemaakt" omdat leegmaken niet kon.
update site_content set content = ''
 where key = 'verhuur.intro.eyebrow' and content = '-';

commit;

-- Controle achteraf (optioneel, apart uitvoeren):
-- select bank_iban, bank_holder, contact_email, contact_address, facebook_url, instagram_url,
--        kampas_url, verhuur_email, groepsadmin_inschrijf_url, kbo_number, reg_fee_first from settings;
-- select key, title, left(content, 60) from site_content order by key;
