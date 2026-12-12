# Database (Supabase)

| Bestand | Wat |
|---|---|
| `schema.sql` | **Bron van waarheid.** Beschrijft de live database volledig: tabellen, standaardwaarden, constraints, indexen, RLS-policies, triggers en storage-buckets. Bouwt een lege database volledig op. Draai het niet op de live database. |
| `migrations/JJJJMMDD_onderwerp.sql` | Eén bestand per wijziging aan de live database, op datum. |

## Een wijziging aan de database doorvoeren

1. Schrijf een nieuw bestand `migrations/JJJJMMDD_onderwerp.sql`. Twee op dezelfde dag? Geef het tweede bestand een `b` na de datum (bv. `20261209b_...`).
   - Bovenaan in gewone taal: wat het doet en waarom.
   - Zet alles in `BEGIN; … COMMIT;`, zodat er niets halfwegs blijft hangen.
   - Maak het idempotent waar het kan (`IF NOT EXISTS`, `DROP … IF EXISTS`), zodat opnieuw draaien geen kwaad kan.
   - Wordt er data verwijderd? Controleer dat eerst en stop met `RAISE EXCEPTION` als er iets verloren zou gaan.
2. Verwerk dezelfde wijziging in **`schema.sql`**, zodat dat bestand de database blijft beschrijven zoals ze na de migratie is.
3. Draai de migratie **met de hand**: Supabase → **SQL Editor** → **New query** → plak het hele bestand → **Run**.
   `npx supabase db push` gebruikt deze bestanden **niet**.
4. Controleer het resultaat, bv. door de structuur opnieuw op te vragen (`information_schema.columns`, `pg_policies`, `pg_constraint`).
5. Commit de migratie en `schema.sql` samen.

## Regels

- **Geen persoonsgegevens** in SQL-bestanden (namen, gsm-nummers, e-mails van personen, echte tokens). De GitHub-repo is publiek.
- De app praat **alleen server-side** met de database, via de **service_role**-sleutel (die negeert RLS). De publieke anon-sleutel dient enkel om in te loggen. Daarom: RLS aan op elke tabel, **geen policies** en **geen tabelrechten** voor `anon`/`authenticated`.
- Een nieuwe tabel krijgt van Supabase automatisch alle rechten voor `anon`/`authenticated`. Zet daarom in dezelfde migratie `ALTER TABLE … ENABLE ROW LEVEL SECURITY;` en `REVOKE ALL ON public.<tabel> FROM anon, authenticated;`.
- Wijzig nooit een migratie die al gedraaid is. Een correctie wordt een nieuwe migratie.
- Lokaal (`website/.env.local`) wijst naar de **productiedatabase**. Test geen schrijfacties lokaal.

## Overzicht

| Tabel | Inhoud |
|---|---|
| `settings` | één rij (`id = 1`): werkjaar, bankgegevens, e-mails, takken + leiding (JSONB), ICS-tokens, webshop- en portaalinstellingen |
| `site_content` | bewerkbare teksten en foto's van de publieke site (`key = pagina.blok.veld`; NULL = standaardtekst uit de code) |
| `calendar` | alle activiteiten; zichtbaarheid via `audience`-tags (`groep` = publiek, `grl` = enkel groepsleiding) |
| `echos` | Kriko Echo per tak per maand (PDF in bucket `echos`) |
| `shop_products` | webwinkelartikelen + voorraad (`stock` JSONB per maat) |
| `orders` | bestellingen: status `niet_betaald` → `betaald` → `afgehaald`, betaalwijze `overschrijving` of `cash` |
| `portal_resources` | documenten en snelkoppelingen in het portaal |
| `event_forms` | inschrijfformulieren voor groepsevenementen (BBQ, Bidong, Kubb); hangt aan een `calendar`-rij, rubrieken/artikelen/vragen in JSONB, status `concept` → `open` → `gesloten` |
| `event_registrations` | inschrijvingen per formulier (gekozen artikelen als JSONB-snapshot, mededeling `PREFIX-001`, status `open`/`betaald`/`geannuleerd`) |
| `rental_open_nights` | nachten die open staan voor verhuur (één rij per nacht, genoemd naar de dag waarop ze begint); openzetten en sluiten via `rental_nights_set()` |
| `rental_settings` | één rij (`id = 1`): verhuurtarieven, forfaits en EGW-tarieven (JSONB), waarborg, rekeningnummer, reglement, meldingsadres, termijn voor het contract, geheim token van de verhuur-feed |
| `rental_requests` | verhuuraanvragen `VH-0001`: aankomst en vertrek, groep, contact, aantallen, vaste prijskopie, status met tijdstempels, betaalvinkjes, geheime code van de statuspagina, afrekening (meterstanden, kosten, waarborg afgerekend). Aanmaken via `rental_request_create()`, status wijzigen via `rental_request_set_status()`; twee actieve aanvragen delen nooit een nacht. `manual` = boeking ingegeven in het portaal |
| `rental_watchers` | "mail me als het vrijkomt": aankomst/vertrek + e-mailadres, gewist na de mail of als die nachten bezet worden |
| `portal_account_secrets` | versleutelde wachtwoorden van de 5 portaalaccounts (sleutel `PORTAL_PASSWORD_KEY` staat in Vercel, niet in de database) |
| `rate_limits` | tellers voor de limiet op bestellingen, contactberichten en evenement-inschrijvingen (via functie `hit_rate_limit`) |

Storage-buckets: `echos`, `kamp-fotos` (alle foto's), `kamp-bestanden` (overige bestanden). De `kamp-`namen zijn historisch maar blijven zo: hernoemen betekent alle bestanden verplaatsen en alle opgeslagen URL's aanpassen.
