'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import ConfirmDialog from '../../_components/ConfirmDialog'
import PortaalToast, { type ToastState } from '../../_components/PortaalToast'
import { EmptyState, PopoverMenu, PortaalModal, Tabs, TopbarActions, TopbarCrumbs } from '../../_components/ui'
import EventDetailsEditor from '../_components/EventDetailsEditor'
import FormBuilder from '../_components/FormBuilder'
import RegistrationsPanel from '../_components/RegistrationsPanel'
import type { CalendarEvent } from '@/lib/types'
import { isFormOpen, type EventForm, type EventRegistration } from '@/lib/evenementen'

export type EvenementTab = 'info' | 'formulier' | 'inschrijvingen'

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

type Dot = 'concept' | 'open' | 'deadline' | 'gesloten'

function dotOf(f: EventForm): Dot {
  if (f.status === 'open') return isFormOpen(f) ? 'open' : 'deadline'
  return f.status
}

/** Tab-id van een formulier in de tabbalk. */
const formTab = (id: string) => `f:${id}`

/**
 * Eén pagina per evenement. Tabbalk: Info · elk formulier apart · + · Inschrijvingen.
 * Welk formulier gekozen is, zit in de URL (?formulier=…).
 */
export default function EvenementClient({
  event: initialEvent, forms, copySources, counts, selectedFormId, registrations, sheetToken, initialTab, siteUrl, setupError,
}: Props) {
  const router = useRouter()
  const [event, setEvent] = useState(initialEvent)
  const [tab, setTab] = useState<EvenementTab>(forms.length === 0 && initialTab !== 'info' ? 'info' : initialTab)
  const [dirty, setDirty] = useState(false)
  const [pending, setPending] = useState<(() => void) | null>(null)
  const [newFormOpen, setNewFormOpen] = useState(false)
  const [copyFrom, setCopyFrom] = useState('')
  const [creating, setCreating] = useState(false)
  const [toast, setToast] = useState<ToastState | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const selected = forms.find(f => f.id === selectedFormId) ?? null

  function urlFor(t: EvenementTab, formId: string | null) {
    return `/portaal/evenementen/${event.id}?tab=${t}${formId && t !== 'info' ? `&formulier=${formId}` : ''}`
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

  function onTabChange(id: string) {
    if (id === 'new') startNewForm()
    else if (id.startsWith('f:')) openForm(id.slice(2), 'formulier')
    else selectTab(id as EvenementTab)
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
    if (setupError) return
    guard(() => { setCopyFrom(''); setNewFormOpen(true) })
  }

  /** Inschrijvingen bij meer dan één formulier: kiezen van welk formulier je de antwoorden ziet. */
  function renderFormPicker() {
    if (forms.length < 2) return null
    return (
      <div className="p-chips p-evd-picker" role="group" aria-label="Formulier kiezen">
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
      </div>
    )
  }

  const totalCount = forms.reduce((s, f) => s + (counts[f.id] ?? 0), 0)
  const tabValue = tab === 'formulier' && selected ? formTab(selected.id) : tab

  return (
    <div className="p-page">
      <TopbarCrumbs crumbs={[{ label: 'Evenementen', href: '/portaal/evenementen' }, { label: event.title }]} />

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

      {setupError && (
        <div className="p-alert p-alert--warning" role="alert">
          <i className="fa-solid fa-triangle-exclamation" />
          <span>{setupError}</span>
        </div>
      )}

      <div className="p-evd-tabs">
        <Tabs<string>
          value={tabValue}
          onChange={onTabChange}
          label="Onderdelen van het evenement"
          tabs={[
            { id: 'info', label: 'Info', icon: 'fa-solid fa-circle-info' },
            ...forms.map(f => ({
              id: formTab(f.id),
              label: <><span className={`p-evd-dot p-evd-dot--${dotOf(f)}`} aria-hidden="true" />{forms.length > 1 ? f.title : 'Formulier'}</>,
            })),
            { id: 'new', label: forms.length === 0 ? 'Formulier' : <span className="p-sr-only">Nieuw formulier</span>, icon: 'fa-solid fa-plus' },
            ...(forms.length > 0 ? [{ id: 'inschrijvingen', label: 'Inschrijvingen', icon: 'fa-solid fa-list-check', count: totalCount }] : []),
          ]}
        />
      </div>

      {tab === 'info' && (
        <EventDetailsEditor
          event={event}
          onDirtyChange={setDirty}
          onSaved={ev => { setEvent(ev); router.refresh() }}
        />
      )}

      {tab === 'formulier' && selected && (
        <FormBuilder
          key={selected.id}
          initialForm={selected}
          event={event}
          registrationCount={counts[selected.id] ?? 0}
          siteUrl={siteUrl}
          onDirtyChange={setDirty}
          onDeleted={() => { setDirty(false); router.replace(urlFor('info', null), { scroll: false }); setTab('info'); router.refresh() }}
        />
      )}

      {tab === 'inschrijvingen' && (
        <>
          {renderFormPicker()}
          {selected && (
            <RegistrationsPanel
              key={selected.id}
              form={selected}
              initialRegistrations={registrations}
              initialSheetToken={sheetToken}
              siteUrl={siteUrl}
            />
          )}
        </>
      )}

      {tab !== 'info' && !selected && (
        <EmptyState
          icon="fa-solid fa-file-pen"
          title="Nog geen formulier"
          action={<button type="button" className="p-btn p-btn--primary" onClick={startNewForm} disabled={Boolean(setupError)}><i className="fa-solid fa-plus" /> Formulier maken</button>}
        />
      )}

      {newFormOpen && (
        <PortaalModal
          title="Nieuw formulier"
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
          <label className="p-field">
            <span className="p-field-label">Beginnen van</span>
            <select className="p-input" value={copyFrom} onChange={e => setCopyFrom(e.target.value)}>
              <option value="">Leeg formulier</option>
              {copySources.map(f => <option key={f.id} value={f.id}>Kopie van: {f.title}</option>)}
            </select>
          </label>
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
