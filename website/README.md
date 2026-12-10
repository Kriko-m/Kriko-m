# Kriko-M website

Website van **Scouts Kriko-M vzw** (Sint-Niklaas), live op <https://www.kriko-m.be>.

- **Publieke site:** info, takken, kalender (met iCal-feed), Kriko Echo, webwinkel (zonder account,
  betalen via overschrijving of cash/Payconiq bij afhaling), inschrijven (via S&G Groepsadmin), verhuur, contact.
- **Leidingsportaal** (`/portaal`): agenda, Kriko Echo, documenten, webshopbeheer en live bewerken van de site.
  Alleen voor leiding (3 gedeelde accounts: leiding, groepsleiding, webshop).

Gebouwd met Next.js 16 (App Router), React 19, TypeScript, Supabase (database, login, opslag) en Resend (mail),
gehost op Vercel. Regels en architectuur voor ontwikkelaars en AI-assistenten staan in [`../CLAUDE.md`](../CLAUDE.md);
het databaseschema en de migraties in [`../supabase/`](../supabase/).

## Lokaal starten

Vereist: Node.js 22.18 of nieuwer (CI en `npm run icons` gaan daarvan uit).

```bash
cd website
npm ci
cp .env.example .env.local   # en vul de sleutels in (zie hieronder)
npm run dev                  # http://localhost:3000
```

> **Let op:** er is geen aparte testdatabase. Met de echte sleutels praat localhost met de **live**
> database en verstuurt hij echte mails. Plaats lokaal dus geen testbestellingen, stuur geen
> contactformulieren en sla geen instellingen op.

| Commando | Wat |
|---|---|
| `npm run dev` | ontwikkelserver |
| `npm run build` | productiebuild (doet ook de typecheck) |
| `npm run lint` | ESLint |
| `npx tsc --noEmit` | alleen typecheck |
| `npm run icons` | app-iconen en favicons opnieuw maken uit `public/images/logo-finaal.png` |

## Omgevingsvariabelen

Zie [`.env.example`](.env.example). De echte waarden staan in Vercel (Project → Settings → Environment Variables)
en in Supabase (Project Settings → API).

| Variabele | Nodig | Wat |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | ja | URL van het Supabase-project |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | ja | publieke (anon) sleutel |
| `SUPABASE_SERVICE_ROLE_KEY` | ja | service-role-sleutel, alleen server-side — nooit delen of committen |
| `NEXT_PUBLIC_SITE_URL` | nee | basis-URL voor metadata, sitemap en links (standaard `https://www.kriko-m.be`) |
| `RESEND_API_KEY` | voor mails | zonder deze sleutel worden geen mails verstuurd |
| `RESEND_FROM` | nee | afzender van de webshopmails |
| `RESEND_FROM_CONTACT` | nee | afzender van het contactformulier |
| `RESEND_BCC` | nee | BCC (komma-gescheiden) op de bestelbevestiging aan de klant |

## Deploy

- Vercel bouwt en publiceert automatisch elke push naar `main` (www.kriko-m.be); andere branches krijgen een
  preview-URL.
- GitHub Actions ([`.github/workflows/ci.yml`](../.github/workflows/ci.yml)) draait `npm run lint` en
  `npm run build` op elke push naar `main` en op elke pull request.
- Databasewijzigingen gaan niet mee met een deploy: die voer je met de hand uit in
  **Supabase → SQL Editor** (zie `supabase/`).
