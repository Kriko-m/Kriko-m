import type { Metadata } from 'next'
import { getSettings, getSiteContent } from '@/lib/db'
import PhotoGallery from '@/components/PhotoGallery'
import EditableText from '@/components/editing/EditableText'
import EditableImage from '@/components/editing/EditableImage'
import CopyButton from '@/components/CopyButton'
import Link from 'next/link'
import PrijsRekenhulp from '@/components/verhuur/PrijsRekenhulp'
import VolgenKnop from '@/components/verhuur/VolgenKnop'
import BeschikbaarheidKalender from '@/components/verhuur/BeschikbaarheidKalender'
import './verhuur.css'
import { getPublicVerhuur } from '@/lib/verhuur-db'
import { todayInBrussels } from '@/lib/evenementen'
import {
  FORFAIT_PER_LABEL,
  formatEuro,
  formatMonth,
  formatPeriod,
  nightsBetween,
  nightsLabel,
  stretchesOf,
  type DateRange,
} from '@/lib/verhuur'

export const metadata: Metadata = { title: 'Verhuur lokaal' }

const PHOTOS = Array.from({length: 8}, (_,i) => `/images/verhuur/lokaal-0${i+1}.jpg`)

// Veelgestelde vragen: standaardtekst hier, aanpasbaar via Live bewerken.
const FAQ = [
  {
    id: 'wie',
    q: 'Wie mag ons lokaal huren?',
    a: 'Enkel jeugdbewegingen (scouts, chiro, KSA, KLJ, ...). We verhuren niet aan studentenverenigingen en fuiven zijn niet toegelaten.',
  },
  {
    id: 'slapen',
    q: 'Hoeveel personen kunnen er slapen?',
    a: 'Binnen is er een slaapruimte voor 50 à 60 personen (zonder bedden) en een aparte ruimte voor de leiding tot 20 personen. Buiten is er plaats voor tenten. In totaal maximaal 100 personen.',
  },
  {
    id: 'uren',
    q: 'Hoe laat kunnen we aankomen en vertrekken?',
    a: 'Aankomst tussen 15 en 21 uur, vertrek tussen 10 en 12 uur.',
  },
  {
    id: 'meebrengen',
    q: 'Wat brengen we zelf mee?',
    a: 'Er zijn geen bedden, dekens of kussens: breng je eigen slaapgerief mee. De keuken heeft potten, pannen, borden en bestek.',
  },
  {
    id: 'kampvuur',
    q: 'Mag er een kampvuur?',
    a: 'Enkel na aanvraag. Vink het aan in het aanvraagformulier.',
  },
  {
    id: 'verloop',
    q: 'Hoe verloopt een reservatie?',
    a: 'Je kiest in de kalender je aankomst en vertrek en vraagt die nachten aan. Na goedkeuring krijg je per mail het contract met de prijs, de waarborg en de betaaltermijnen. Pas als het getekende contract terug is, is je verblijf bevestigd. Na het verblijf verrekenen we het verbruik (elektriciteit, gas, water) en eventuele schade met de waarborg.',
  },
]

type AvailItem = DateRange & { status: 'vrij' | 'in_optie' }

const STATUS_LABEL: Record<AvailItem['status'], string> = { vrij: 'Vrij', in_optie: 'In optie' }

function groupByMonth(items: AvailItem[]) {
  const groups: { key: string; label: string; items: AvailItem[] }[] = []
  for (const p of items) {
    const key = p.arrival.slice(0, 7)
    let g = groups[groups.length - 1]
    if (!g || g.key !== key) {
      g = { key, label: formatMonth(p.arrival), items: [] }
      groups.push(g)
    }
    g.items.push(p)
  }
  return groups
}

export default async function VerhuurPage() {
  const [settings, siteContent, verhuur] = await Promise.all([
    getSettings(),
    getSiteContent(),
    getPublicVerhuur(),
  ])

  // Beschikbaarheid uit het portaal (Verhuur). null = tabellen bestaan nog niet:
  // dan blijft de oude werkwijze via Kampas zichtbaar.
  const today = todayInBrussels()
  // Vrije nachten als aaneengesloten blokken, plus de verblijven in optie.
  const periods: AvailItem[] = [
    ...stretchesOf((verhuur?.free_nights ?? []).filter(n => n >= today)).map(r => ({ ...r, status: 'vrij' as const })),
    ...(verhuur?.options ?? []).filter(o => o.arrival >= today).map(o => ({ ...o, status: 'in_optie' as const })),
  ].sort((a, b) => a.arrival.localeCompare(b.arrival))
  const minNights = verhuur?.settings.min_nights ?? 1
  const hasAvailability = Boolean(verhuur)
  const rates = verhuur?.settings
  const hasPrices = Boolean(rates && rates.price_pp_night > 0)

  // Feiten uit Portaal → Instellingen (geen vaste waarden in de code)
  const address = settings?.contact_address ?? ''
  const kampasUrl = settings?.kampas_url ?? ''
  const verhuurEmail = settings?.verhuur_email ?? ''

  const galleryBlock = siteContent['verhuur.gallery.photos'] || {}
  let galleryPhotos = PHOTOS
  if (galleryBlock.content) {
    try {
      const parsed = JSON.parse(galleryBlock.content)
      if (Array.isArray(parsed) && parsed.length > 0) {
        galleryPhotos = parsed
      }
    } catch {}
  }

  return (
    <>
      <section className="verhuur-hero" style={{ position: 'relative', overflow: 'hidden' }}>
        <EditableImage
          blockKey="verhuur.hero.image"
          page="verhuur"
          section="hero"
          defaultSrc="/images/verhuur/lokaal-04.jpg"
          alt="Scouts Kriko-M Lokaal"
          fill
          priority
          uploadType="verhuur"
          className="verhuur-hero-img"
          imageStyle={{ objectFit: 'cover', objectPosition: 'center 42%', zIndex: 1 }}
        />
        <div className="container verhuur-hero-inner" style={{ position: 'relative', zIndex: 2 }}>
          <EditableText
            blockKey="verhuur.hero.title"
            page="verhuur"
            section="hero"
            field="title"
            defaultValue="Ons lokaal"
            as="h1"
            className="verhuur-hero-title"
          />
          {hasAvailability ? (
            <a href="#beschikbaarheid" className="btn btn-secondary verhuur-hero-btn">
              <i className="fas fa-calendar-check" style={{ marginRight: 8 }}></i>
              <EditableText
                blockKey="verhuur.hero.btn-beschikbaarheid"
                page="verhuur"
                section="hero"
                defaultValue="Bekijk beschikbaarheid"
              />
            </a>
          ) : kampasUrl && (
            <a href={kampasUrl} target="_blank" rel="noopener" className="btn btn-secondary verhuur-hero-btn">
              <i className="fas fa-calendar-check" style={{ marginRight: 8 }}></i>
              <EditableText
                blockKey="verhuur.hero.btn"
                page="verhuur"
                section="hero"
                defaultValue="Reserveer via KAMPAS"
              />
            </a>
          )}
        </div>
      </section>

      <section className="section container vh-page section--no-top">

        <div className="vh-intro">
          <EditableText
            blockKey="verhuur.intro.eyebrow"
            page="verhuur"
            section="intro"
            defaultValue="Verhuur lokaal &amp; terrein"
            as="span"
            className="vh-eyebrow"
          />
          <EditableText
            blockKey="verhuur.intro.title"
            page="verhuur"
            section="intro"
            field="title"
            defaultValue="Huur ons lokaal voor jouw groep"
            as="h2"
            className="vh-intro-title"
          />
          <p className="vh-lead" style={{ whiteSpace: 'pre-line' }}>
            <EditableText
              blockKey="verhuur.intro.content"
              page="verhuur"
              section="intro"
              field="content"
              defaultValue="Ons verwarmde lokaal met ruime keuken en groot omheind terrein in Sint-Niklaas staat te huur voor jeugdbewegingen: ideaal voor een weekend of kamp."
              as="span"
              multiline
            />
            {!hasAvailability && kampasUrl && (
              <>
                {' '}Bekijk de beschikbaarheid via{' '}
                <a
                  href={kampasUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ color: 'var(--color-primary)', textDecoration: 'underline', fontWeight: 700 }}
                >
                  <strong>KAMPAS</strong>
                </a>
                .
              </>
            )}
          </p>

          <div className="vh-contact-notice">
            <div className="vh-contact-notice-icon">
              <i className="fas fa-envelope-open-text" aria-hidden="true"></i>
            </div>
            <div className="vh-contact-notice-body">
              <div className="vh-contact-notice-title">
                <EditableText
                  blockKey="verhuur.contact.title"
                  page="verhuur"
                  section="contact"
                  field="title"
                  defaultValue="Heb je vragen over de verhuur?"
                  as="strong"
                />
              </div>
              <p className="vh-contact-notice-text">
                <EditableText
                  blockKey="verhuur.contact.text"
                  page="verhuur"
                  section="contact"
                  field="content"
                  defaultValue="Aarzel niet om contact met ons op te nemen. Stuur gerust een mailtje naar "
                  as="span"
                />
                {verhuurEmail && (
                  <>
                    <CopyButton text={verhuurEmail}>{verhuurEmail}</CopyButton>.
                  </>
                )}
              </p>
            </div>
          </div>
        </div>

        {hasAvailability && (
          <div className="vh-block" id="beschikbaarheid">
            <EditableText
              blockKey="verhuur.avail.title"
              page="verhuur"
              section="avail"
              field="title"
              defaultValue="Beschikbaarheid"
              as="h3"
              className="vh-block-title"
            />
            {rates?.public_note && (
              <p className="vh-avail-note">
                <i className="fas fa-circle-info" aria-hidden="true"></i> {rates.public_note}
              </p>
            )}
            {periods.length === 0 ? (
              <p className="vh-avail-empty">
                <EditableText
                  blockKey="verhuur.avail.empty"
                  page="verhuur"
                  section="avail"
                  field="content"
                  defaultValue="Er staan momenteel geen data te huur. Kom later nog eens kijken."
                  as="span"
                />
              </p>
            ) : (
              <>
              <BeschikbaarheidKalender
                freeNights={verhuur?.free_nights ?? []}
                options={verhuur?.options ?? []}
                minNights={minNights}
                today={today}
              />
              <details className="vh-avail-details">
                <summary>Alle vrije data als lijst</summary>
              <div className="vh-avail">
                {groupByMonth(periods).map(g => (
                  <section key={g.key} className="vh-avail-month">
                    <h4 className="vh-avail-month-title">{g.label}</h4>
                    <ul className="vh-avail-list">
                      {g.items.map(p => {
                        const nights = nightsBetween(p.arrival, p.departure)
                        const cssStatus = p.status === 'vrij' ? 'te_huur' : 'in_optie'
                        return (
                          <li key={`${p.status}-${p.arrival}`} className={`vh-period vh-period--${cssStatus}`}>
                            <span className="vh-period-dates">{formatPeriod(p.arrival, p.departure)}</span>
                            <span className="vh-period-meta">
                              {p.status === 'vrij'
                                ? nights > minNights ? `${nightsLabel(nights)} vrij, kies je eigen data (min. ${nightsLabel(minNights)})` : nightsLabel(nights)
                                : nightsLabel(nights)}
                            </span>
                            <span className={`vh-status vh-status--${cssStatus}`}>{STATUS_LABEL[p.status]}</span>
                            {p.status === 'vrij' && nights >= minNights && (
                              <Link href={`/verhuur/aanvragen?aankomst=${p.arrival}&vertrek=${p.departure}`} className="vh-period-btn">
                                Aanvragen <i className="fa-solid fa-arrow-right" aria-hidden="true" />
                              </Link>
                            )}
                            {p.status === 'in_optie' && <VolgenKnop arrival={p.arrival} departure={p.departure} />}
                          </li>
                        )
                      })}
                    </ul>
                  </section>
                ))}
              </div>
              </details>
              </>
            )}

            <div className="vh-contact-notice vh-avail-request">
              <div className="vh-contact-notice-icon">
                <i className="fas fa-paper-plane" aria-hidden="true"></i>
              </div>
              <div className="vh-contact-notice-body">
                <div className="vh-contact-notice-title">
                  <EditableText
                    blockKey="verhuur.avail.request.title"
                    page="verhuur"
                    section="avail"
                    field="title"
                    defaultValue="Een verblijf aanvragen"
                    as="strong"
                  />
                </div>
                <p className="vh-contact-notice-text">
                  <EditableText
                    blockKey="verhuur.avail.request.text"
                    page="verhuur"
                    section="avail"
                    field="content"
                    defaultValue="Klik in de kalender je aankomstdag en je vertrekdag aan en vul het formulier in. Die nachten staan dan meteen in optie voor jouw groep. Na goedkeuring krijg je het contract per mail. Vragen? Mail naar "
                    as="span"
                  />
                  {verhuurEmail && (
                    <>
                      <CopyButton text={verhuurEmail}>{verhuurEmail}</CopyButton>.
                    </>
                  )}
                </p>
              </div>
            </div>
          </div>
        )}

        {hasPrices && rates && (
          <div className="vh-block" id="prijzen">
            <EditableText
              blockKey="verhuur.prices.title"
              page="verhuur"
              section="prices"
              field="title"
              defaultValue="Prijzen"
              as="h3"
              className="vh-block-title"
            />
            <div className="vh-prices">
              <ul className="vh-price-list">
                <li>
                  <span>Per persoon per nacht</span>
                  <strong>{formatEuro(rates.price_pp_night)}</strong>
                </li>
                {rates.min_persons > 0 && (
                  <li>
                    <span>Minimum aangerekend</span>
                    <strong>{rates.min_persons} personen per nacht</strong>
                  </li>
                )}
                {rates.forfaits.map(f => (
                  <li key={f.id}>
                    <span>{f.label}</span>
                    <strong>{formatEuro(f.amount)} {FORFAIT_PER_LABEL[f.per]}</strong>
                  </li>
                ))}
                {rates.deposit > 0 && (
                  <li>
                    <span>Waarborg</span>
                    <strong>{formatEuro(rates.deposit)}</strong>
                  </li>
                )}
                {rates.egw_rates.length > 0 && (
                  <li className="vh-price-egw">
                    <span>
                      Verbruik (na het verblijf, volgens de meterstanden, afgetrokken van de waarborg)
                    </span>
                    <strong>
                      {rates.egw_rates.map(r => `${r.label}: ${formatEuro(r.price)}${r.unit ? ` per ${r.unit}` : ''}`).join(' · ')}
                    </strong>
                  </li>
                )}
              </ul>
              <PrijsRekenhulp
                price_pp_night={rates.price_pp_night}
                min_persons={rates.min_persons}
                max_persons={rates.max_persons}
                forfaits={rates.forfaits}
                deposit={rates.deposit}
              />
            </div>
            {rates.reglement_url && (
              <a href={rates.reglement_url} target="_blank" rel="noopener noreferrer" className="btn btn-outline vh-reglement-btn">
                <i className="fas fa-file-pdf" style={{ marginRight: 8 }} aria-hidden="true"></i>
                Huishoudelijk reglement (PDF)
              </a>
            )}
          </div>
        )}

        <div className="vh-block">
          <EditableText
            blockKey="verhuur.gallery.title"
            page="verhuur"
            section="gallery"
            field="title"
            defaultValue="In beeld"
            as="h3"
            className="vh-block-title"
          />
          <PhotoGallery photos={galleryPhotos} />
        </div>

        <div className="vh-block">
          <EditableText
            blockKey="verhuur.specs.title"
            page="verhuur"
            section="specs"
            field="title"
            defaultValue="In één oogopslag"
            as="h3"
            className="vh-block-title"
          />
          <div className="vh-specs">
            {[
              {
                id: 'capaciteit',
                icon: 'fa-people-roof',
                defaultTitle: 'Capaciteit',
                defaultText: 'Tot 100 personen overdag in onze verwarmde polyvalente zaal van 165 m² — ideaal voor weekends of kampen.',
              },
              {
                id: 'slaapplaatsen',
                icon: 'fa-bed',
                defaultTitle: 'Slaapplaatsen',
                defaultText: 'Slaapruimte binnen voor 50 à 60 leden (zonder bedden) + aparte leidingsruimte tot 20 personen. Buiten plaats voor tenten.',
              },
              {
                id: 'keuken',
                icon: 'fa-utensils',
                defaultTitle: 'Keuken',
                defaultText: 'Volledig ingerichte keuken met 5 industriële gasbranders, oven, microgolf, koelkast én diepvries.',
              },
              {
                id: 'sanitair',
                icon: 'fa-shower',
                defaultTitle: 'Sanitair',
                defaultText: 'Recent vernieuwd sanitair blok uitgerust met 3 toiletten en 3 douches.',
              },
              {
                id: 'speelterrein',
                icon: 'fa-tree',
                defaultTitle: 'Speelterrein',
                defaultText: `3.500 m² omheind terrein op ${address} met verhard deel, groot grasveld en schaduwrijke bomen.`,
              },
              {
                id: 'afspraken',
                icon: 'fa-shield-halved',
                defaultTitle: 'Afspraken & Regels',
                defaultText: 'Bestemd voor jeugdverenigingen (Scouts, Chiro, etc.). Geen fuiven en geen studentenverenigingen toegelaten.',
              },
            ].map(({ id, icon, defaultTitle, defaultText }) => (
              <article key={id} className="vh-feature">
                <div className="vh-feature-icon"><i className={`fas ${icon}`}></i></div>
                <EditableText
                  blockKey={`verhuur.specs.${id}.title`}
                  page="verhuur"
                  section="specs"
                  field="title"
                  defaultValue={defaultTitle}
                  as="h3"
                />
                <EditableText
                  blockKey={`verhuur.specs.${id}.text`}
                  page="verhuur"
                  section="specs"
                  field="content"
                  defaultValue={defaultText}
                  as="p"
                  multiline
                />
              </article>
            ))}
          </div>
        </div>

        <div className="vh-block" id="faq">
          <EditableText
            blockKey="verhuur.faq.title"
            page="verhuur"
            section="faq"
            field="title"
            defaultValue="Veelgestelde vragen"
            as="h3"
            className="vh-block-title"
          />
          <div className="vh-faq">
            {FAQ.map(item => (
              <details key={item.id} className="vh-faq-item">
                <summary>
                  <EditableText
                    blockKey={`verhuur.faq.${item.id}.q`}
                    page="verhuur"
                    section="faq"
                    field="title"
                    defaultValue={item.q}
                    as="span"
                  />
                </summary>
                <EditableText
                  blockKey={`verhuur.faq.${item.id}.a`}
                  page="verhuur"
                  section="faq"
                  field="content"
                  defaultValue={item.a}
                  as="p"
                  multiline
                />
              </details>
            ))}
          </div>
        </div>

      </section>
    </>
  )
}
