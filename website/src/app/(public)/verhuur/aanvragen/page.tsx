import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import AanvraagForm from '@/components/verhuur/AanvraagForm'
import { getPublicVerhuur } from '@/lib/verhuur-db'
import { todayInBrussels } from '@/lib/evenementen'
import { isDateStr } from '@/lib/verhuur'

export const metadata: Metadata = {
  title: 'Lokaal aanvragen',
  robots: { index: false },
}

type Props = { searchParams: Promise<{ aankomst?: string; vertrek?: string }> }

// Aanvraagformulier. De data komen uit de link (?aankomst=…&vertrek=…) en zijn in
// het formulier nog aan te passen; het formulier toont meteen of die nachten vrij zijn.
export default async function VerhuurAanvragenPage({ searchParams }: Props) {
  const { aankomst, vertrek } = await searchParams
  const data = await getPublicVerhuur()
  if (!data) notFound()
  const today = todayInBrussels()

  return (
    <>
      <section className="tak-hero primair ev-hero">
        <div className="container">
          <span className="hero-eyebrow">Lokaal huren</span>
          <h1 className="tak-hero-title">Verblijf aanvragen</h1>
          <p className="ev-hero-meta">
            <span><i className="fa-regular fa-calendar" aria-hidden="true" /> <Link href="/verhuur#beschikbaarheid">Bekijk de beschikbaarheid</Link></span>
          </p>
        </div>
      </section>

      <section className="section section--no-top">
        <div className="container">
          <AanvraagForm
            settings={data.settings}
            freeNights={data.free_nights.filter(n => n >= today)}
            today={today}
            initialArrival={isDateStr(aankomst) ? aankomst : ''}
            initialDeparture={isDateStr(vertrek) ? vertrek : ''}
          />
        </div>
      </section>
    </>
  )
}
