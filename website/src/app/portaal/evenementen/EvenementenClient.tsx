'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import KalenderActiviteitModal from '../_components/KalenderActiviteitModal'
import { EmptyState, IconLabel, TopbarActions } from '../_components/ui'
import { toLocalDateStr } from '../_components/calendarDates'
import FormStatusBadge from './_components/FormStatusBadge'
import type { CalendarEvent } from '@/lib/types'
import { formatDateShort, type EventForm } from '@/lib/evenementen'

interface Props {
  initialEvents: CalendarEvent[]
  forms: EventForm[]
  counts: Record<string, number>
  setupError: string
}

/**
 * Evenementen: bovenaan het komende evenement groot (carrousel als er meer zijn),
 * daaronder de voorbije als kaartjes met enkel banner, naam en datum.
 */
export default function EvenementenClient({ initialEvents, forms, counts, setupError }: Props) {
  const router = useRouter()
  const [creating, setCreating] = useState(false)
  const [slide, setSlide] = useState(0)

  const today = toLocalDateStr(new Date())
  const formsByEvent = useMemo(() => {
    const map = new Map<string, EventForm[]>()
    for (const f of forms) map.set(f.calendar_id, [...(map.get(f.calendar_id) ?? []), f])
    return map
  }, [forms])

  const upcoming = initialEvents.filter(e => (e.datum_tot || e.date) >= today)
  const past = initialEvents.filter(e => (e.datum_tot || e.date) < today).reverse()
  const current = upcoming[Math.min(slide, upcoming.length - 1)]

  function renderBanner(ev: CalendarEvent, className: string) {
    return (
      <div className={className} aria-hidden="true">
        {ev.banner_image
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={ev.banner_image} alt="" />
          : <i className="fa-solid fa-champagne-glasses" />}
      </div>
    )
  }

  function renderUpcoming(ev: CalendarEvent) {
    const evForms = formsByEvent.get(ev.id) ?? []
    return (
      <Link href={`/portaal/evenementen/${ev.id}`} className="p-card p-evh">
        {renderBanner(ev, 'p-evh-banner')}
        <div className="p-evh-body">
          <h2 className="p-evh-title">{ev.title}</h2>
          <p className="p-evh-date">{formatDateShort(ev.date, ev.datum_tot)}</p>
          {evForms.length > 0 && (
            <ul className="p-evh-forms">
              {evForms.map(f => (
                <li key={f.id}>
                  <span className="p-truncate">{f.title}</span>
                  <FormStatusBadge form={f} />
                  <span className="p-evh-count"><strong>{counts[f.id] ?? 0}</strong> {(counts[f.id] ?? 0) === 1 ? 'inschrijving' : 'inschrijvingen'}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Link>
    )
  }

  function renderPast(ev: CalendarEvent) {
    return (
      <Link key={ev.id} href={`/portaal/evenementen/${ev.id}`} className="p-card p-evp">
        {renderBanner(ev, 'p-evp-banner')}
        <div className="p-evp-body">
          <h3 className="p-evp-title">{ev.title}</h3>
          <p className="p-evp-date">{formatDateShort(ev.date, ev.datum_tot)}</p>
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

      {current ? (
        <section className="p-evh-wrap" aria-label="Komend evenement">
          {renderUpcoming(current)}
          {upcoming.length > 1 && (
            <div className="p-evh-nav">
              <button type="button" className="p-btn p-btn--ghost p-btn--icon p-btn--sm" aria-label="Vorige" disabled={slide === 0} onClick={() => setSlide(s => Math.max(0, s - 1))}>
                <i className="fa-solid fa-chevron-left" />
              </button>
              {upcoming.map((ev, i) => (
                <button
                  key={ev.id}
                  type="button"
                  className={`p-evh-dot${i === slide ? ' is-active' : ''}`}
                  aria-label={ev.title}
                  aria-current={i === slide ? 'true' : undefined}
                  onClick={() => setSlide(i)}
                />
              ))}
              <button type="button" className="p-btn p-btn--ghost p-btn--icon p-btn--sm" aria-label="Volgende" disabled={slide >= upcoming.length - 1} onClick={() => setSlide(s => Math.min(upcoming.length - 1, s + 1))}>
                <i className="fa-solid fa-chevron-right" />
              </button>
            </div>
          )}
        </section>
      ) : (
        <EmptyState
          icon="fa-solid fa-champagne-glasses"
          title="Geen komend evenement"
          action={<button type="button" className="p-btn p-btn--primary" onClick={() => setCreating(true)}><i className="fa-solid fa-plus" /> Nieuw evenement</button>}
        />
      )}

      {past.length > 0 && (
        <section className="p-section">
          <h2 className="p-section-title">Voorbij <span className="p-section-count">{past.length}</span></h2>
          <div className="p-evp-grid">{past.map(renderPast)}</div>
        </section>
      )}

      {creating && (
        <KalenderActiviteitModal
          evenementMode
          canPublish
          onClose={() => setCreating(false)}
          onSaved={ev => router.push(`/portaal/evenementen/${ev.id}`)}
        />
      )}
    </div>
  )
}
