import type { Metadata } from 'next'
import { getSettings, getSiteContent } from '@/lib/db'
import EditableText from '@/components/editing/EditableText'
import EditableImage from '@/components/editing/EditableImage'
import CopyButton from '@/components/CopyButton'
import PrijsRekenhulp from '@/components/verhuur/PrijsRekenhulp'
import VerhuurBoeking from '@/components/verhuur/VerhuurBoeking'
import VerhuurCarousel from '@/components/verhuur/VerhuurCarousel'
import VerhuurTabs from '@/components/verhuur/VerhuurTabs'
import './verhuur.css'
import { getPublicVerhuur } from '@/lib/verhuur-db'
import { todayInBrussels } from '@/lib/evenementen'
import { FORFAIT_PER_LABEL, formatEuro } from '@/lib/verhuur'

export const metadata: Metadata = { title: 'Verhuur lokaal' }

const PHOTOS = Array.from({ length: 8 }, (_, i) => `/images/verhuur/lokaal-0${i + 1}.jpg`)

// Opbouw zoals op Kampas: banner, daaronder links de foto's en rechts de kalender,
// daaronder de info in tabbladen. Alle teksten zijn aanpasbaar via Live bewerken
// (de standaardtekst staat hier).

const FACTS = [
  { id: 'personen', icon: 'fa-people-group', text: 'Tot 100 personen' },
  { id: 'binnen', icon: 'fa-house', text: '80 slaapplaatsen binnen' },
  { id: 'tenten', icon: 'fa-campground', text: '20 in tenten' },
  { id: 'terrein', icon: 'fa-tree', text: '3.500 m² terrein' },
]

const SPECS = [
  { id: 'capaciteit', icon: 'fa-people-roof', title: 'Capaciteit', text: 'Tot 100 personen in totaal. Overdag is er onze verwarmde polyvalente zaal van 165 m².' },
  { id: 'slaapplaatsen', icon: 'fa-bed', title: 'Slaapplaatsen', text: '80 slaapplaatsen binnen, zonder bedden, met een aparte ruimte voor de leiding. Buiten is er plaats voor 20 personen in tenten.' },
  { id: 'keuken', icon: 'fa-utensils', title: 'Keuken', text: 'Volledig ingerichte keuken met 5 industriële gasbranders, oven, microgolf, koelkast en diepvries. Potten, pannen, borden en bestek zijn er.' },
  { id: 'sanitair', icon: 'fa-shower', title: 'Sanitair', text: 'Recent vernieuwd sanitair blok met 3 toiletten en 3 douches.' },
  { id: 'speelterrein', icon: 'fa-tree', title: 'Speelterrein', text: '3.500 m² omheind terrein met een verhard deel, een groot grasveld en schaduw onder de bomen.' },
  { id: 'afspraken', icon: 'fa-shield-halved', title: 'Voor wie', text: 'Enkel voor jeugdbewegingen (scouts, chiro, KSA, KLJ, ...). Geen fuiven en geen studentenverenigingen.' },
]

// Eerste versie, na te kijken door de groepsleiding (Live bewerken).
const BUURT = [
  { id: 'bereikbaarheid', icon: 'fa-train', title: 'Bereikbaarheid', text: 'Station Sint-Niklaas heeft rechtstreekse treinen uit Antwerpen en Gent. Van daar kom je met de bus of de fiets tot aan het lokaal.' },
  { id: 'winkels', icon: 'fa-basket-shopping', title: 'Winkels', text: 'Supermarkten, bakkers en andere winkels vind je in Sint-Niklaas, op korte afstand met de fiets of de auto.' },
  { id: 'natuur', icon: 'fa-person-hiking', title: 'Spelen en wandelen', text: 'Op het eigen terrein is plaats genoeg. Voor een tocht of een groot spel kan je ook naar recreatiedomein De Ster in Sint-Niklaas.' },
  { id: 'gezondheid', icon: 'fa-kit-medical', title: 'Gezondheid', text: 'Noodgevallen: 112. Huisarts van wacht: 1733. Apotheek van wacht: 0903 99 000 of apotheek.be. Ziekenhuis: AZ Nikolaas in Sint-Niklaas.' },
]

const FAQ = [
  {
    id: 'wie',
    q: 'Wie mag ons lokaal huren?',
    a: 'Enkel jeugdbewegingen (scouts, chiro, KSA, KLJ, ...). We verhuren niet aan studentenverenigingen en fuiven zijn niet toegelaten.',
  },
  {
    id: 'slapen',
    q: 'Hoeveel personen kunnen er slapen?',
    a: 'Binnen zijn er 80 slaapplaatsen zonder bedden, met een aparte ruimte voor de leiding. Buiten is er plaats voor 20 personen in tenten. In totaal maximaal 100 personen.',
  },
  {
    id: 'uren',
    q: 'Hoe laat kunnen we aankomen en vertrekken?',
    a: 'Aankomst tussen 15 en 21 uur, vertrek tussen 10 en 12 uur. Je geeft je uren op in de aanvraag.',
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
    a: 'Je kiest in de kalender je aankomst en vertrek en vraagt die nachten aan. Ze staan dan meteen in optie voor jullie. Na goedkeuring krijg je het huurcontract per mail. Pas als het getekende contract terug is, is je verblijf bevestigd.',
  },
  {
    id: 'betalen',
    q: 'Wanneer betalen we?',
    a: 'Eerst de waarborg, daarna de huur. De bedragen en termijnen staan in het huurcontract. Na het verblijf trekken we het verbruik (elektriciteit, gas, water) en eventuele schade af van de waarborg en storten we de rest terug.',
  },
]

export default async function VerhuurPage() {
  const [settings, siteContent, verhuur] = await Promise.all([
    getSettings(),
    getSiteContent(),
    getPublicVerhuur(),
  ])

  const today = todayInBrussels()
  const rates = verhuur?.settings
  const hasPrices = Boolean(rates && rates.price_pp_night > 0)

  // Feiten uit Portaal → Instellingen (geen vaste waarden in de code)
  const address = settings?.contact_address ?? ''
  const kampasUrl = settings?.kampas_url ?? ''
  const verhuurEmail = settings?.verhuur_email ?? ''
  const mapsUrl = address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}` : ''

  const galleryBlock = siteContent['verhuur.gallery.photos'] || {}
  let galleryPhotos = PHOTOS
  if (galleryBlock.content) {
    try {
      const parsed = JSON.parse(galleryBlock.content)
      if (Array.isArray(parsed) && parsed.length > 0) galleryPhotos = parsed
    } catch {}
  }

  const contactLine = verhuurEmail && (
    <p className="vh-book-contact">
      <i className="fa-regular fa-envelope" aria-hidden="true" />{' '}
      <EditableText blockKey="verhuur.book.contact" page="verhuur" section="avail" defaultValue="Vragen? Mail naar " as="span" />
      <CopyButton text={verhuurEmail}>{verhuurEmail}</CopyButton>
    </p>
  )

  const tabs = [
    { id: 'accommodatie', label: 'Accommodatie', icon: 'fa-solid fa-house' },
    { id: 'prijzen', label: 'Prijzen', icon: 'fa-solid fa-euro-sign' },
    { id: 'ligging', label: 'Ligging & buurt', icon: 'fa-solid fa-location-dot' },
    { id: 'reglement', label: 'Huishoudelijk reglement', icon: 'fa-solid fa-file-lines' },
    { id: 'faq', label: 'Veelgestelde vragen', icon: 'fa-solid fa-circle-question' },
  ]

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
        </div>
      </section>

      <section className="section container vh-page section--no-top">
        <div className="vh-top">
          <div className="vh-top-main">
            <VerhuurCarousel photos={galleryPhotos} />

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
              </p>
              <ul className="vh-facts">
                {FACTS.map(f => (
                  <li key={f.id}>
                    <i className={`fa-solid ${f.icon}`} aria-hidden="true" />
                    <EditableText blockKey={`verhuur.facts.${f.id}`} page="verhuur" section="intro" defaultValue={f.text} as="span" />
                  </li>
                ))}
              </ul>
              {address && (
                <p className="vh-address">
                  <i className="fa-solid fa-location-dot" aria-hidden="true" />{' '}
                  <a href={mapsUrl} target="_blank" rel="noopener noreferrer">{address}</a>
                </p>
              )}
            </div>
          </div>

          <aside className="vh-top-side">
            {verhuur ? (
              <VerhuurBoeking
                settings={verhuur.settings}
                freeNights={verhuur.free_nights}
                options={verhuur.options}
                today={today}
                header={
                  <>
                    <EditableText
                      blockKey="verhuur.avail.title"
                      page="verhuur"
                      section="avail"
                      field="title"
                      defaultValue="Beschikbaarheid"
                      as="h2"
                      className="vh-book-title"
                    />
                    {rates?.public_note && (
                      <p className="vh-avail-note">
                        <i className="fas fa-circle-info" aria-hidden="true"></i> {rates.public_note}
                      </p>
                    )}
                  </>
                }
                footer={contactLine}
              />
            ) : (
              <div className="vh-book">
                <h2 className="vh-book-title">Beschikbaarheid</h2>
                <p>De beschikbaarheid is even niet te laden.</p>
                {kampasUrl && (
                  <a href={kampasUrl} target="_blank" rel="noopener" className="vhc-request-btn">
                    Bekijk op KAMPAS <i className="fa-solid fa-arrow-up-right-from-square" aria-hidden="true" />
                  </a>
                )}
                {contactLine}
              </div>
            )}
          </aside>
        </div>

        <VerhuurTabs tabs={tabs}>
          {/* Accommodatie */}
          <div className="vh-specs">
            {SPECS.map(({ id, icon, title, text }) => (
              <article key={id} className="vh-feature">
                <div className="vh-feature-icon"><i className={`fas ${icon}`}></i></div>
                <EditableText blockKey={`verhuur.specs.${id}.title`} page="verhuur" section="specs" field="title" defaultValue={title} as="h3" />
                <EditableText blockKey={`verhuur.specs.${id}.text`} page="verhuur" section="specs" field="content" defaultValue={text} as="p" multiline />
              </article>
            ))}
          </div>

          {/* Prijzen */}
          <div>
            {hasPrices && rates ? (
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
                  {rates.min_nights > 1 && (
                    <li>
                      <span>Minimum verblijf</span>
                      <strong>{rates.min_nights} nachten</strong>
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
                      <span>Verbruik (na het verblijf, volgens de meterstanden, afgetrokken van de waarborg)</span>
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
            ) : (
              <p className="vh-tab-text">
                <EditableText blockKey="verhuur.prices.empty" page="verhuur" section="prices" defaultValue="De prijzen krijg je bij je aanvraag." as="span" />
              </p>
            )}
            <p className="vh-tab-text">
              <EditableText
                blockKey="verhuur.prices.betalen"
                page="verhuur"
                section="prices"
                field="content"
                defaultValue="Eerst betaal je de waarborg, daarna de huur. Na het verblijf trekken we het verbruik en eventuele schade af van de waarborg en storten we de rest terug."
                as="span"
                multiline
              />
            </p>
          </div>

          {/* Ligging & buurt */}
          <div className="vh-ligging">
            {address && (
              <p className="vh-tab-text">
                <i className="fa-solid fa-location-dot" aria-hidden="true" />{' '}
                <a href={mapsUrl} target="_blank" rel="noopener noreferrer"><strong>{address}</strong></a>{' '}
                <span className="vh-muted">(open in Google Maps)</span>
              </p>
            )}
            <div className="vh-specs">
              {BUURT.map(({ id, icon, title, text }) => (
                <article key={id} className="vh-feature">
                  <div className="vh-feature-icon"><i className={`fas ${icon}`}></i></div>
                  <EditableText blockKey={`verhuur.buurt.${id}.title`} page="verhuur" section="buurt" field="title" defaultValue={title} as="h3" />
                  <EditableText blockKey={`verhuur.buurt.${id}.text`} page="verhuur" section="buurt" field="content" defaultValue={text} as="p" multiline />
                </article>
              ))}
            </div>
          </div>

          {/* Huishoudelijk reglement */}
          <div className="vh-reglement">
            <p className="vh-tab-text">
              <EditableText
                blockKey="verhuur.reglement.intro"
                page="verhuur"
                section="reglement"
                field="content"
                defaultValue="Wie ons lokaal huurt, houdt zich aan het huishoudelijk reglement. Je bevestigt dat in je aanvraag en het hoort bij het huurcontract."
                as="span"
                multiline
              />
            </p>
            {rates?.reglement_url ? (
              <>
                <a href={rates.reglement_url} target="_blank" rel="noopener noreferrer" className="btn btn-outline vh-reglement-btn">
                  <i className="fas fa-file-pdf" style={{ marginRight: 8 }} aria-hidden="true"></i>
                  Huishoudelijk reglement (PDF)
                </a>
                <iframe className="vh-reglement-frame" src={rates.reglement_url} title="Huishoudelijk reglement" loading="lazy" />
              </>
            ) : (
              <p className="vh-muted">Het reglement krijg je samen met het huurcontract.</p>
            )}
          </div>

          {/* Veelgestelde vragen */}
          <div>
            <div className="vh-faq">
              {FAQ.map(item => (
                <details key={item.id} className="vh-faq-item">
                  <summary>
                    <EditableText blockKey={`verhuur.faq.${item.id}.q`} page="verhuur" section="faq" field="title" defaultValue={item.q} as="span" />
                  </summary>
                  <EditableText blockKey={`verhuur.faq.${item.id}.a`} page="verhuur" section="faq" field="content" defaultValue={item.a} as="p" multiline />
                </details>
              ))}
            </div>
            {verhuurEmail && (
              <p className="vh-tab-text">
                <EditableText blockKey="verhuur.faq.contact" page="verhuur" section="faq" defaultValue="Staat je vraag er niet bij? Mail naar " as="span" />
                <CopyButton text={verhuurEmail}>{verhuurEmail}</CopyButton>
              </p>
            )}
          </div>
        </VerhuurTabs>
      </section>
    </>
  )
}
