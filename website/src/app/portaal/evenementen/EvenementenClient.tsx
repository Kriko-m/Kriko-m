'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import KalenderActiviteitModal from '../_components/KalenderActiviteitModal'
import { EmptyState, IconLabel, TopbarActions } from '../_components/ui'
import { toLocalDateStr } from '../_components/calendarDates'
import FormStatusBadge from './_components/FormStatusBadge'
import type { CalendarEvent } from '@/lib/types'
import { formatDayLong, type EventForm } from '@/lib/evenementen'

interface Props {
  initialEvents: CalendarEvent[]
  forms: EventForm[]
  counts: Record<string, number>
  setupError: string
}

/** Overzicht: één kaart per evenement; klikken opent de pagina van het evenement. */
export default function EvenementenClient({ initialEvents, forms, counts, setupError }: Props) {
  const router = useRouter()
  const [creating, setCreating] = useState(false)

  const today = toLocalDateStr(new Date())
  const formsByEvent = useMemo(() => {
    const map = new Map<string, EventForm[]>()
    for (const f of forms) map.set(f.calendar_id, [...(map.get(f.calendar_id) ?? []), f])
    return map
  }, [forms])

  const upcoming = initialEvents.filter(e => (e.datum_tot || e.date) >= today)
  const past = initialEvents.filter(e => (e.datum_tot || e.date) < today).reverse()

  function renderEvent(ev: CalendarEvent) {
    const evForms = formsByEvent.get(ev.id) ?? []
    const total = evForms.reduce((s, f) => s + (counts[f.id] ?? 0), 0)
    return (
      <Link key={ev.id} href={`/portaal/evenementen/${ev.id}`} className="p-card p-ev-card p-ev-card--link">
        <div className="p-ev-head">
          <div className="p-ev-thumb" aria-hidden="true">
            {ev.banner_image
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={ev.banner_image} alt="" />
              : <i className="fa-solid fa-champagne-glasses" />}
          </div>
          <div className="p-ev-info">
            <h3 className="p-ev-title">{ev.title}</h3>
            <p className="p-ev-meta">
              <span><i className="fa-regular fa-calendar" /> {formatDayLong(ev.date)}{ev.time ? `, ${ev.time}` : ''}</span>
              {ev.location && <span><i className="fa-solid fa-location-dot" /> {ev.location}</span>}
            </p>
          </div>
          <i className="fa-solid fa-chevron-right p-ev-chevron" aria-hidden="true" />
        </div>
        <div className="p-ev-summary">
          {evForms.length === 0 ? (
            <span className="p-muted">Nog geen inschrijfformulier</span>
          ) : (
            <>
              {evForms.map(f => (
                <span key={f.id} className="p-ev-summary-form">
                  <span className="p-truncate">{f.title}</span>
                  <FormStatusBadge form={f} />
                </span>
              ))}
              <span className="p-ev-summary-count"><strong>{total}</strong> {total === 1 ? 'inschrijving' : 'inschrijvingen'}</span>
            </>
          )}
        </div>
      </Link>
    )
  }

  return (
    <div className="p-page">
      <TopbarActions>
        <button type="button" className="p-btn p-btn--primary" onClick={() => setCreating(true)}>
          <IconLabel icon="fa-solid fa-plus" label="Nieuw evenement" />
        </button>
      </TopbarActions>

      {setupError && (
        <div className="p-alert p-alert--warning" role="alert">
          <i className="fa-solid fa-triangle-exclamation" />
          <span>{setupError}</span>
        </div>
      )}

      <section className="p-section">
        <div className="p-section-head">
          <div>
            <h2 className="p-section-title">Komende evenementen</h2>
            <p className="p-section-sub">Klik op een evenement om de info, het inschrijfformulier en de inschrijvingen te beheren.</p>
          </div>
        </div>
        {upcoming.length === 0 ? (
          <EmptyState
            icon="fa-solid fa-champagne-glasses"
            title="Geen komende evenementen"
            text="Maak een evenement aan met de juiste datum, info en banner."
            action={<button type="button" className="p-btn p-btn--primary" onClick={() => setCreating(true)}><i className="fa-solid fa-plus" /> Nieuw evenement</button>}
          />
        ) : (
          <div className="p-ev-list">{upcoming.map(renderEvent)}</div>
        )}
      </section>

      {past.length > 0 && (
        <section className="p-section p-section--done">
          <h2 className="p-section-title">Voorbij <span className="p-section-count">{past.length}</span></h2>
          <div className="p-ev-list">{past.map(renderEvent)}</div>
        </section>
      )}

      {creating && (
        <KalenderActiviteitModal
          evenementMode
          canPublish
          onClose={() => setCreating(false)}
          onSaved={ev => router.push(`/portaal/evenementen/${ev.id}?tab=formulier`)}
        />
      )}
    </div>
  )
}
