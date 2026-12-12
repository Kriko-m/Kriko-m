'use client'

import { useEffect, useMemo, useState } from 'react'
import PortaalToast, { type ToastState } from '../../_components/PortaalToast'
import { SaveBar } from '../../_components/ui'
import type { CalendarEvent } from '@/lib/types'
import { PRESET_EVENT_ICONS } from '@/lib/calendar'

interface Props {
  event: CalendarEvent
  onDirtyChange: (dirty: boolean) => void
  onSaved: (event: CalendarEvent) => void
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
  icon: string
  document_url: string
}

function draftOf(e: CalendarEvent): Draft {
  const [timeStart = '', timeEnd = ''] = (e.time ?? '').split(/\s*[-–]\s*/)
  return {
    title: e.title, date: e.date, multiDay: Boolean(e.datum_tot), datum_tot: e.datum_tot ?? '',
    timeStart: timeStart.trim(), timeEnd: timeEnd.trim(), location: e.location ?? '', description: e.description ?? '',
    banner_image: e.banner_image ?? '', facebook_event_url: e.facebook_event_url ?? '',
    icon: e.icon ?? '', document_url: e.document_url ?? '',
  }
}

/**
 * Tab Info: de agenda-rij van het evenement rechtstreeks bewerken (dezelfde rij als in de Agenda).
 * Links de gegevens, rechts de banner. De korte tekst staat op de kalender; de lange uitleg hoort in het formulier.
 */
export default function EventDetailsEditor({ event, onDirtyChange, onSaved }: Props) {
  const [saved, setSaved] = useState(() => draftOf(event))
  const [draft, setDraft] = useState(saved)
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')
  const [toast, setToast] = useState<ToastState | null>(null)

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(saved), [draft, saved])
  useEffect(() => { onDirtyChange(dirty) }, [dirty, onDirtyChange])

  function set<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft(d => ({ ...d, [key]: value }))
  }

  async function upload(e: React.ChangeEvent<HTMLInputElement>, type: 'evenement-banner' | 'evenement-document') {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setUploading(true)
    try {
      const fd = new FormData()
      fd.append('file', file)
      fd.append('type', type)
      const res = await fetch('/api/admin/upload', { method: 'POST', body: fd })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.url) { setToast({ type: 'error', text: data.error || 'Uploaden mislukt.' }); return }
      set(type === 'evenement-banner' ? 'banner_image' : 'document_url', data.url as string)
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
          icon: draft.icon || null,
          document_url: draft.document_url,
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

  function renderDetails() {
    return (
      <div className="p-evi-grid">
        <section className="p-card p-section">
          {error && <div className="p-alert p-alert--danger" role="alert"><i className="fa-solid fa-circle-exclamation" /><span>{error}</span></div>}
          <div className="p-form">
            <label className="p-field">
              <span className="p-field-label">Naam *</span>
              <input className="p-input" value={draft.title} maxLength={120} onChange={e => set('title', e.target.value)} />
            </label>
            <div className="p-form-row">
              <label className="p-field">
                <span className="p-field-label">{draft.multiDay ? 'Van *' : 'Datum *'}</span>
                <input className="p-input" type="date" value={draft.date} onChange={e => set('date', e.target.value)} />
              </label>
              {draft.multiDay && (
                <label className="p-field">
                  <span className="p-field-label">Tot en met</span>
                  <input className="p-input" type="date" value={draft.datum_tot} min={draft.date} onChange={e => set('datum_tot', e.target.value)} />
                </label>
              )}
            </div>
            <label className="p-check">
              <input type="checkbox" checked={draft.multiDay} onChange={e => set('multiDay', e.target.checked)} />
              Meerdere dagen
            </label>
            <div className="p-form-row">
              <label className="p-field">
                <span className="p-field-label">Van (uur)</span>
                <input className="p-input" type="time" value={draft.timeStart} onChange={e => set('timeStart', e.target.value)} />
              </label>
              <label className="p-field">
                <span className="p-field-label">Tot (uur)</span>
                <input className="p-input" type="time" value={draft.timeEnd} onChange={e => set('timeEnd', e.target.value)} />
              </label>
            </div>
            <label className="p-field">
              <span className="p-field-label">Locatie</span>
              <input className="p-input" value={draft.location} maxLength={200} onChange={e => set('location', e.target.value)} placeholder="bv. Scoutslokaal" />
            </label>
            <label className="p-field">
              <span className="p-field-label">Omschrijving</span>
              <textarea className="p-input" rows={4} maxLength={4000} value={draft.description} onChange={e => set('description', e.target.value)} placeholder="Korte tekst voor de kalender (het menu en de planning horen in het formulier)" />
            </label>
            <div className="p-field">
              <span className="p-field-label">Icoon</span>
              <div className="p-icon-picker">
                {PRESET_EVENT_ICONS.map(ic => {
                  const on = draft.icon === ic.id
                  return (
                    <button key={ic.id} type="button" title={ic.label} aria-label={ic.label} aria-pressed={on}
                      className={on ? 'is-active' : ''} onClick={() => set('icon', on ? '' : ic.id)}>
                      <i className={`fa-solid ${ic.id}`} />
                    </button>
                  )
                })}
              </div>
            </div>
            <div className="p-form-row">
              <label className="p-field">
                <span className="p-field-label">Facebook-evenement</span>
                <input className="p-input" type="url" value={draft.facebook_event_url} onChange={e => set('facebook_event_url', e.target.value)} placeholder="https://www.facebook.com/events/…" />
              </label>
              <div className="p-field">
                <span className="p-field-label">Uitnodiging (PDF of foto)</span>
                <div className="p-row">
                  {draft.document_url && (
                    <a href={draft.document_url} target="_blank" rel="noopener noreferrer" className="p-btn p-btn--ghost p-btn--sm"><i className="fa-solid fa-file-lines" /> Bekijken</a>
                  )}
                  <label className={`p-btn p-btn--secondary p-btn--sm${uploading ? ' is-disabled' : ''}`}>
                    <i className="fa-solid fa-upload" /> {draft.document_url ? 'Vervangen' : 'Kiezen'}
                    <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" hidden onChange={e => upload(e, 'evenement-document')} disabled={uploading} />
                  </label>
                  {draft.document_url && (
                    <button type="button" className="p-btn p-btn--danger-ghost p-btn--sm" onClick={() => set('document_url', '')}>Weghalen</button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="p-card p-section p-evi-banner">
          <h2 className="p-section-title">Banner</h2>
          <label className={`p-evd-banner p-evi-drop${uploading ? ' is-disabled' : ''}`}>
            {draft.banner_image
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={draft.banner_image} alt="" />
              : <span className="p-muted"><i className={uploading ? 'fa-solid fa-spinner fa-spin' : 'fa-solid fa-upload'} /> Banner kiezen (liggend)</span>}
            <input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={e => upload(e, 'evenement-banner')} disabled={uploading} />
          </label>
          {draft.banner_image && (
            <div className="p-row">
              <label className={`p-btn p-btn--secondary p-btn--sm${uploading ? ' is-disabled' : ''}`}>
                <i className={uploading ? 'fa-solid fa-spinner fa-spin' : 'fa-solid fa-upload'} /> Andere banner
                <input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={e => upload(e, 'evenement-banner')} disabled={uploading} />
              </label>
              <button type="button" className="p-btn p-btn--danger-ghost p-btn--sm" onClick={() => set('banner_image', '')}>Weghalen</button>
            </div>
          )}
        </section>
      </div>
    )
  }

  return (
    <>
      {renderDetails()}

      <SaveBar visible={dirty} saving={saving} onSave={save} onCancel={() => { setDraft(saved); setError('') }} />

      <PortaalToast toast={toast} onClose={() => setToast(null)} />
    </>
  )
}
