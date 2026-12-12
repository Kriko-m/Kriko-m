import type { Metadata } from 'next'
import Image from 'next/image'
import { notFound } from 'next/navigation'
import EventRegistrationForm from '@/components/evenementen/EventRegistrationForm'
import { getPublicEventForm } from '@/lib/evenementen-db'
import { formatDayLong, isFormOpen, SLUG_RE } from '@/lib/evenementen'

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
  const when = [formatDayLong(event?.date), event?.time].filter(Boolean).join(' · ')
  const open = isFormOpen(form)

  return (
    <>
      <section className="tak-hero primair ev-hero">
        {event?.banner_image && (
          <>
            <Image src={event.banner_image} alt="" fill priority sizes="100vw" style={{ objectFit: 'cover' }} className="tak-hero-img" />
            <div className="ev-hero-overlay" aria-hidden="true" />
          </>
        )}
        <div className="container">
          <span className="hero-eyebrow">Inschrijven</span>
          <h1 className="tak-hero-title">{event?.title || form.title}</h1>
          {(when || event?.location) && (
            <p className="ev-hero-meta">
              {when && <span><i className="fa-regular fa-calendar" aria-hidden="true" /> {when}</span>}
              {event?.location && (
                <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(event.location)}`} target="_blank" rel="noopener noreferrer">
                  <i className="fa-solid fa-location-dot" aria-hidden="true" /> {event.location}
                </a>
              )}
            </p>
          )}
        </div>
      </section>

      <section className="section section--no-top">
        <div className="container">
          {!form.intro.trim() && event?.description && <div className="ev-form"><div className="ev-card ev-intro">{event.description}</div></div>}
          <EventRegistrationForm form={form} isOpen={open} />
        </div>
      </section>
    </>
  )
}
