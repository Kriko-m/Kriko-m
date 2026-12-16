import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import EventRegistrationForm from '@/components/evenementen/EventRegistrationForm'
import { getPublicEventForm } from '@/lib/evenementen-db'
import { formAvailability, SLUG_RE } from '@/lib/evenementen'

// Open/gesloten hangt af van de deadline (een kalenderdag): elk uur opnieuw opbouwen.
// Openen of sluiten in het portaal ververst de pagina meteen (tag 'event-forms').
export const revalidate = 3600

type Params = { params: Promise<{ slug: string }> }

async function load(slug: string) {
  if (!SLUG_RE.test(slug)) return null
  return getPublicEventForm(slug)
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params
  const data = await load(slug)
  if (!data) return { title: 'Inschrijven' }
  const title = data.event?.title || data.form.title
  const open = formAvailability(data.form, data.event?.datum_tot || data.event?.date) === 'open'
  return {
    title: `Inschrijven: ${title}`,
    description: `Schrijf je in voor ${title} van Scouts Kriko-M.`,
    openGraph: data.event?.banner_image ? { images: [data.event.banner_image] } : undefined,
    // Nog niet open of al voorbij: niet in zoekmachines.
    robots: open ? undefined : { index: false },
  }
}

export default async function EvenementInschrijvenPage({ params }: Params) {
  const { slug } = await params
  const data = await load(slug)
  if (!data) notFound()

  const { form, event } = data
  const availability = formAvailability(form, event?.datum_tot || event?.date)
  // Niet open: enkel de kop tonen; uitleg, blokken en betaalgegevens gaan niet naar de browser
  // (bij een concept kunnen die nog niet af zijn).
  const shown = availability === 'open'
    ? form
    : { ...form, intro: '', blocks: [], confirmation_text: '', bank_iban: '' }
  return (
    <section className="ev-gf-page">
      <EventRegistrationForm
        form={shown}
        event={event}
        isOpen={availability === 'open'}
        closedReason={availability === 'nog_niet_open' ? 'nog_niet_open' : 'te_laat'}
      />
    </section>
  )
}
