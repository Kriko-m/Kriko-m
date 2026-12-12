'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import ConfirmDialog from '../../_components/ConfirmDialog'
import PortaalToast, { type ToastState } from '../../_components/PortaalToast'
import { EmptyState, PortaalModal, Tabs } from '../../_components/ui'
import EventDetailsEditor from '../_components/EventDetailsEditor'
import FormBuilder from '../_components/FormBuilder'
import FormStatusBadge from '../_components/FormStatusBadge'
import RegistrationsPanel from '../_components/RegistrationsPanel'
import type { CalendarEvent } from '@/lib/types'
import { formatDayLong, type EventForm, type EventRegistration } from '@/lib/evenementen'

export type EvenementTab = 'algemeen' | 'formulier' | 'inschrijvingen'

interface Props {
  event: CalendarEvent
  forms: EventForm[]
  copySources: { id: string; title: string }[]
  counts: Record<string, number>
  selectedFormId: string | null
  registrations: EventRegistration[]
  sheetToken: string
  initialTab: EvenementTab
  siteUrl: string
  setupError: string
}

/**
 * Eén pagina per evenement met tabs Algemeen / Formulier / Inschrijvingen.
 * Een evenement kan meerdere formulieren hebben (bv. BBQ + Kubb-toernooi): de keuze
 * staat boven de tabs Formulier en Inschrijvingen en zit in de URL (?formulier=…).
 */
export default function EvenementClient({
  event: initialEvent, forms, copySources, counts, selectedFormId, registrations, sheetToken, initialTab, siteUrl, setupError,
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

  const selected = forms.find(f => f.id === selectedFormId) ?? null
  const totalRegistrations = forms.reduce((s, f) => s + (counts[f.id] ?? 0), 0)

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

  function startNewForm() {
    guard(() => { setCopyFrom(''); setNewFormOpen(true) })
  }

  function renderFormPicker() {
    if (forms.length === 0) return null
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
              {f.title}
              <span className="p-chip-count">{counts[f.id] ?? 0}</span>
            </button>
          ))}
          <button type="button" className="p-chip" onClick={startNewForm} disabled={Boolean(setupError)}>
            <i className="fa-solid fa-plus" /> Formulier
          </button>
        </div>
        {selected && <FormStatusBadge form={selected} />}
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

  return (
    <div className="p-page">
      <div className="p-toolbar">
        <Link href="/portaal/evenementen" className="p-btn p-btn--ghost p-btn--sm"><i className="fa-solid fa-arrow-left" /> Evenementen</Link>
      </div>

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
        </div>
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
          { id: 'algemeen', label: 'Algemeen', icon: 'fa-solid fa-circle-info' },
          { id: 'formulier', label: forms.length > 1 ? 'Formulieren' : 'Formulier', icon: 'fa-solid fa-file-pen', count: forms.length > 1 ? forms.length : undefined },
          { id: 'inschrijvingen', label: 'Inschrijvingen', icon: 'fa-solid fa-list-check', count: totalRegistrations },
        ]}
      />

      {tab === 'algemeen' && (
        <EventDetailsEditor
          event={event}
          forms={forms}
          counts={counts}
          siteUrl={siteUrl}
          onDirtyChange={setDirty}
          onSaved={ev => { setEvent(ev); router.refresh() }}
          onOpenForm={openForm}
          onAddForm={startNewForm}
          canAddForm={!setupError}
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
                onShowRegistrations={() => selectTab('inschrijvingen')}
                onDeleted={() => { setDirty(false); router.replace(urlFor('formulier', null), { scroll: false }); router.refresh() }}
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
