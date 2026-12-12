'use client'

import { useEffect, useMemo, useState } from 'react'
import PortaalToast, { type ToastState } from '../../_components/PortaalToast'
import { SaveBar } from '../../_components/ui'
import type { CalendarEvent } from '@/lib/types'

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
 * Tab Info: de agenda-rij van het evenement rechtstreeks bewerken (dezelfde rij als in de Agenda).
 * De korte tekst staat op de kalender; de lange uitleg hoort in het formulier.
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

  function renderDetails() {
    return (
      <div className="p-evi-grid">
        <section className="p-card p-section">
          <div>
            <h2 className="p-section-title"><i className="fa-regular fa-calendar" /> Wanneer en waar</h2>
            <p className="p-section-sub">Hetzelfde item als in de Agenda en op de publieke kalender: wat je hier aanpast, staat ook daar.</p>
          </div>
          {error && <div className="p-alert p-alert--danger" role="alert"><i className="fa-solid fa-circle-exclamation" /><span>{error}</span></div>}
          <div className="p-form">
            <label className="p-field">
              <span className="p-field-label">Naam van het evenement *</span>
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
              <span className="p-field-label">Korte tekst voor de kalender</span>
              <textarea className="p-input" rows={4} maxLength={4000} value={draft.description} onChange={e => set('description', e.target.value)} placeholder="bv. Onze jaarlijkse BBQ met Kubb-toernooi en DJ's. Iedereen welkom!" />
              <span className="p-field-hint">
                <i className="fa-regular fa-calendar" /> Staat bij het evenement op de kalender. Hou het kort: een paar zinnen.
                Het menu, de planning en het thema schrijf je bij <strong>Formulier → Uitleg op de inschrijfpagina</strong>.
              </span>
            </label>
            <label className="p-field">
              <span className="p-field-label">Facebook-evenement (optioneel)</span>
              <input className="p-input" type="url" value={draft.facebook_event_url} onChange={e => set('facebook_event_url', e.target.value)} placeholder="https://www.facebook.com/events/…" />
            </label>
          </div>
        </section>

        <section className="p-card p-section">
          <div>
            <h2 className="p-section-title"><i className="fa-regular fa-image" /> Banner</h2>
            <p className="p-section-sub">Bovenaan de inschrijfpagina en bij het evenement op de kalender. Liefst liggend (bv. 1600 × 600).</p>
          </div>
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
