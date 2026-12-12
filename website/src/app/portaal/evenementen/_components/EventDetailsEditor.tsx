'use client'

import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import ConfirmDialog from '../../_components/ConfirmDialog'
import PortaalToast, { type ToastState } from '../../_components/PortaalToast'
import { PopoverMenu, SaveBar, TopbarActions } from '../../_components/ui'
import FormStatusBadge from './FormStatusBadge'
import type { CalendarEvent } from '@/lib/types'
import { formatDayLong, type EventForm } from '@/lib/evenementen'

type Tab = 'algemeen' | 'formulier' | 'inschrijvingen'

interface Props {
  event: CalendarEvent
  forms: EventForm[]
  counts: Record<string, number>
  siteUrl: string
  canAddForm: boolean
  onDirtyChange: (dirty: boolean) => void
  onSaved: (event: CalendarEvent) => void
  onOpenForm: (formId: string, tab: Tab) => void
  onAddForm: () => void
}

interface Draft {
  title: string
  date: string
  multiDay: boolean
  datum_tot: string
  timeStart: string
  timeEnd: string
  location: string
  description: string
  banner_image: string
  facebook_event_url: string
}

function draftOf(e: CalendarEvent): Draft {
  const [timeStart = '', timeEnd = ''] = (e.time ?? '').split(/\s*[-–]\s*/)
  return {
    title: e.title, date: e.date, multiDay: Boolean(e.datum_tot), datum_tot: e.datum_tot ?? '',
    timeStart: timeStart.trim(), timeEnd: timeEnd.trim(), location: e.location ?? '', description: e.description ?? '',
    banner_image: e.banner_image ?? '', facebook_event_url: e.facebook_event_url ?? '',
  }
}

/**
 * Tab Algemeen: de agenda-rij van het evenement rechtstreeks bewerken (dezelfde rij als in de Agenda)
 * plus een overzicht van de formulieren.
 */
export default function EventDetailsEditor({ event, forms, counts, siteUrl, canAddForm, onDirtyChange, onSaved, onOpenForm, onAddForm }: Props) {
  const router = useRouter()
  const [saved, setSaved] = useState(() => draftOf(event))
  const [draft, setDraft] = useState(saved)
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [toast, setToast] = useState<ToastState | null>(null)

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(saved), [draft, saved])
  useEffect(() => { onDirtyChange(dirty) }, [dirty, onDirtyChange])

  function set<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft(d => ({ ...d, [key]: value }))
  }

  async function uploadBanner(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setUploading(true)
    try {
      const fd = new FormData()
      fd.append('file', file)
      fd.append('type', 'evenement-banner')
      const res = await fetch('/api/admin/upload', { method: 'POST', body: fd })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.url) { setToast({ type: 'error', text: data.error || 'Uploaden mislukt.' }); return }
      set('banner_image', data.url as string)
    } finally {
      setUploading(false)
    }
  }

  async function save() {
    setError('')
    if (!draft.title.trim() || !draft.date) { setError('Titel en datum zijn verplicht.'); return }
    if (draft.multiDay && draft.datum_tot && draft.datum_tot < draft.date) { setError('De einddatum mag niet vóór de startdatum liggen.'); return }
    setSaving(true)
    try {
      const res = await fetch(`/api/admin/calendar/${event.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: draft.title.trim(),
          date: draft.date,
          datum_tot: draft.multiDay && draft.datum_tot ? draft.datum_tot : null,
          time: [draft.timeStart, draft.timeEnd].filter(Boolean).join(' - '),
          location: draft.location.trim(),
          description: draft.description.trim(),
          banner_image: draft.banner_image,
          facebook_event_url: draft.facebook_event_url.trim(),
          // "Voor wie" blijft ongemoeid; voor de evenementen-rol dwingt de API 'groep' + is_evenement af.
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { setError(data.error || 'Opslaan mislukt.'); return }
      const next = draftOf(data as CalendarEvent)
      setSaved(next)
      setDraft(next)
      onSaved(data as CalendarEvent)
      setToast({ type: 'success', text: 'Evenement opgeslagen.' })
    } catch {
      setError('Netwerkfout bij het opslaan.')
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete() {
    setConfirmDelete(false)
    const res = await fetch(`/api/admin/calendar/${event.id}`, { method: 'DELETE' })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) { setToast({ type: 'error', text: data.error || 'Verwijderen mislukt.' }); return }
    onDirtyChange(false)
    router.push('/portaal/evenementen')
  }

  async function copyLink(form: EventForm) {
    try {
      await navigator.clipboard.writeText(`${siteUrl}/evenementen/${form.slug}`)
      setToast({ type: 'success', text: 'Link gekopieerd.' })
    } catch {
      setToast({ type: 'error', text: 'Kopiëren lukte niet.' })
    }
  }

  function renderForms() {
    return (
      <section className="p-card p-section">
        <div className="p-section-head">
          <div>
            <h2 className="p-section-title"><i className="fa-solid fa-file-pen" /> Inschrijfformulieren</h2>
            <p className="p-section-sub">Een open formulier verschijnt vanzelf als knop &quot;Inschrijven&quot; bij het evenement op de kalender en heeft een eigen link.</p>
          </div>
        </div>
        {forms.length === 0 ? (
          <p className="p-muted">Nog geen formulier.</p>
        ) : (
          <ul className="p-ev-forms">
            {forms.map(f => (
              <li key={f.id} className="p-ev-form">
                <div className="p-ev-form-main">
                  <strong className="p-truncate">{f.title}</strong>
                  <span className="p-row p-ev-form-meta">
                    <FormStatusBadge form={f} />
                    {f.closes_on && <span className="p-muted">t/m {formatDayLong(f.closes_on)}</span>}
                  </span>
                </div>
                <div className="p-ev-form-actions">
                  <button type="button" className="p-btn p-btn--secondary p-btn--sm" onClick={() => onOpenForm(f.id, 'inschrijvingen')}>
                    <i className="fa-solid fa-list-check" /> Inschrijvingen <span className="p-tab-count">{counts[f.id] ?? 0}</span>
                  </button>
                  <button type="button" className="p-btn p-btn--ghost p-btn--sm" onClick={() => onOpenForm(f.id, 'formulier')}>
                    <i className="fa-solid fa-sliders" /> Formulier
                  </button>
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
        <div>
          <button type="button" className={`p-btn p-btn--sm ${forms.length ? 'p-btn--ghost' : 'p-btn--primary'}`} onClick={onAddForm} disabled={!canAddForm}>
            <i className="fa-solid fa-plus" /> {forms.length ? 'Nog een formulier (bv. Kubb-toernooi)' : 'Inschrijfformulier maken'}
          </button>
        </div>
      </section>
    )
  }

  function renderDetails() {
    return (
      <section className="p-card p-section">
        <div>
          <h2 className="p-section-title"><i className="fa-regular fa-calendar" /> Evenement</h2>
          <p className="p-section-sub">Dit is hetzelfde item als in de Agenda en op de publieke kalender: wat je hier aanpast, staat ook daar.</p>
        </div>
        {error && <div className="p-alert p-alert--danger" role="alert"><i className="fa-solid fa-circle-exclamation" /><span>{error}</span></div>}
        <div className="p-form">
          <label className="p-field">
            <span className="p-field-label">Titel *</span>
            <input className="p-input" value={draft.title} maxLength={120} onChange={e => set('title', e.target.value)} />
          </label>
          <div className="p-form-row">
            <label className="p-field">
              <span className="p-field-label">Datum *</span>
              <input className="p-input" type="date" value={draft.date} onChange={e => set('date', e.target.value)} />
            </label>
            {draft.multiDay && (
              <label className="p-field">
                <span className="p-field-label">Tot en met</span>
                <input className="p-input" type="date" value={draft.datum_tot} min={draft.date} onChange={e => set('datum_tot', e.target.value)} />
              </label>
            )}
            <label className="p-field">
              <span className="p-field-label">Van</span>
              <input className="p-input" type="time" value={draft.timeStart} onChange={e => set('timeStart', e.target.value)} />
            </label>
            <label className="p-field">
              <span className="p-field-label">Tot</span>
              <input className="p-input" type="time" value={draft.timeEnd} onChange={e => set('timeEnd', e.target.value)} />
            </label>
          </div>
          <label className="p-check">
            <input type="checkbox" checked={draft.multiDay} onChange={e => set('multiDay', e.target.checked)} />
            Meerdere dagen
          </label>
          <label className="p-field">
            <span className="p-field-label">Locatie</span>
            <input className="p-input" value={draft.location} maxLength={200} onChange={e => set('location', e.target.value)} placeholder="bv. VP-Plein" />
          </label>
          <label className="p-field">
            <span className="p-field-label">Omschrijving</span>
            <textarea className="p-input" rows={6} maxLength={4000} value={draft.description} onChange={e => set('description', e.target.value)} placeholder="Wat staat er op het programma? Staat in de kalender en op de inschrijfpagina als het formulier geen eigen uitleg heeft." />
          </label>
          <div className="p-field">
            <span className="p-field-label">Banner</span>
            <div className="p-evd-banner">
              {draft.banner_image
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={draft.banner_image} alt="" />
                : <span className="p-muted"><i className="fa-regular fa-image" /> Nog geen banner</span>}
            </div>
            <div className="p-row">
              <label className={`p-btn p-btn--secondary p-btn--sm${uploading ? ' is-disabled' : ''}`}>
                <i className={uploading ? 'fa-solid fa-spinner fa-spin' : 'fa-solid fa-upload'} /> {draft.banner_image ? 'Andere banner' : 'Banner kiezen'}
                <input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={uploadBanner} disabled={uploading} />
              </label>
              {draft.banner_image && (
                <button type="button" className="p-btn p-btn--danger-ghost p-btn--sm" onClick={() => set('banner_image', '')}>Weghalen</button>
              )}
            </div>
            <span className="p-field-hint">Bovenaan de inschrijfpagina en bij het evenement op de kalender. Liefst liggend (bv. 1600 × 600).</span>
          </div>
          <label className="p-field">
            <span className="p-field-label">Facebook-evenement (optioneel)</span>
            <input className="p-input" type="url" value={draft.facebook_event_url} onChange={e => set('facebook_event_url', e.target.value)} placeholder="https://www.facebook.com/events/…" />
          </label>
        </div>
      </section>
    )
  }

  return (
    <>
      <TopbarActions>
        <PopoverMenu>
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

      {renderForms()}
      {renderDetails()}

      <SaveBar visible={dirty} saving={saving} onSave={save} onCancel={() => { setDraft(saved); setError('') }} />

      {confirmDelete && (
        <ConfirmDialog
          title="Evenement verwijderen"
          message={`Wil je "${event.title}" verwijderen? Het verdwijnt ook uit de Agenda en de publieke kalender.`}
          confirmLabel="Verwijderen"
          danger
          onConfirm={handleDelete}
          onCancel={() => setConfirmDelete(false)}
        />
      )}

      <PortaalToast toast={toast} onClose={() => setToast(null)} />
    </>
  )
}
