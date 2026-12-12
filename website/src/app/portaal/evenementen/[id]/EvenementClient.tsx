'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import ConfirmDialog from '../../_components/ConfirmDialog'
import PortaalToast, { type ToastState } from '../../_components/PortaalToast'
import { EmptyState, PopoverMenu, PortaalModal, Tabs, TopbarActions } from '../../_components/ui'
import EventDetailsEditor from '../_components/EventDetailsEditor'
import EventOverview from '../_components/EventOverview'
import FormBuilder from '../_components/FormBuilder'
import RegistrationsPanel from '../_components/RegistrationsPanel'
import type { CalendarEvent } from '@/lib/types'
import { STATUS_LABEL, formatDayLong, isFormOpen, type EventForm, type EventRegistration, type FormStats } from '@/lib/evenementen'

export type EvenementTab = 'overzicht' | 'formulier' | 'inschrijvingen' | 'info'

interface Props {
  event: CalendarEvent
  forms: EventForm[]
  copySources: { id: string; title: string }[]
  counts: Record<string, number>
  stats: Record<string, FormStats>
  selectedFormId: string | null
  registrations: EventRegistration[]
  sheetToken: string
  initialTab: EvenementTab
  siteUrl: string
  setupError: string
}

type Dot = 'concept' | 'open' | 'deadline' | 'gesloten'

function dotOf(f: EventForm): Dot {
  if (f.status === 'open') return isFormOpen(f) ? 'open' : 'deadline'
  return f.status
}

function dotLabel(f: EventForm): string {
  const d = dotOf(f)
  return d === 'deadline' ? 'deadline voorbij' : STATUS_LABEL[f.status].toLowerCase()
}

/**
 * Eén pagina per evenement met tabs Overzicht / Formulier / Inschrijvingen / Info.
 * Een evenement kan meerdere formulieren hebben (bv. BBQ + Kubb-toernooi): bij meer dan één
 * staat de keuze boven Formulier en Inschrijvingen en zit ze in de URL (?formulier=…).
 */
export default function EvenementClient({
  event: initialEvent, forms, copySources, counts, stats, selectedFormId, registrations, sheetToken, initialTab, siteUrl, setupError,
}: Props) {
  const router = useRouter()
  const [event, setEvent] = useState(initialEvent)
  const [tab, setTab] = useState<EvenementTab>(initialTab)
  const [dirty, setDirty] = useState(false)
  const [pending, setPending] = useState<(() => void) | null>(null)
  const [newFormOpen, setNewFormOpen] = useState(false)
  const [copyFrom, setCopyFrom] = useState('')
  const [creating, setCreating] = useState(false)
  const [toast, setToast] = useState<ToastState | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const selected = forms.find(f => f.id === selectedFormId) ?? null

  function urlFor(t: EvenementTab, formId: string | null) {
    return `/portaal/evenementen/${event.id}?tab=${t}${formId ? `&formulier=${formId}` : ''}`
  }

  /** Niet-opgeslagen wijzigingen? Eerst vragen, dan pas wisselen. */
  function guard(action: () => void) {
    if (dirty) setPending(() => action)
    else action()
  }

  function selectTab(t: EvenementTab) {
    guard(() => {
      setDirty(false)
      setTab(t)
      window.history.replaceState(null, '', urlFor(t, selectedFormId))
    })
  }

  function openForm(formId: string, t: EvenementTab) {
    guard(() => {
      setDirty(false)
      setTab(t)
      if (formId === selectedFormId) window.history.replaceState(null, '', urlFor(t, formId))
      else router.push(urlFor(t, formId), { scroll: false })
    })
  }

  async function createForm() {
    setCreating(true)
    try {
      const res = await fetch('/api/admin/evenementen/formulieren', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ calendar_id: event.id, copy_from: copyFrom || undefined }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setToast({ type: 'error', text: data.error || 'Formulier aanmaken mislukt.' })
        return
      }
      setNewFormOpen(false)
      setDirty(false)
      setTab('formulier')
      router.push(urlFor('formulier', data.id), { scroll: false })
    } finally {
      setCreating(false)
    }
  }

  async function deleteEvent() {
    setConfirmDelete(false)
    const res = await fetch(`/api/admin/calendar/${event.id}`, { method: 'DELETE' })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) { setToast({ type: 'error', text: data.error || 'Verwijderen mislukt.' }); return }
    setDirty(false)
    router.push('/portaal/evenementen')
  }

  function startNewForm() {
    guard(() => { setCopyFrom(''); setNewFormOpen(true) })
  }

  /** Enkel bij meer dan één formulier: kiezen welk formulier je bewerkt of bekijkt. */
  function renderFormPicker() {
    if (forms.length < 2) return null
    return (
      <div className="p-evd-forms" role="group" aria-label="Formulier kiezen">
        <span className="p-label">Formulier</span>
        <div className="p-chips">
          {forms.map(f => (
            <button
              key={f.id}
              type="button"
              className={`p-chip${f.id === selectedFormId ? ' is-active' : ''}`}
              aria-pressed={f.id === selectedFormId}
              onClick={() => f.id !== selectedFormId && openForm(f.id, tab)}
            >
              <span className={`p-evd-dot p-evd-dot--${dotOf(f)}`} aria-hidden="true" />
              {f.title}
              {tab === 'inschrijvingen' && <span className="p-chip-count">{counts[f.id] ?? 0}</span>}
            </button>
          ))}
        </div>
      </div>
    )
  }

  function renderNoForm() {
    return (
      <EmptyState
        icon="fa-solid fa-file-pen"
        title="Nog geen inschrijfformulier"
        text="Maak een formulier voor dit evenement: leeg, of als kopie van een vorig jaar."
        action={<button type="button" className="p-btn p-btn--primary" onClick={startNewForm} disabled={Boolean(setupError)}><i className="fa-solid fa-plus" /> Inschrijfformulier maken</button>}
      />
    )
  }

  const when = [formatDayLong(event.date), event.time].filter(Boolean).join(', ')
  const liveForms = forms.filter(f => f.status !== 'concept')

  return (
    <div className="p-page">
      <div className="p-toolbar">
        <Link href="/portaal/evenementen" className="p-btn p-btn--ghost p-btn--sm"><i className="fa-solid fa-arrow-left" /> Evenementen</Link>
      </div>

      <TopbarActions>
        <PopoverMenu label="Meer acties voor dit evenement">
          {close => (
            <button
              type="button"
              role="menuitem"
              className="p-menu-item p-menu-item--danger"
              disabled={forms.length > 0}
              title={forms.length > 0 ? 'Verwijder eerst de formulieren van dit evenement.' : undefined}
              onClick={() => { close(); setConfirmDelete(true) }}
            >
              <i className="fa-solid fa-trash-can" /> Evenement verwijderen
            </button>
          )}
        </PopoverMenu>
      </TopbarActions>

      <header className="p-card p-evd-head">
        <div className="p-ev-thumb p-evd-thumb" aria-hidden="true">
          {event.banner_image
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={event.banner_image} alt="" />
            : <i className="fa-solid fa-champagne-glasses" />}
        </div>
        <div className="p-ev-info">
          <h1 className="p-evd-title">{event.title}</h1>
          <p className="p-ev-meta">
            <span><i className="fa-regular fa-calendar" /> {when}</span>
            {event.location && <span><i className="fa-solid fa-location-dot" /> {event.location}</span>}
          </p>
          {forms.length > 0 && (
            <ul className="p-evd-status">
              {forms.map(f => (
                <li key={f.id}>
                  <span className={`p-evd-dot p-evd-dot--${dotOf(f)}`} aria-hidden="true" />
                  {f.title}: <strong>{dotLabel(f)}</strong>
                </li>
              ))}
            </ul>
          )}
        </div>
        {liveForms.length > 0 && (
          <div className="p-evd-head-actions">
            {liveForms.map(f => (
              <a key={f.id} className="p-btn p-btn--ghost p-btn--sm" href={`${siteUrl}/evenementen/${f.slug}`} target="_blank" rel="noopener noreferrer">
                {liveForms.length > 1 ? f.title : 'Publieke pagina'} <i className="fa-solid fa-arrow-up-right-from-square" />
              </a>
            ))}
          </div>
        )}
      </header>

      {setupError && (
        <div className="p-alert p-alert--warning" role="alert">
          <i className="fa-solid fa-triangle-exclamation" />
          <span>{setupError}</span>
        </div>
      )}

      <Tabs<EvenementTab>
        value={tab}
        onChange={selectTab}
        label="Onderdelen van het evenement"
        tabs={[
          { id: 'overzicht', label: 'Overzicht', icon: 'fa-solid fa-gauge' },
          { id: 'formulier', label: 'Formulier', icon: 'fa-solid fa-file-pen' },
          { id: 'inschrijvingen', label: 'Inschrijvingen', icon: 'fa-solid fa-list-check', count: selected ? (counts[selected.id] ?? 0) : undefined },
          { id: 'info', label: 'Info', icon: 'fa-solid fa-circle-info' },
        ]}
      />

      {tab === 'overzicht' && (
        <EventOverview
          event={event}
          forms={forms}
          stats={stats}
          siteUrl={siteUrl}
          canAddForm={!setupError}
          onOpenForm={openForm}
          onAddForm={startNewForm}
          onOpenInfo={() => selectTab('info')}
          onChanged={() => router.refresh()}
        />
      )}

      {tab === 'formulier' && (
        <>
          {renderFormPicker()}
          {selected
            ? <FormBuilder
                key={selected.id}
                initialForm={selected}
                event={event}
                registrationCount={counts[selected.id] ?? 0}
                siteUrl={siteUrl}
                onDirtyChange={setDirty}
                onDeleted={() => { setDirty(false); router.replace(urlFor('overzicht', null), { scroll: false }); setTab('overzicht'); router.refresh() }}
              />
            : renderNoForm()}
        </>
      )}

      {tab === 'inschrijvingen' && (
        <>
          {renderFormPicker()}
          {selected
            ? <RegistrationsPanel
                key={selected.id}
                form={selected}
                initialRegistrations={registrations}
                initialSheetToken={sheetToken}
                siteUrl={siteUrl}
              />
            : renderNoForm()}
        </>
      )}

      {tab === 'info' && (
        <EventDetailsEditor
          event={event}
          onDirtyChange={setDirty}
          onSaved={ev => { setEvent(ev); router.refresh() }}
        />
      )}

      {newFormOpen && (
        <PortaalModal
          title="Inschrijfformulier maken"
          size="sm"
          onClose={() => setNewFormOpen(false)}
          footer={
            <>
              <span className="p-modal-foot-spacer" />
              <button type="button" className="p-btn p-btn--ghost" onClick={() => setNewFormOpen(false)}>Annuleren</button>
              <button type="button" className="p-btn p-btn--primary" onClick={createForm} disabled={creating}>
                {creating ? 'Bezig…' : 'Maken'}
              </button>
            </>
          }
        >
          <div className="p-form">
            <p className="p-section-sub">
              Voor <strong>{event.title}</strong>. Het formulier start als concept: niemand ziet het tot je het op &quot;Open&quot; zet.
              {forms.length > 0 && ' Een tweede formulier (bv. een Kubb-toernooi) krijgt een eigen link en een eigen lijst.'}
            </p>
            <label className="p-field">
              <span className="p-field-label">Beginnen van</span>
              <select className="p-input" value={copyFrom} onChange={e => setCopyFrom(e.target.value)}>
                <option value="">Een leeg formulier</option>
                {copySources.map(f => <option key={f.id} value={f.id}>Kopie van: {f.title}</option>)}
              </select>
              <span className="p-field-hint">Een kopie neemt rubrieken, artikelen, prijzen, vragen en teksten over. Pas daarna aan wat dit jaar anders is.</span>
            </label>
          </div>
        </PortaalModal>
      )}

      {confirmDelete && (
        <ConfirmDialog
          title="Evenement verwijderen"
          message={`Wil je "${event.title}" verwijderen? Het verdwijnt ook uit de Agenda en de publieke kalender.`}
          confirmLabel="Verwijderen"
          danger
          onConfirm={deleteEvent}
          onCancel={() => setConfirmDelete(false)}
        />
      )}

      {pending && (
        <ConfirmDialog
          title="Niet-opgeslagen wijzigingen"
          message="Je hebt wijzigingen die nog niet opgeslagen zijn. Wil je ze weggooien?"
          confirmLabel="Weggooien"
          cancelLabel="Verder bewerken"
          danger
          onConfirm={() => { const action = pending; setPending(null); setDirty(false); action() }}
          onCancel={() => setPending(null)}
        />
      )}

      <PortaalToast toast={toast} onClose={() => setToast(null)} />
    </div>
  )
}
