'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import KalenderActiviteitModal from '../_components/KalenderActiviteitModal'
import PortaalToast, { type ToastState } from '../_components/PortaalToast'
import { EmptyState, IconLabel, PortaalModal, TopbarActions } from '../_components/ui'
import { toLocalDateStr } from '../_components/calendarDates'
import type { CalendarEvent } from '@/lib/types'
import { STATUS_LABEL, formatDayLong, isFormOpen, type EventForm } from '@/lib/evenementen'

interface Props {
  initialEvents: CalendarEvent[]
  forms: EventForm[]
  counts: Record<string, number>
  siteUrl: string
  setupError: string
}

/** Statusbadge van een formulier, met "deadline voorbij" als het open staat maar niet meer kan. */
export function FormStatusBadge({ form }: { form: Pick<EventForm, 'status' | 'closes_on'> }) {
  if (form.status === 'open' && !isFormOpen(form)) {
    return <span className="p-badge p-badge--warning">Deadline voorbij</span>
  }
  const cls = form.status === 'open' ? 'p-badge--success' : form.status === 'gesloten' ? 'p-badge--neutral' : 'p-badge--info'
  return <span className={`p-badge ${cls}`}>{STATUS_LABEL[form.status]}</span>
}

export default function EvenementenClient({ initialEvents, forms, counts, siteUrl, setupError }: Props) {
  const router = useRouter()
  const [events, setEvents] = useState(initialEvents)
  const [editing, setEditing] = useState<CalendarEvent | 'new' | null>(null)
  const [newFormFor, setNewFormFor] = useState<CalendarEvent | null>(null)
  const [copyFrom, setCopyFrom] = useState('')
  const [creating, setCreating] = useState(false)
  const [toast, setToast] = useState<ToastState | null>(null)

  const today = toLocalDateStr(new Date())
  const formsByEvent = useMemo(() => {
    const map = new Map<string, EventForm[]>()
    for (const f of forms) {
      const list = map.get(f.calendar_id) ?? []
      list.push(f)
      map.set(f.calendar_id, list)
    }
    return map
  }, [forms])

  const upcoming = events.filter(e => (e.datum_tot || e.date) >= today)
  const past = events.filter(e => (e.datum_tot || e.date) < today).reverse()

  async function createForm() {
    if (!newFormFor) return
    setCreating(true)
    try {
      const res = await fetch('/api/admin/evenementen/formulieren', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ calendar_id: newFormFor.id, copy_from: copyFrom || undefined }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setToast({ type: 'error', text: data.error || 'Formulier aanmaken mislukt.' })
        return
      }
      router.push(`/portaal/evenementen/formulier/${data.id}`)
    } finally {
      setCreating(false)
    }
  }

  async function copyLink(form: EventForm) {
    try {
      await navigator.clipboard.writeText(`${siteUrl}/evenementen/${form.slug}`)
      setToast({ type: 'success', text: 'Link gekopieerd.' })
    } catch {
      setToast({ type: 'error', text: 'Kopiëren lukte niet.' })
    }
  }

  function renderEvent(ev: CalendarEvent) {
    const evForms = formsByEvent.get(ev.id) ?? []
    return (
      <article key={ev.id} className="p-card p-ev-card">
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
          <button type="button" className="p-btn p-btn--ghost p-btn--sm" onClick={() => setEditing(ev)}>
            <i className="fa-solid fa-pen" /> <span className="p-btn-label">Bewerken</span>
          </button>
        </div>

        {evForms.length > 0 && (
          <ul className="p-ev-forms">
            {evForms.map(f => (
              <li key={f.id} className="p-ev-form">
                <div className="p-ev-form-main">
                  <strong className="p-truncate">{f.title}</strong>
                  <span className="p-row p-ev-form-meta">
                    <FormStatusBadge form={f} />
                    {f.closes_on && <span className="p-muted">t/m {formatDayLong(f.closes_on)}</span>}
                  </span>
                </div>
                <div className="p-ev-form-actions">
                  <Link href={`/portaal/evenementen/inschrijvingen/${f.id}`} className="p-btn p-btn--secondary p-btn--sm">
                    <i className="fa-solid fa-list-check" /> Inschrijvingen <span className="p-tab-count">{counts[f.id] ?? 0}</span>
                  </Link>
                  <Link href={`/portaal/evenementen/formulier/${f.id}`} className="p-btn p-btn--ghost p-btn--sm">
                    <i className="fa-solid fa-sliders" /> Formulier
                  </Link>
                  {f.status !== 'concept' && (
                    <button type="button" className="p-btn p-btn--ghost p-btn--sm p-btn--icon" onClick={() => copyLink(f)} title="Link kopiëren" aria-label="Link kopiëren">
                      <i className="fa-solid fa-link" />
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}

        <div className="p-ev-foot">
          <button type="button" className={`p-btn p-btn--sm ${evForms.length ? 'p-btn--ghost' : 'p-btn--primary'}`} onClick={() => { setCopyFrom(''); setNewFormFor(ev) }} disabled={Boolean(setupError)}>
            <i className="fa-solid fa-plus" /> {evForms.length ? 'Nog een formulier' : 'Inschrijfformulier maken'}
          </button>
        </div>
      </article>
    )
  }

  return (
    <div className="p-page">
      <TopbarActions>
        <button type="button" className="p-btn p-btn--primary" onClick={() => setEditing('new')}>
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
            <p className="p-section-sub">Een evenement is een publiek item in de agenda. Maak er een inschrijfformulier bij; dat verschijnt vanzelf bij het evenement op de kalender en krijgt een eigen link.</p>
          </div>
        </div>
        {upcoming.length === 0 ? (
          <EmptyState
            icon="fa-solid fa-champagne-glasses"
            title="Geen komende evenementen"
            text="Maak een evenement aan met de juiste datum, info en banner."
            action={<button type="button" className="p-btn p-btn--primary" onClick={() => setEditing('new')}><i className="fa-solid fa-plus" /> Nieuw evenement</button>}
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

      {editing && (
        <KalenderActiviteitModal
          evenementMode
          canPublish
          editEvent={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(null)}
          onSaved={(ev, isNew) => {
            setEvents(list => (isNew ? [...list, ev] : list.map(e => (e.id === ev.id ? ev : e))).sort((a, b) => a.date.localeCompare(b.date)))
            setEditing(null)
            setToast({ type: 'success', text: isNew ? 'Evenement aangemaakt. Maak er nu een inschrijfformulier bij.' : 'Evenement opgeslagen.' })
            router.refresh()
          }}
          onDeleted={id => {
            setEvents(list => list.filter(e => e.id !== id))
            setEditing(null)
            setToast({ type: 'success', text: 'Evenement verwijderd.' })
          }}
        />
      )}

      {newFormFor && (
        <PortaalModal
          title="Inschrijfformulier maken"
          size="sm"
          onClose={() => setNewFormFor(null)}
          footer={
            <>
              <span className="p-modal-foot-spacer" />
              <button type="button" className="p-btn p-btn--ghost" onClick={() => setNewFormFor(null)}>Annuleren</button>
              <button type="button" className="p-btn p-btn--primary" onClick={createForm} disabled={creating}>
                {creating ? 'Bezig…' : 'Maken'}
              </button>
            </>
          }
        >
          <div className="p-form">
            <p className="p-section-sub">Voor <strong>{newFormFor.title}</strong> ({formatDayLong(newFormFor.date)}). Het formulier start als concept: niemand ziet het tot je het op &quot;Open&quot; zet.</p>
            <label className="p-field">
              <span className="p-field-label">Beginnen van</span>
              <select className="p-input" value={copyFrom} onChange={e => setCopyFrom(e.target.value)}>
                <option value="">Een leeg formulier</option>
                {forms.map(f => (
                  <option key={f.id} value={f.id}>Kopie van: {f.title}</option>
                ))}
              </select>
              <span className="p-field-hint">Een kopie neemt rubrieken, artikelen, prijzen, vragen en teksten over. Pas daarna aan wat dit jaar anders is.</span>
            </label>
          </div>
        </PortaalModal>
      )}

      <PortaalToast toast={toast} onClose={() => setToast(null)} />
    </div>
  )
}
