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
5. Verhuur: info about renting the lokaal; requests currently go via Kampas.be / verhuur@kriko-m.be.
6. Portaal: leiding manage kalender, Kriko Echo, documenten, webshop (products, stock, orders) and site content.

**Do NOT (re-)introduce**
- **No kamp/weekend RSVP or registrations** — handled via S&G Groepsadmin and leiding emails.
- **No parent accounts / parent login** — login is leiding-only; webshop checkout is accountless.
- **No medical fiches or S&G member data** — that stays in S&G Groepsadmin.
- **No online payment gateways** (Mollie, Stripe, cards). Allowed payments, webshop and lidgeld:
  - bank transfer to `BE59 7360 6413 2626` with a **free reference** = the order number `KM-0001`
    (not a `+++…+++` structured reference), matched manually in KBC;
  - **cash or Payconiq at pickup** (webshop only, `payment_method = 'cash'`).

**Planned, not built:** in-house verhuur in the portaal (availability + requests), with Kampas.be kept only as a
listing that points to kriko-m.be. Don't block this work because older docs said "redirect to Kampas".

## 2. Organisation facts

- Naam: Scouts Kriko-M vzw — KBO **BE0409.040.288** — niet btw-plichtig (vrijgesteld).
- Adres: Industriepark-Noord 33, 9100 Sint-Niklaas — algemeen: groepsleiding@kriko-m.be.
- Spelling: **Kriko-M** (capital M). Takken: kapoenen, welpen, jonggivers (11–14), givers.

## 3. Architecture

- **Stack:** Next.js 16 (App Router, Turbopack) · React 19 · TypeScript `strict` · Supabase (Postgres, Auth,
  Storage) · Resend (mail) · vanilla CSS (`src/app/globals.css`) · FontAwesome · Vercel (+ Vercel Analytics).
- **Layout:** the app lives in `website/`; SQL in `supabase/`; CI in `.github/workflows/ci.yml` (lint + build).
- `src/app/(public)/` public pages · `src/app/portaal/` portaal (sidebar: `_components/PortaalSidebar.tsx`) ·
  `src/app/api/` route handlers (`api/admin/*` = portaal writes, `api/orders`, `api/contact`, ICS feeds).
- `src/lib/`: `supabase.ts` (server client, `createAdminClient()` = service role), `supabase-browser.ts`
  (browser client), `auth.ts` (role guards), `db.ts` (cached reads), `email.ts` (Resend), `ics.ts`, `types.ts`.
- **Data access is server-side.** Pages read via `lib/db.ts`; writes go through `api/admin/*`, which check the
  role with `lib/auth.ts` and then use the service-role client. Never send the service-role key or whole
  `settings` rows to client components.
- **Tables:** `settings` (one row: site facts, takken/leiding JSONB, ICS tokens, …), `site_content` (live-edited
  texts/photos), `calendar`, `echos`, `shop_products`, `orders`, `portal_resources`. Exact schema: `supabase/schema.sql`.
- **Live bewerken:** groepsleiding edits texts/photos on the public site itself (`?edit=true`,
  `components/editing/*`, stored in `site_content`).
- **Mail** (`lib/email.ts`): order confirmation to the customer, notifications to webshop/financial, contact form.

## 4. Accounts & roles

Three **shared** portaal accounts — leiding@, groepsleiding@ and webshop@kriko-m.be — each with one password.
The role is `app_metadata.role` (`leiding` | `groepsleiding` | `webshop`; `admin` = same rights as groepsleiding).
Guards in `src/lib/auth.ts`: `requireLeiding()` (all four), `requireWebshop()` (webshop, groepsleiding, admin),
`requireGroepsleiding()` (groepsleiding, admin). Always derive the role from `getUser()`, never from `getSession()`.

| Feature | leiding | webshop | groepsleiding |
|---|:-:|:-:|:-:|
| Portaal home, Agenda (leiding events), Documenten (read) | ✓ | ✓ | ✓ |
| Kriko Echo upload | ✓ | ✓ | ✓ |
| Kriko Echo approve / **delete** | | | ✓ |
| Agenda events tagged `groep` / `grl`, GRL agenda | | | ✓ |
| Documenten manage, Live bewerken, Leidingbeheer, Portaalinstellingen, accounts | | | ✓ |
| Webshop: orders, **products & prices**, stock, webshop settings | | ✓ | ✓ |

The API guard must match this table; hiding a button in the UI is not enough.

## 5. Caching, revalidation & storage

- Public pages: `export const revalidate = 86400` in `(public)/layout.tsx` (ISR 24 h).
- Reads in `lib/db.ts` are wrapped in `unstable_cache` with tags `settings`, `calendar`, `echos`,
  `shop-products`, `site-content`. Every write in `api/admin/*` must call `revalidateTag(<tag>, …)` for what it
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
   `.p-page` (left-aligned, max 1280 px), `.p-card`, `.p-section`, `.p-btn--*`, `.p-input`, `.p-chip`, `.p-badge--*`,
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
