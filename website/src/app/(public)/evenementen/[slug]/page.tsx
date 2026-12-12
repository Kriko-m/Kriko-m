import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import EventRegistrationForm from '@/components/evenementen/EventRegistrationForm'
import { getPublicEventForm } from '@/lib/evenementen-db'
import { isFormOpen, SLUG_RE } from '@/lib/evenementen'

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
  return {
    title: `Inschrijven: ${title}`,
    description: `Schrijf je in voor ${title} van Scouts Kriko-M.`,
    openGraph: data.event?.banner_image ? { images: [data.event.banner_image] } : undefined,
  }
}

export default async function EvenementInschrijvenPage({ params }: Params) {
  const { slug } = await params
  const data = await load(slug)
  if (!data) notFound()

  const { form, event } = data
  return (
    <section className="ev-gf-page">
      <EventRegistrationForm form={form} event={event} isOpen={isFormOpen(form)} />
    </section>
  )
}
