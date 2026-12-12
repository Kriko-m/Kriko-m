import type { Metadata } from 'next'
import EditableText from '@/components/editing/EditableText'

export const metadata: Metadata = { title: 'Privacyverklaring' }

export default function PrivacyPage() {
  const sections = [
    {
      id: 'wie',
      title: '1. Wie zijn wij?',
      text: 'Scouts Kriko-M vzw is gevestigd te Industriepark-Noord 33, 9100 Sint-Niklaas met ondernemingsnummer (KBO) BE0409.040.288. Wij verwerken persoonsgegevens in overeenstemming met de Algemene Verordening Gegevensbescherming (AVG / GDPR).'
    },
    {
      id: 'gegevens',
      title: '2. Welke gegevens verzamelen wij?',
      text: 'Wij bewaren enkel minimale gegevens die noodzakelijk zijn voor het afhandelen van bestellingen in onze webshop en contactaanvragen: naam en e-mailadres (plus optionele opmerking/telefoonnummer bij bestelling of contact). Medische fiches, lidregistraties en persoonlijke informatie van leden worden NOOIT op onze website of servers opgeslagen; deze worden uitsluitend en rechtstreeks beheerd via de officiële Groepsadministratie van Scouts & Gidsen Vlaanderen.'
    },
    {
      id: 'doel',
      title: '3. Waarvoor gebruiken wij je gegevens?',
      text: 'Je gegevens worden uitsluitend gebruikt voor het verwerken van je webshopbestelling (zoals het versturen van de bestelbevestiging met betaalinstructies) en het beantwoorden van je berichten. Wij verwerken geen kamp- of weekendinschrijvingen op deze website en verkopen, verhuren of delen je persoonsgegevens nooit met derden.'
    },
    {
      id: 'termijn',
      title: '4. Bewaartermijn',
      text: 'Persoonsgegevens worden niet langer bewaard dan noodzakelijk voor het afhandelen van je bestelling of om te voldoen aan wettelijke en boekhoudkundige verplichtingen van de vzw.'
    },
    {
      id: 'cookies',
      title: '5. Cookies & Opslag',
      text: 'Onze website maakt uitsluitend gebruik van functionele cookies en lokale opslag (noodzakelijk voor de werking van het winkelmandje en sessiebeheer). Wij gebruiken geen tracking-, marketing- of analytische cookies van derden.'
    },
    {
      id: 'verhuur',
      title: '6. Verhuur van ons lokaal',
      text: 'Vraag je ons lokaal aan via het formulier op de verhuurpagina, dan bewaren we de naam, het soort en de gemeente van je groep, het aantal leden en leiding, en de naam, het e-mailadres en het gsm-nummer van één contactpersoon. We gebruiken die gegevens enkel om je aanvraag op te volgen, het huurcontract op te maken en het verblijf en de waarborg af te rekenen. Alleen de verhuurverantwoordelijke en de groepsleiding zien ze. Vraag je om verwittigd te worden als een periode vrijkomt, dan bewaren we enkel je e-mailadres, sturen we je hoogstens één mail en wissen we het adres daarna meteen. Aanvragen die niet doorgaan, verwijderen we 3 maanden na de periode. Van afgehandelde verhuringen wissen we de contactgegevens 2 jaar na het verblijf; enkel de groepsnaam en de bedragen blijven bewaard voor de boekhouding van de vzw.'
    },
    {
      id: 'extern',
      title: '7. Externe platformen',
      text: 'Ons lokaal staat ook op het platform Kampas (Kampas.be), maar aanvragen lopen via onze eigen website. De officiële ledenadministratie verloopt via Groepsadministratie van Scouts & Gidsen Vlaanderen. Bij het gebruik van deze platformen gelden hun respectievelijke privacyvoorwaarden.'
    },
    {
      id: 'rechten',
      title: '8. Jouw rechten',
      text: 'Je hebt recht op inzage, correctie, beperking of verwijdering van je persoonsgegevens. Neem hiervoor contact met ons op via ons contactformulier of per mail naar de groepsleiding.'
    }
  ]

  return (
    <>
      <section className="tak-hero primair">
        <div className="container">
          <EditableText
            blockKey="privacy.hero.title"
            page="privacy"
            section="hero"
            field="title"
            defaultValue="Privacyverklaring"
            as="h1"
            className="tak-hero-title"
          />
        </div>
      </section>
      <section className="section container">
        <div
          style={{
            maxWidth: 800,
            margin: '0 auto',
            background: 'var(--color-bg-white)',
            borderRadius: 'var(--border-radius-lg)',
            boxShadow: 'var(--shadow-md)',
            padding: '40px 48px',
            border: '1px solid var(--color-border)'
          }}
        >
          <EditableText
            blockKey="privacy.main.title"
            page="privacy"
            section="main"
            field="title"
            defaultValue="Privacyverklaring Scouts Kriko-M vzw"
            as="h2"
            style={{ marginBottom: 8 }}
          />
          <EditableText
            blockKey="privacy.main.sub"
            page="privacy"
            section="main"
            defaultValue="Laatste update: december 2026 · KBO: BE0409.040.288"
            as="p"
            style={{ color: 'var(--color-text-muted)', marginBottom: 24, fontSize: '0.95rem' }}
          />

          {sections.map(({ id, title, text }) => (
            <div key={id} style={{ marginBottom: 24 }}>
              <EditableText
                blockKey={`privacy.section.${id}.title`}
                page="privacy"
                section="sections"
                field="title"
                defaultValue={title}
                as="h3"
                style={{ fontSize: '1.15rem', marginBottom: 8, color: 'var(--color-primary)' }}
              />
              <EditableText
                blockKey={`privacy.section.${id}.text`}
                page="privacy"
                section="sections"
                field="content"
                defaultValue={text}
                as="p"
                multiline
                style={{ color: 'var(--color-text-dark)', lineHeight: 1.7 }}
              />
            </div>
          ))}
        </div>
      </section>
    </>
  )
}
