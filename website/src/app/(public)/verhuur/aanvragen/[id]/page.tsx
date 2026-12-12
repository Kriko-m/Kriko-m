import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import AanvraagForm from '@/components/verhuur/AanvraagForm'
import VolgenKnop from '@/components/verhuur/VolgenKnop'
import { getPublicVerhuur } from '@/lib/verhuur-db'
import { todayInBrussels } from '@/lib/evenementen'
import { formatPeriod } from '@/lib/verhuur'

export const metadata: Metadata = {
  title: 'Lokaal aanvragen',
  robots: { index: false },
}

type Params = { params: Promise<{ id: string }> }

export default async function VerhuurAanvragenPage({ params }: Params) {
  const { id } = await params
  const data = await getPublicVerhuur()
  const period = data?.periods.find(p => p.id === id)
  if (!data || !period || period.departure <= todayInBrussels()) notFound()

  return (
    <>
      <section className="tak-hero primair ev-hero">
        <div className="container">
          <span className="hero-eyebrow">Lokaal huren</span>
          <h1 className="tak-hero-title">Periode aanvragen</h1>
          <p className="ev-hero-meta">
            <span><i className="fa-regular fa-calendar" aria-hidden="true" /> {formatPeriod(period.arrival, period.departure)}</span>
          </p>
        </div>
      </section>

      <section className="section section--no-top">
        <div className="container">
          {period.status === 'te_huur' ? (
            <AanvraagForm period={period} settings={data.settings} />
          ) : (
            <div className="ev-form">
              <div className="ev-card ev-closed">
                <i className="fa-solid fa-lock" aria-hidden="true" />
                <div>
                  <strong>Deze periode is niet meer vrij.</strong>
                  <p>
                    {period.status === 'in_optie'
                      ? 'Er loopt al een aanvraag van een andere groep. Laat je mailadres achter, dan verwittigen we je als ze toch vrijkomt.'
                      : 'Deze periode is verhuurd.'}
                  </p>
                  {period.status === 'in_optie' && <div className="vh-req-watch"><VolgenKnop periodId={period.id} /></div>}
                  <p><Link href="/verhuur#beschikbaarheid">Bekijk de andere periodes</Link></p>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>
    </>
  )
}
