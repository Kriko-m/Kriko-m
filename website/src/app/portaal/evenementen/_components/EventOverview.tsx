'use client'

import { useState } from 'react'
import PortaalToast, { type ToastState } from '../../_components/PortaalToast'
import FormStatusBadge from './FormStatusBadge'
import type { CalendarEvent } from '@/lib/types'
import { formatPrice } from '@/lib/utils'
import { formHasPrices, formatDayLong, isFormOpen, todayInBrussels, type EventForm, type FormStats, type FormStatus } from '@/lib/evenementen'

type OpenTab = 'formulier' | 'inschrijvingen'

interface Props {
  event: CalendarEvent
  forms: EventForm[]
  stats: Record<string, FormStats>
  siteUrl: string
  canAddForm: boolean
  onOpenForm: (formId: string, tab: OpenTab) => void
  onAddForm: () => void
  onOpenInfo: () => void
  /** Na een statuswissel: server opnieuw laten laden. */
  onChanged: () => void
}

const EMPTY: FormStats = { count: 0, total: 0, paid: 0, unpaid: 0, jetons: 0 }

/**
 * Tab Overzicht: per formulier de stand van zaken (status, deadline, link, cijfers)
 * en de belangrijkste actie (open zetten / sluiten). Zonder formulier: een korte checklist.
 */
export default function EventOverview({ event, forms, stats, siteUrl, canAddForm, onOpenForm, onAddForm, onOpenInfo, onChanged }: Props) {
  const [busy, setBusy] = useState<string | null>(null)
  const [toast, setToast] = useState<ToastState | null>(null)
  const today = todayInBrussels()

  async function setStatus(form: EventForm, status: FormStatus) {
    setBusy(form.id)
    try {
      const res = await fetch(`/api/admin/evenementen/formulieren/${form.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setToast({ type: 'error', text: data.error || 'Status wijzigen mislukt.' })
        return
      }
      setToast({ type: 'success', text: status === 'open' ? `"${form.title}" staat open.` : status === 'gesloten' ? `"${form.title}" is gesloten.` : 'Opgeslagen.' })
      onChanged()
    } catch {
      setToast({ type: 'error', text: 'Netwerkfout.' })
    } finally {
      setBusy(null)
    }
  }

  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url)
      setToast({ type: 'success', text: 'Link gekopieerd.' })
    } catch {
      setToast({ type: 'error', text: 'Kopiëren lukte niet.' })
    }
  }

  function renderStatusAction(form: EventForm) {
    const disabled = busy === form.id
    if (form.status === 'concept') {
      return (
        <button type="button" className="p-btn p-btn--primary p-btn--sm" disabled={disabled} onClick={() => setStatus(form, 'open')}>
          <i className="fa-solid fa-lock-open" /> Open zetten
        </button>
      )
    }
    if (form.status === 'open') {
      return (
        <button type="button" className="p-btn p-btn--secondary p-btn--sm" disabled={disabled} onClick={() => setStatus(form, 'gesloten')}>
          <i className="fa-solid fa-lock" /> Sluiten
        </button>
      )
    }
    return (
      <button type="button" className="p-btn p-btn--secondary p-btn--sm" disabled={disabled} onClick={() => setStatus(form, 'open')}>
        <i className="fa-solid fa-lock-open" /> Terug openen
      </button>
    )
  }

  function renderDeadline(form: EventForm) {
    if (!form.closes_on) return <span className="p-muted">Geen deadline</span>
    const past = form.closes_on < today
    return (
      <span className={past ? 'p-text-warning' : undefined}>
        {past ? 'Deadline was ' : 'Inschrijven tot en met '}{formatDayLong(form.closes_on)}
      </span>
    )
  }

  function renderCard(form: EventForm) {
    const s = stats[form.id] ?? EMPTY
    const url = `${siteUrl}/evenementen/${form.slug}`
    const priced = formHasPrices(form)
    const live = form.status !== 'concept'
    return (
      <article key={form.id} className="p-card p-evo-card">
        <header className="p-evo-head">
          <h2 className="p-evo-title p-truncate">{form.title}</h2>
          <FormStatusBadge form={form} />
        </header>

        <p className="p-evo-hint">
          {form.status === 'concept' && 'Nog niet zichtbaar. Werk het formulier af en zet het open.'}
          {form.status === 'open' && (isFormOpen(form, today)
            ? 'Iedereen met de link kan inschrijven; ook via de knop bij het evenement op de kalender.'
            : 'De deadline is voorbij: bezoekers zien dat de inschrijvingen afgesloten zijn.')}
          {form.status === 'gesloten' && 'De pagina bestaat nog, maar inschrijven kan niet meer. Late inschrijvingen voeg je manueel toe.'}
        </p>

        <dl className="p-evo-meta">
          <div><dt><i className="fa-regular fa-clock" /> Deadline</dt><dd>{renderDeadline(form)}</dd></div>
          <div>
            <dt><i className="fa-solid fa-link" /> Link</dt>
            <dd className="p-evo-link">
              {live ? (
                <>
                  <a href={url} target="_blank" rel="noopener noreferrer" className="p-truncate">{url.replace(/^https?:\/\/(www\.)?/, '')}</a>
                  <button type="button" className="p-btn p-btn--ghost p-btn--icon p-btn--sm" onClick={() => copy(url)} title="Link kopiëren" aria-label="Link kopiëren"><i className="fa-regular fa-copy" /></button>
                </>
              ) : <span className="p-muted">Werkt zodra het formulier open staat</span>}
            </dd>
          </div>
        </dl>

        <div className="p-evo-stats">
          <div className="p-evo-stat"><strong>{s.count}</strong><span>inschrijvingen</span></div>
          {priced && <div className="p-evo-stat"><strong>{formatPrice(s.total)}</strong><span>totaal</span></div>}
          {priced && <div className="p-evo-stat p-evo-stat--ok"><strong>{formatPrice(s.paid)}</strong><span>betaald</span></div>}
          {priced && <div className="p-evo-stat p-evo-stat--warn"><strong>{formatPrice(s.unpaid)}</strong><span>nog open</span></div>}
          {s.jetons > 0 && <div className="p-evo-stat"><strong>{s.jetons}</strong><span>jetons</span></div>}
        </div>

        <footer className="p-evo-actions">
          {renderStatusAction(form)}
          <span className="p-evo-spacer" />
          <button type="button" className="p-btn p-btn--ghost p-btn--sm" onClick={() => onOpenForm(form.id, 'formulier')}>
            <i className="fa-solid fa-sliders" /> Formulier
          </button>
          <button type="button" className="p-btn p-btn--secondary p-btn--sm" onClick={() => onOpenForm(form.id, 'inschrijvingen')}>
            <i className="fa-solid fa-list-check" /> Inschrijvingen
          </button>
        </footer>
      </article>
    )
  }

  function renderChecklist() {
    const steps: { done: boolean; label: string; text: string; action?: React.ReactNode }[] = [
      {
        done: Boolean(event.banner_image),
        label: 'Banner',
        text: 'Een liggende foto bovenaan de inschrijfpagina en bij het evenement op de kalender.',
        action: <button type="button" className="p-btn p-btn--ghost p-btn--sm" onClick={onOpenInfo}>Naar Info</button>,
      },
      {
        done: Boolean(event.description?.trim()),
        label: 'Korte tekst voor de kalender',
        text: 'Een paar zinnen die bij het evenement op de kalender staan.',
        action: <button type="button" className="p-btn p-btn--ghost p-btn--sm" onClick={onOpenInfo}>Naar Info</button>,
      },
      {
        done: false,
        label: 'Inschrijfformulier',
        text: 'Leeg beginnen of een formulier van vorig jaar kopiëren. Daarin schrijf je ook de uitleg (menu, planning, thema).',
        action: <button type="button" className="p-btn p-btn--primary p-btn--sm" onClick={onAddForm} disabled={!canAddForm}><i className="fa-solid fa-plus" /> Formulier maken</button>,
      },
      { done: false, label: 'Open zetten', text: 'Pas dan verschijnt de knop Inschrijven op de kalender en werkt de link.' },
    ]
    return (
      <section className="p-card p-section">
        <div>
          <h2 className="p-section-title"><i className="fa-solid fa-list-ol" /> Zo zet je de inschrijvingen klaar</h2>
          <p className="p-section-sub">Nog geen inschrijfformulier voor dit evenement.</p>
        </div>
        <ol className="p-evo-steps">
          {steps.map(step => (
            <li key={step.label} className={step.done ? 'is-done' : undefined}>
              <i className={step.done ? 'fa-solid fa-circle-check' : 'fa-regular fa-circle'} aria-hidden="true" />
              <div><strong>{step.label}</strong><span>{step.text}</span></div>
              {!step.done && step.action}
            </li>
          ))}
        </ol>
      </section>
    )
  }

  return (
    <>
      {forms.length === 0 ? renderChecklist() : (
        <>
          <div className="p-evo-grid">{forms.map(renderCard)}</div>
          <div>
            <button type="button" className="p-btn p-btn--ghost" onClick={onAddForm} disabled={!canAddForm}>
              <i className="fa-solid fa-plus" /> Nog een formulier (bv. Kubb-toernooi)
            </button>
          </div>
        </>
      )}
      <PortaalToast toast={toast} onClose={() => setToast(null)} />
    </>
  )
}
