# Kriko-M website — instructions for AI assistants

Single source of truth for AI assistants (Claude, Gemini, …) working on this repo. Keep it short and true:
when the code changes a rule below, update this file in the same commit.

---

## 1. What the site is (and is not)

Website of **Scouts Kriko-M vzw** (Scouts & Gidsen Vlaanderen, Sint-Niklaas), live at **https://www.kriko-m.be**.
A **public info site** plus a **leiding-only portaal** (`/portaal`). Guiding principle: **keep it minimal** —
structured self-service for parents and visitors; email (sent from S&G Groepsadmin) and WhatsApp remain the
group's communication channels.

**Jobs of the site**
1. Public info: practical info, history, takken, leiding contacts, kalender with iCal feeds.
2. Kriko Echo: monthly edition (PDF) to read and download.
3. Inschrijven: guide new/existing members to the S&G Groepsadmin form + lidgeld payment instructions.
4. Webwinkel: accountless ordering of scoutskledij (t-shirt, trui, das, kentekens), confirmation mail via Resend,
   pickup at the uniformverantwoordelijke.
5. Verhuur: info about renting the lokaal + availability per night: the verhuurverantwoordelijke opens nights in
   the portaal, groups request any stay whose nights are all open and free (§7c). Kampas.be stays only as a listing that points to kriko-m.be. Contracts and signing
   happen by mail, outside the site.
6. Portaal: leiding manage kalender, Kriko Echo, documenten, webshop (products, stock, orders) and site content.
7. Evenementen: in-house inschrijvingen for the group's own events (BBQ, Bidongfeesten, Kubb-toernooi), built per
   event in the portaal (form builder, list, Excel export, live Google Sheet via `IMPORTDATA`).

**Do NOT (re-)introduce**
- **No kamp/weekend RSVP or registrations** — handled via S&G Groepsadmin and leiding emails. The only
  registrations on the site are the evenementen forms (food/drink orders for public group events, §7b).
- **No parent accounts / parent login** — login is leiding-only; webshop checkout is accountless.
- **No medical fiches or S&G member data** — that stays in S&G Groepsadmin.
- **No online payment gateways** (Mollie, Stripe, cards). Allowed payments, webshop and lidgeld:
  - bank transfer to `BE59 7360 6413 2626` with a **free reference** = the order number `KM-0001`
    (not a `+++…+++` structured reference), matched manually in KBC;
  - **cash or Payconiq at pickup** (webshop only, `payment_method = 'cash'`).
  - Evenementen: transfer to the IBAN set per form (in practice `BE28 7370 2296 7320`) with free reference
    `PREFIX-001` (e.g. `BBQ27-042`). There is **no "pay at the kassa" choice**: only people who forgot to transfer
    pay at the kassa, and leiding then mark them Betaald.

**Verhuur (see `PLAN_VERHUUR.md`, §7c):** in-house since fase 1–3 (availability, requests, waarborg
afrekening). Not yet pushed/launched. Don't block this work because older docs said "redirect to Kampas".

## 2. Organisation facts

- Naam: Scouts Kriko-M vzw — KBO **BE0409.040.288** — niet btw-plichtig (vrijgesteld).
- Adres: Industriepark-Noord 33, 9100 Sint-Niklaas — algemeen: groepsleiding@kriko-m.be.
- Spelling: **Kriko-M** (capital M). Takken: kapoenen, welpen, jonggivers (11–14), givers.

## 3. Architecture

- **Stack:** Next.js 16 (App Router, Turbopack) · React 19 · TypeScript `strict` · Supabase (Postgres, Auth,
  Storage) · Resend (mail) · vanilla CSS (`src/app/globals.css`) · FontAwesome · Vercel (+ Vercel Analytics).
- **Region:** Supabase runs in `eu-west-1` (Ireland); `website/vercel.json` pins Vercel functions to `dub1` next to
  it. Keep them together, and run independent Supabase queries in parallel (`Promise.all`), not one after another.
- **Layout:** the app lives in `website/`; SQL in `supabase/`; CI in `.github/workflows/ci.yml` (lint + build).
- `src/app/(public)/` public pages · `src/app/portaal/` portaal (sidebar: `_components/PortaalSidebar.tsx`) ·
  `src/app/api/` route handlers (`api/admin/*` = portaal writes, `api/orders`, `api/contact`, ICS feeds).
- `src/lib/`: `supabase.ts` (server client, `createAdminClient()` = service role), `supabase-browser.ts`
  (browser client), `auth.ts` (role guards), `db.ts` (cached reads), `email.ts` (Resend), `ics.ts`, `types.ts`.
- **Data access is server-side.** Pages read via `lib/db.ts`; writes go through `api/admin/*`, which check the
  role with `lib/auth.ts` and then use the service-role client. Never send the service-role key or whole
  `settings` rows to client components.
- **Tables:** `settings` (one row: site facts, takken/leiding JSONB, ICS tokens, …), `site_content` (live-edited
  texts/photos), `calendar`, `echos`, `shop_products`, `orders`, `portal_resources`, `event_forms`,
  `event_registrations`, `rental_open_nights`, `rental_settings`, `rental_requests`, `rental_watchers`.
  Exact schema: `supabase/schema.sql`.
- **Live bewerken:** groepsleiding edits texts/photos on the public site itself (`?edit=true`,
  `components/editing/*`, stored in `site_content`).
- **Mail** (`lib/email.ts`): order confirmation to the customer, notifications to webshop/financial, contact form.

## 4. Accounts & roles

Five **shared** portaal accounts — leiding@, groepsleiding@, webshop@, evenementen@ and verhuur@kriko-m.be — each
with one password. The role is `app_metadata.role` (`leiding` | `groepsleiding` | `webshop` | `evenementen` |
`verhuur`; `admin` = same rights as groepsleiding, never assigned). Guards in `src/lib/auth.ts`: `requireLeiding()`
(leiding, groepsleiding, webshop, admin — **not** evenementen or verhuur), `requireWebshop()` (webshop,
groepsleiding, admin), `requireEvenementen()` (evenementen, groepsleiding, admin), `requireVerhuur()` (verhuur,
groepsleiding, admin), `requireGroepsleiding()` (groepsleiding, admin). Always derive the role from
`getUser()`, never from `getSession()`.

| Feature | leiding | webshop | evenementen | verhuur | groepsleiding |
|---|:-:|:-:|:-:|:-:|:-:|
| Portaal home, Agenda (leiding events), Documenten (read) | ✓ | ✓ | | | ✓ |
| Kriko Echo upload | ✓ | ✓ | | | ✓ |
| Kriko Echo approve / **delete** | | | | | ✓ |
| Agenda events tagged `groep` / `grl`, GRL agenda | | | | | ✓ |
| Documenten manage, Live bewerken, Leidingbeheer, Portaalinstellingen, accounts | | | | | ✓ |
| Webshop: orders, **products & prices**, stock, webshop settings | | ✓ | | | ✓ |
| Evenementen: public evenementen (calendar rows `is_evenement` + only `groep`), forms, inschrijvingen | | | ✓ | | ✓ |
| Verhuur: nachten openzetten, aanvragen, tarieven, reglement, private verhuur-feed | | | | ✓ | ✓ |

The evenementen account sees only Evenementen; through `api/admin/calendar` it may only create/edit/delete
public evenementen (the API forces `audience = ['groep']`, `is_evenement = true`).

The API guard must match this table; hiding a button in the UI is not enough.

## 5. Caching, revalidation & storage

- Public pages: `export const revalidate = 86400` in `(public)/layout.tsx` (ISR 24 h).
- Reads in `lib/db.ts` are wrapped in `unstable_cache` with tags `settings`, `calendar`, `echos`,
  `shop-products`, `site-content`; evenementen reads (`lib/evenementen-db.ts`) use `event-forms`; verhuur reads (`lib/verhuur-db.ts`) use `verhuur`. Every write in `api/admin/*` must call `revalidateTag(<tag>, …)` for what it
  changed. Note: in Next 16 `revalidateTag(tag, 'max')` is stale-while-revalidate (the next visitor still gets
  the old page once); use `{ expire: 0 }` when the change must show immediately.
- A new public data source = a new cached getter in `lib/db.ts` with its own tag.
- **Storage buckets** (legacy names, keep them): `kamp-fotos` (images, resized with `sharp` in
  `api/admin/upload`), `kamp-bestanden` (documents), `echos` (Kriko Echo PDFs; upload via signed URL
  `api/admin/echos/upload-url`, download via `api/echos/download/[filename]`).

## 6. Calendar — 3 agendas & audience tags

- One `calendar` table; visibility comes from `audience TEXT[]`. Valid tags:
  `leiding | kapoenen | welpen | jonggivers | givers | groep | grl` (DB CHECK + `AudienceTag` in `lib/types.ts`).
- **Publiek / ouders:** events tagged `groep` → website + `/api/kalender/ics`.
- **Leiding:** everything except `grl` → portaal + `/api/leiding/ics/[token]` (`settings.leiding_ics_token`).
- **Groepsleiding:** everything incl. `grl` → portaal + `/api/groepsleiding/ics/[token]`
  (`settings.groepsleiding_ics_token`). Both tokens are secrets: never send them to anonymous visitors.
- Tagging or editing `groep`/`grl` events requires `requireGroepsleiding()` (API `/api/admin/calendar` and the
  `LeidingCalendar` UI). Regular leiding can't see or select `grl`.
- Dates are **local calendar days**: use `parseLocalDate` / `toLocalDateStr` / `eachDayBetween` from
  `portaal/_components/calendarDates.ts`; never mix `new Date('YYYY-MM-DD')` with `toISOString()` (DST bugs).
- Shared ICS helpers: `src/lib/ics.ts`.

## 7. Webshop

- Accountless checkout (`api/orders`): order number `KM-0001` doubles as the payment reference.
- Order statuses: `niet_betaald` → `betaald` → `afgehaald` (older status values in `types.ts` are legacy).
- Stock: one key rule in `lib/shop-stock.ts` (product without sizes = key `'default'`), used by portaal and API.
  Stock is only written from the stock editor on Producten (delta-merged) and by order status changes — never from the
  article editor. New products start `active: false`.
- Prices and product names always come from the database, never from the client's cart.

## 7b. Evenementen (inschrijvingen)

- An evenement **is** a `calendar` row (`is_evenement`, audience `['groep']`); `event_forms.calendar_id` links a
  form to it (one event can have several forms, e.g. BBQ + Kubb). Editing the event in Agenda or Evenementen is
  the same record. The calendar row can't be deleted while a form references it.
- An evenement is always public with only the tag `groep`: the calendar API forces `audience = ['groep']` whenever
  `is_evenement` is set (Agenda switch "Evenement maken", groepsleiding only).
- Portaal: `/portaal/evenementen` = the upcoming event large (carousel if several) + past events as small cards;
  `/portaal/evenementen/<calendar id>?tab=agenda|formulier|inschrijvingen&formulier=<form id>` is one page per event
  (components in `portaal/evenementen/_components/`), opening on Agenda-item (the calendar row + banner; old `?tab=info`
  falls back to it). The grey tab bar shows Agenda-item, then per form a pair Formulier + Inschrijvingen (a dashed
  "Formulier maken" tab while there is none). The topbar holds only the breadcrumb (`TopbarCrumbs`) and event-wide
  actions (button Nieuw formulier + a trash icon for Evenement verwijderen); actions of one tab sit on that tab itself.
  The Agenda-item tab and the Agenda pop-up (`KalenderActiviteitModal`) render the same fields from
  `portaal/_components/ActiviteitVelden.tsx` (draft, validation, payload): a new calendar field goes there, once. Two texts, kept apart:
  the event `description` is the **short teaser for the kalender** (Agenda-item), the form `intro` is the **long uitleg on
  the inschrijfpagina** (menu, planning, thema). Switching tab or form with unsaved changes asks first.
- Form = a header (title + intro) and **blocks** (`event_forms.blocks`, Google Forms style), one model for choices
  and questions. The builder offers only what the forms use: "Aantal per optie" (`selectie` with `quantities`, e.g.
  Eten), `meerkeuze`, `keuzelijst`, `kort`, `lang`, `tekst` (`BUILDER_BLOCK_TYPES`); older types (`selectie` without
  quantities, `getal`, `telefoon`, `email`, `datum`) still work in existing forms. Every form has exactly one fixed
  block `gegevens` (voornaam, naam, e-mail; movable, not removable). Blocks with `after: true` (text only) form the part
  **"Na het inschrijven"**, shown on the confirmation screen and in the mail; the old `confirmation_text` is turned into
  such a block on read (`sanitizeBlocks(blocks, confirmation_text)`) and emptied on save. Price per block: `geen`,
  `per_optie` or `zelfde` ("Vaste prijs"). **No jetons in the model:** jetons are bought with money ("10 jetons" = an
  option with a price); how many to prepare follows from the counts. `counts_people` (choice/getal blocks) adds the
  chosen amounts to `event_registrations.people` (column `jetons` stays 0). Old `sections`/`fields` are converted on
  read (`legacyToBlocks`) and emptied on save.
  The builder (`FormBuilder.tsx`) starts right under the tabs; the Instellingen card beside the blocks (above them
  below 1280 px) holds voorbeeld, status + Link kopiëren on one line, deadline, betaling (IBAN field + VZW button,
  prefix) and Formulier verwijderen. The ref prefix locks once the form has been open (or has registrations; also
  enforced in the API) and then shows as a greyed-out field. Payment is always a transfer: `payment_choice` is always
  `overschrijving` and `allow_pay_on_site` is a legacy column (forced true, unused). New forms get the vzw IBAN (`VZW_IBAN` in
  `lib/evenementen.ts`) unless copied.
  A form without prices asks no IBAN/payment. Shared, pure logic in `lib/evenementen.ts`: `buildRegistration(form,
  values, strict)` is the single price/validation rule (public API strict, portaal not); `values` = `{blockId: …}`,
  `valuesOf()` rebuilds them from a registration. Lines (choices with their price) and answers are stored as a
  snapshot. The public page, the voorbeeld and "Manueel toevoegen" render the same `FormBlockFields`. The public page
  has two steps: 1. the form ("Verder"), 2. an overzicht (choices, total, "Gelieve €X over te schrijven naar IBAN";
  Vorige / Inschrijven); only Inschrijven registers, and the reference is shown after that (page + mail). After
  registering, the other open forms of the same event get a button (page + mail).
- Status `concept` (portaal only) → `open` (public page `/evenementen/<slug>` + Inschrijven button on the kalender
  until `closes_on`) → `gesloten`. No live counters or capacity on the public side. The link of a form that is not
  open never 404s: `formAvailability()` (`lib/evenementen.ts`) shows "nog niet open" for a concept (unless the event is
  past) and "te laat" for gesloten / past `closes_on`; the page then sends only the header, not intro/blocks/IBAN.
- Public POST `api/evenementen/inschrijven` (honeypot, timing, rate limit `evenementen`) → numbered atomically
  (`next_event_registration_number`), confirmation mail via Resend. Late registrations: "Manueel toevoegen".
- Inschrijvingen tab: overzicht per vraag (counts, personen; no money totals), then one card holding the toolbar
  (search, Exporteren, Manueel toevoegen) and the table; from 1024 px that card may be wider than the page (up to the
  screen edges, `.p-ev-wide`). Sorting by clicking the column headers (Nr, Naam, Totaal, Status; again = reverse);
  geannuleerd rows always last. Columns: Nr, Naam, answers (a header row per block above its option columns), Totaal,
  Status (short: "/" = niet betaald, "Betaald"); no payment column. The table runs with the page (no inner vertical
  scroll), zebra rows, Nr + Naam sticky on the left, and a floating horizontal scrollbar at the bottom of the screen
  (`portaal/_components/StickyHScroll.tsx`: whoever the user moves leads, positions mapped by ratio).
- Exports: `.xlsx` from the portaal (`lib/xlsx.ts`, no dependency) and a read-only CSV feed
  `api/evenementen/sheet/<sheet_token>` for Google Sheets `IMPORTDATA`. The token is a secret per form
  (regenerable), never in public pages.

## 7c. Verhuur (lokaal)

- **Per night, not per period.** A night is named after the day it starts (`2027-03-13` = night Sat→Sun). A stay:
  arrival = first night, departure = day of leaving (no night); nights = departure − arrival. Every night is closed
  (public: red) unless it is in `rental_open_nights`. Whether a night is `vrij` / `in_optie` / `bezet` follows from
  the active `rental_requests` on it; publicly `bezet` looks the same as closed. Open/close only through
  `rental_nights_set(nights[], open)` (`api/admin/verhuur/nachten`, explicit list or from/to + weekdays); a night
  held by an active request does not close (returned in `held`).
- `rental_settings` (one row): price per person per night, minimum persons, forfaits (JSONB), waarborg, EGW rates
  (JSONB, per unit), vzw IBAN (`BE28 7370 2296 7320`, not the groepskas), reglement PDF, public note, `min_nights`
  (minimum stay for requests from the site), and the secret
  `ics_token` for `api/verhuur/ics/<token>`. Never send `ics_token` to public pages (`getPublicVerhuur()` strips it).
- `rental_requests`: aanvragen `VH-0001` (status `nieuw` → `goedgekeurd` → `contract_verstuurd` → `bevestigd` →
  `afgehandeld`, or `geweigerd` / `ingetrokken`, which are final). An active request holds its nights: two active
  requests never share a night (exclusion constraint `rental_requests_no_overlap`, `23P01`). Create only through
  `rental_request_create(arrival, departure, data)` (checks every night is open, the minimum and no overlap; errors
  `niet_open`, `niet_vrij`, `te_kort`, `data_ongeldig`), change status only through `rental_request_set_status()`.
  `manual = true`: a booking entered in the portaal (`POST api/admin/verhuur/aanvragen`, e.g. via Kampas): no open
  nights or minimum needed, no mails. `status_token` = secret link to the
  public huurder page `/verhuur/aanvraag/<token>` (stepper Ontvangen → … → Afgerekend, "wat nu", betalen with IBAN +
  reference, afrekening, verblijf + `.ics` via `api/verhuur/aanvraag/<token>/ics`, vertrek-checklist, buurt, contact;
  shared texts in `components/verhuur/verhuurTeksten.ts`); never list the token in the portaal or other pages.
- Afrekening (on `rental_requests`): `meter_readings` (snapshot of the EGW rate + begin/end reading),
  `extra_costs`, `deposit_settled`, `settlement_sent_at`. `computeSettlement()` in `lib/verhuur.ts` is the single
  rule: waarborg − EGW − kosten = terug (+) / nog te betalen (−). PDF: `lib/verhuur-pdf.ts`; GET/POST
  `api/admin/verhuur/aanvragen/[id]/afrekening` (download / mail with PDF). Ticking `deposit_settled` sets the status
  `afgehandeld` (and back). Excel export per year is built in the browser (`lib/xlsx.ts`).
- Privacy cleanup without a cron: `cleanupOldRequests()` runs when `/portaal/verhuur` loads (geweigerd/ingetrokken
  deleted 3 months after the period, afgehandeld anonymised after 2 years). There are no scheduled jobs.
- `rental_watchers`: "mail me als het vrijkomt" (email + arrival/departure only, only while those nights are in
  optie). When a request is geweigerd/ingetrokken (`notifyWatchers(arrival, departure)` in `lib/verhuur-db.ts`)
  everyone whose dates overlap gets one mail at the same time and is wiped; on `bevestigd` they are wiped without mail.
- Pure logic and types: `lib/verhuur.ts` (`estimatePrice`, `nightsInRange`, `stretchesOf`, `checkStay`, `validateRequest`,
  input sanitizing);
  reads: `lib/verhuur-db.ts`; mails: `lib/verhuur-email.ts`. **Mail dry-run:** in development (localhost) verhuur
  mails are only logged, never sent; `VERHUUR_MAIL_DRYRUN=1|0` forces it. Portaal: `/portaal/verhuur` (tabs
  Aanvragen / Verhuringen / Kalender / Tarieven en info, `?tab=`). Aanvragen = only `nieuw` (plus a folded archive
  geweigerd/ingetrokken); Verhuringen = goedgekeurd → bevestigd: "Af te handelen" (stay over, not afgehandeld) on top,
  then the coming ones per month, afgehandeld in a folded archive. A row opens one detail pop-up (`AanvragenPanel.tsx`,
  `view` prop) with the status actions top-right. Kalender (`KalenderPanel.tsx`): two months side by side, one cell per night, click or
  drag (shift-click extends) → a bar with only buttons: Openzetten / Sluiten / Boeking toevoegen; clicking an empty spot
  beside the calendar clears the selection; a single click on a night held by a request opens a small pop-up with
  "Open aanvraag/verhuur" (opens its detail in Aanvragen or Verhuringen); "Reeks" opens or closes from/to + weekdays. Writes: `api/admin/verhuur/nachten`, `api/admin/verhuur/aanvragen[/id]` and `api/admin/verhuur/instellingen` (`requireVerhuur()`), always
  `revalidateTag('verhuur', { expire: 0 })`. Public writes: `api/verhuur/aanvragen` (honeypot, timing, rate limit
  `verhuur`), `api/verhuur/aanvraag/[token]` (intrekken), `api/verhuur/volgen` (rate limit `verhuurVolgen`).
- Public `/verhuur` (Kampas-style): banner, then a photo carousel left (`components/verhuur/VerhuurCarousel.tsx`,
  photos = `site_content` `verhuur.gallery.photos`) and the availability card right (`VerhuurBoeking.tsx` with
  `BeschikbaarheidKalender.tsx`, one month), below that the info in tabs (`VerhuurTabs.tsx`: Accommodatie, Prijzen,
  Ligging & buurt, Huishoudelijk reglement, Veelgestelde vragen; `#id` opens a tab). Styles in
  `(public)/verhuur/verhuur.css`. Each calendar day is split diagonally, top-left = the night before, bottom-right =
  the night that starts (white vrij, ochre in optie, bordeaux dicht/bezet; the chosen stay is green). Click arrival
  then departure → Aanvragen opens the **request pop-up** on the same page (`AanvraagForm.tsx`: calendar + dates,
  required richtuur of arrival/departure `arrival_time`/`departure_time` 'HH:MM', group, contact, akkoord);
  `/verhuur?aankomst=…&vertrek=…` opens it directly and the old `/verhuur/aanvragen` redirects there. Clicking a night
  in optie offers "Mail me als ze vrijkomt". Texts via Live bewerken. If the tables don't exist the card falls back to
  the Kampas button.
- The site never makes, sends or stores contracts, invoices or annulations: contracts go by mail.

## 8. Design system

**Colors — public site** (`:root` in `globals.css`)
| Token | Value | Use |
|---|---|---|
| `--color-primary` | `#650B19` | bordeaux: nav, buttons, accents (also `themeColor`) |
| `--color-primary-dark` | `#3a0710` | footer, dark headers |
| `--color-accent` / `--color-secondary` | `#FCF4D7` | crème accent (hover `#F0E5BD`, light `#FDF8E7`) |
| `--color-bg-linen` | `#F0ECE4` | page background |
| `--color-bg-white` | `#FFFFFF` | cards, modals |
| `--color-kapoenen` / `-welpen` / `-jonggivers` / `-givers` | `#F4C842` / `#2E8B3A` / `#E07B1A` / `#1A3FB5` | tak colors |

**Colors — portaal (navy)**: `--portaal-header-bg` `#162544`, `--portaal-header-accent` / `--portaal-btn-primary`
`#243B6B`, `--portaal-bg` `#D9D9D9`, `--portaal-btn-secondary` `#EBF0F9`, `--portaal-text-dark` `#162544`.
New portaal UI uses the `--p-*` tokens and `p-*` classes from `src/app/portaal/portaal.css` (navy `--p-navy`
`#162544` / `--p-navy-2` `#243B6B`, plus success/warning/danger). `body.portal-theme` remaps the legacy
`--color-*` variables to the same navy palette, so older inline styles no longer show green/gold.

**Fonts** (self-hosted via `next/font` in `src/app/layout.tsx`)
- Display (hero/page titles): **Rubik Dirt**, CSS variable `--font-londrina` (old name, kept on purpose).
- Body & interface: **Outfit** (`--font-outfit`, `--font-body`).
- Sub-headings: **Nunito** (`--font-nunito`, `--font-heading`).

## 9. Frontend rules

1. **Theme switching:** `components/ThemeSynchronizer.tsx` (in the root layout) adds `portal-theme` + `portaal`
   to `<html>`/`<body>` on `/portaal*` routes and sets `theme-color` and backgrounds; CSS
   `html:has(body.portal-theme)` paints the portaal navy. Never put `padding-top` on the global `body`.
2. **Public header:** `.site-header` (optional alert banner + `.mainnav`) is in normal flow, never `fixed`:
   `position: sticky; top: 0` above 992 px, `position: relative` at ≤ 992 px. So `.public-layout-content` needs
   no `padding-top`. `body` uses `overflow-x: clip` (not `hidden`, which breaks sticky). The mobile menu
   (`.nav-links`) is `position: absolute; top: 70px` under the relatively positioned `.mainnav`.
3. **Hero images:** `next/image` (via `EditableImage`) with `priority`, `fill`, `objectFit: 'cover'` — never a CSS
   `background-image` for the main hero. Give hero sections a background color so they don't flash white.
4. **Contact details:** phone numbers and email addresses are shown plainly (no obfuscation components): phones
   via `components/PhoneLink.tsx` (`tel:`), email addresses with `components/CopyButton.tsx`. Wrap physical
   addresses in `https://www.google.com/maps/search/?api=1&query=…`.
5. **CSS files are ASCII:** use hex escapes in `content` (e.g. `content: '\269C'`), no literal emoji or special
   characters in `.css` (they turn into mojibake).
6. **Portaal UI:** build pages from `portaal.css` + `portaal/_components/ui.tsx`, not inline styles:
   `.p-page` (centered, max 1280 px), `.p-card`, `.p-section`, `.p-btn--*`, `.p-input`, `.p-chip`, `.p-badge--*`,
   `Tabs`, `PortaalModal` (portal on `<body>`, z 2000, Escape closes only the top layer), `PopoverMenu` (⋮ menus,
   z 2100), `SaveBar` (one sticky save bar per page for unsaved changes), `TopbarActions` (page buttons in the
   topbar), `EmptyState`. Breakpoints: phone < 768, compact 768–1279, wide ≥ 1280; sidebar fixed from 1024 px,
   drawer + bottom bar below. Nav items live in `_components/portaalNav.ts`; the Overzicht has no nav item (the
   logo links to it) and Instellingen is the gear in the sidebar footer. Webshop settings are the Webshop tab of
   `/portaal/instellingen` (the webshop account sees only that tab; `/portaal/webshop/instellingen` redirects). Never define a component inside
   another component (it remounts every render and breaks drag and focus): use a `renderX()` function.
   `PortaalToast` owns its timer (callers only set/clear the toast, no own `setTimeout`); `ConfirmDialog` sits at
   z-index 4000 (above modals, below the toast). Don't keep client state in `localStorage` that hides server data.
   Documenten categories exist only as `portal_resources.category` values; "Algemeen" and "Groeps" are reserved
   ("Groeps" is shown as "Groepsleiding"; categories differing only in case are shown as one).
7. **Language:** all UI text in Dutch (Flemish); code comments may be Dutch or English.

## 10. Database workflow (Supabase)

- `supabase/schema.sql` describes the live database and is the **source of truth**.
- A schema/data change = a new dated file `supabase/migrations/YYYYMMDD_<onderwerp>.sql` (same day: add a
  suffix, e.g. `20261208b_…`), idempotent where possible. After it has been run live, update `schema.sql`
  in the same change. Details: `supabase/README.md`.
- Migrations are **run by hand by the user**: never run them yourself. `npx supabase db push` does NOT apply them.
  Always give the user (a) the exact SQL, (b) **why** it is needed, and (c) the steps:
  **Supabase → SQL Editor → New query → paste → Run**, plus a query to verify the result.

## 11. Safety rules

- **localhost = production.** `website/.env.local` points to the **live** Supabase and Resend. While testing
  locally: browse read-only. No test orders, contact forms, uploads, settings saves or deletes — they hit real
  data and send real mail.
- **The GitHub repo is public.** Never commit personal data (phone numbers, names of members, private email
  addresses), secrets or `.env*` files (only `website/.env.example`).
- The service-role key is server-only (`createAdminClient()`), never in client components or `NEXT_PUBLIC_*`.

## 12. Next.js 16

This is NOT the Next.js from your training data: APIs, conventions and file structure differ. Before writing
Next-specific code, read the relevant guide in `website/node_modules/next/dist/docs/` and heed deprecation
notices (e.g. `middleware.ts` → `proxy.ts`, `revalidateTag(tag, profile)`).

## 13. Commands

Run in `website/` (on Windows via `cmd /c "…"` if PowerShell blocks npm scripts):

| Command | What |
|---|---|
| `npm run dev` | dev server on http://localhost:3000 (root `.claude/launch.json`: `kriko-next`) |
| `npx tsc --noEmit` | type check |
| `npm run lint` | ESLint (CI fails on errors) |
| `npm run build` | production build (CI runs lint + build on every push/PR) |
| `npm run icons` | regenerate app icons/favicons from `public/images/logo-finaal.png` |

Deploy: Vercel builds `main` automatically; env vars live in Vercel (see `website/.env.example`).

## 14. Working with the user & git

- Talk to the user in **Dutch (Flemish)**. For anything beyond a small fix: propose a short plan, wait for OK.
- After a verified change (tsc + lint + build green, browser check where relevant): **commit locally** with a
  semantic message (`feat:`, `fix:`, `docs:`, `style:`, `chore:`, `refactor:`).
- **Never push** to GitHub unless the user explicitly asks.
