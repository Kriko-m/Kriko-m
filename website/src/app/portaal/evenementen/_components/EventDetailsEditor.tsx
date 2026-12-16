'use client'

import { useEffect, useMemo, useState } from 'react'
import PortaalToast, { type ToastState } from '../../_components/PortaalToast'
import { SaveBar } from '../../_components/ui'
import {
  ActiviteitBasisVelden,
  ActiviteitOptieVelden,
  draftErrorText,
  draftErrors,
  draftFromEvent,
  draftPayload,
  type ActiviteitDraft,
  type UploadType,
} from '../../_components/ActiviteitVelden'
import type { CalendarEvent } from '@/lib/types'

interface Props {
  event: CalendarEvent
  onDirtyChange: (dirty: boolean) => void
  onSaved: (event: CalendarEvent) => void
}

/**
 * Tab Agenda-item: hetzelfde agenda-item als in de Agenda, met dezelfde velden (ActiviteitVelden).
 * Links de gegevens en opties, rechts de banner. De korte tekst staat op de kalender; de lange uitleg hoort in het formulier.
 */
export default function EventDetailsEditor({ event, onDirtyChange, onSaved }: Props) {
  const [saved, setSaved] = useState(() => draftFromEvent(event))
  const [draft, setDraft] = useState(saved)
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [errors, setErrors] = useState<Set<string>>(new Set())
  const [error, setError] = useState('')
  const [toast, setToast] = useState<ToastState | null>(null)

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(saved), [draft, saved])
  useEffect(() => { onDirtyChange(dirty) }, [dirty, onDirtyChange])

  function change(patch: Partial<ActiviteitDraft>) {
    setDraft(d => ({ ...d, ...patch }))
  }

  async function upload(file: File, type: UploadType) {
    setUploading(true)
    try {
      const fd = new FormData()
      fd.append('file', file)
      fd.append('type', type)
      const res = await fetch('/api/admin/upload', { method: 'POST', body: fd })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.url) { setToast({ type: 'error', text: data.error || 'Uploaden mislukt.' }); return }
      change(type === 'evenement-banner' ? { banner_image: data.url as string } : { document_url: data.url as string })
    } finally {
      setUploading(false)
    }
  }

  async function save() {
    const next = draftErrors(draft)
    setErrors(next)
    setError(draftErrorText(next))
    if (next.size > 0) return
    setSaving(true)
    try {
      const res = await fetch(`/api/admin/calendar/${event.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        // "Voor wie" blijft ongemoeid; voor de evenementen-rol dwingt de API 'groep' + is_evenement af.
        body: JSON.stringify(draftPayload(draft)),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { setError(data.error || 'Opslaan mislukt.'); return }
      const fresh = draftFromEvent(data as CalendarEvent)
      setSaved(fresh)
      setDraft(fresh)
      onSaved(data as CalendarEvent)
      setToast({ type: 'success', text: 'Agenda-item opgeslagen.' })
    } catch {
      setError('Netwerkfout bij het opslaan.')
    } finally {
      setSaving(false)
    }
  }

  function pickBanner(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (file) upload(file, 'evenement-banner')
  }

  function renderBanner() {
    return (
      <section className="p-card p-section p-evi-banner">
        <h2 className="p-section-title">Banner</h2>
        <label className={`p-evd-banner p-evi-drop${uploading ? ' is-disabled' : ''}`}>
          {draft.banner_image
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={draft.banner_image} alt="" />
            : <span className="p-muted"><i className={uploading ? 'fa-solid fa-spinner fa-spin' : 'fa-solid fa-upload'} /> Banner kiezen (liggend)</span>}
          <input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={pickBanner} disabled={uploading} />
        </label>
        {draft.banner_image && (
          <div className="p-row">
            <label className={`p-btn p-btn--secondary p-btn--sm${uploading ? ' is-disabled' : ''}`}>
              <i className={uploading ? 'fa-solid fa-spinner fa-spin' : 'fa-solid fa-upload'} /> Andere banner
              <input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={pickBanner} disabled={uploading} />
            </label>
            <button type="button" className="p-btn p-btn--danger-ghost p-btn--sm" onClick={() => change({ banner_image: '' })}>Weghalen</button>
          </div>
        )}
      </section>
    )
  }

  return (
    <>
      <div className="p-evi-grid">
        <div className="p-evi-main">
          <section className="p-card p-section">
            {error && <div className="p-alert p-alert--danger" role="alert"><i className="fa-solid fa-circle-exclamation" /><span>{error}</span></div>}
            <div className="p-form">
              <ActiviteitBasisVelden draft={draft} onChange={change} errors={errors} />
            </div>
          </section>
          <section className="p-card p-section">
            <h2 className="p-section-title">Opties en links</h2>
            <div className="p-form">
              <ActiviteitOptieVelden draft={draft} onChange={change} uploading={uploading} onUpload={upload} isEvent />
            </div>
          </section>
        </div>
        {renderBanner()}
      </div>

      <SaveBar visible={dirty} saving={saving} onSave={save} onCancel={() => { setDraft(saved); setErrors(new Set()); setError('') }} />

      <PortaalToast toast={toast} onClose={() => setToast(null)} />
    </>
  )
}
