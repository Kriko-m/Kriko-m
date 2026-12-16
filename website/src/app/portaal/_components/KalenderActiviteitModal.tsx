'use client'

import { useState } from 'react'
import Link from 'next/link'
import { CalendarEvent, AudienceTag } from '@/lib/types'
import { AUDIENCE_TAGS, AUDIENCE_NAMEN, PORTAAL_AUDIENCE_KLEUREN } from '@/lib/constants'
import ConfirmDialog from './ConfirmDialog'
import { PortaalModal } from './ui'
import {
  ActiviteitBasisVelden,
  ActiviteitOptieVelden,
  draftErrorText,
  draftErrors,
  draftFromEvent,
  draftPayload,
  type ActiviteitDraft,
  type UploadType,
} from './ActiviteitVelden'

/** De gedeelde velden (ActiviteitVelden) plus wat enkel de Agenda heeft: voor wie en "Evenement maken". */
type FormState = ActiviteitDraft & { audience: AudienceTag[]; is_evenement: boolean }

const FORM_ID = 'kalender-activiteit-form'

export default function KalenderActiviteitModal({
  canPublish,
  initialAudience = [],
  editEvent,
  defaultDate,
  onClose,
  onSaved,
  onDeleted,
  evenementMode = false,
}: {
  canPublish: boolean
  /**
   * Portaal → Evenementen: altijd een publiek evenement (tag 'groep', is_evenement).
   * "Voor wie" en "Inschrijflink" vallen weg; de banner staat vooraan.
   */
  evenementMode?: boolean
  initialAudience?: AudienceTag[]
  editEvent?: CalendarEvent
  /** Voorgevulde datum voor een nieuwe activiteit (bv. de aangeklikte dag). */
  defaultDate?: string
  onClose: () => void
  onSaved: (event: CalendarEvent, isNew: boolean) => void
  onDeleted?: (id: string) => void
}) {
  const [form, setForm] = useState<FormState>(() =>
    editEvent
      ? { ...draftFromEvent(editEvent), audience: editEvent.audience, is_evenement: editEvent.is_evenement }
      : { ...draftFromEvent(undefined, defaultDate ?? ''), audience: evenementMode ? ['groep'] : initialAudience, is_evenement: evenementMode }
  )
  const [loading, setLoading] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [flash, setFlash] = useState('')
  const [errors, setErrors] = useState<Set<string>>(new Set())
  const [confirmAction, setConfirmAction] = useState<'delete' | 'discard' | null>(null)
  const hasOptions = !!(editEvent && (editEvent.icon || editEvent.external_link_url || editEvent.document_url || editEvent.facebook_event_url || editEvent.facebook_post_url || editEvent.banner_image))

  // Momentopname bij openen: zo weten we of er niet-opgeslagen wijzigingen zijn.
  const snapshot = JSON.stringify(form)
  const [initialSnapshot] = useState(snapshot)
  const isDirty = snapshot !== initialSnapshot

  // Een evenement is altijd publiek (enkel tag 'groep'); aanvinken kan enkel wie mag publiceren.
  const isEvent = evenementMode || form.is_evenement

  const selectableTags: AudienceTag[] = canPublish ? [...AUDIENCE_TAGS] : AUDIENCE_TAGS.filter(t => t !== 'groep' && t !== 'grl')

  function change(patch: Partial<FormState>) {
    setForm(p => ({ ...p, ...patch }))
  }

  function toggleAudience(tag: AudienceTag) {
    setForm(p => ({ ...p, audience: p.audience.includes(tag) ? p.audience.filter(a => a !== tag) : [...p.audience, tag] }))
  }

  async function upload(file: File, type: UploadType) {
    setUploading(true)
    try {
      const fd = new FormData()
      fd.append('file', file)
      fd.append('type', type)
      const res = await fetch('/api/admin/upload', { method: 'POST', body: fd })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.url) { setFlash(data.error || 'Fout bij het uploaden van het bestand.'); return }
      change(type === 'evenement-banner' ? { banner_image: data.url as string } : { document_url: data.url as string })
    } finally {
      setUploading(false)
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const next = draftErrors(form)
    if (!isEvent && form.audience.length === 0) next.add('audience')
    setErrors(next)
    if (next.size > 0) return

    setLoading(true)
    setFlash('')
    const payload = {
      ...draftPayload(form),
      audience: isEvent ? ['groep'] : form.audience,
      is_evenement: isEvent,
    }
    const isNew = !editEvent
    try {
      const res = await fetch(editEvent ? `/api/admin/calendar/${editEvent.id}` : '/api/admin/calendar', {
        method: editEvent ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      if (res.ok) onSaved(await res.json(), isNew)
      else setFlash((await res.json().catch(() => ({}))).error || 'Fout bij het opslaan.')
    } catch {
      setFlash('Netwerkfout bij het opslaan.')
    } finally {
      setLoading(false)
    }
  }

  async function handleDelete() {
    if (!editEvent) return
    setConfirmAction(null)
    setLoading(true)
    try {
      const res = await fetch(`/api/admin/calendar/${editEvent.id}`, { method: 'DELETE' })
      if (res.ok) onDeleted?.(editEvent.id)
      else setFlash((await res.json().catch(() => ({}))).error || 'Fout bij het verwijderen.')
    } catch {
      setFlash('Netwerkfout bij het verwijderen.')
    } finally {
      setLoading(false)
    }
  }

  // Sluiten (×, Escape, klik ernaast): met wijzigingen eerst vragen.
  function requestClose() {
    if (confirmAction) return
    if (isDirty) setConfirmAction('discard')
    else onClose()
  }

  function renderBanner(label: string) {
    return (
      <div className="p-field">
        <span className="p-field-label">{label}</span>
        <div className="p-row">
          {form.banner_image && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={form.banner_image} alt="" className="p-evt-banner-thumb" />
          )}
          <label className={`p-btn p-btn--secondary p-btn--sm${uploading ? ' is-disabled' : ''}`}>
            <i className={uploading ? 'fa-solid fa-spinner fa-spin' : 'fa-solid fa-upload'} /> {form.banner_image ? 'Vervangen' : 'Kiezen'}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              hidden
              disabled={uploading}
              onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) upload(f, 'evenement-banner') }}
            />
          </label>
          {form.banner_image && (
            <button type="button" className="p-btn p-btn--danger-ghost p-btn--sm" onClick={() => change({ banner_image: '' })}>Weghalen</button>
          )}
        </div>
      </div>
    )
  }

  const errorText = draftErrorText(errors, isEvent ? '' : ' en voor wie')

  return (
    <>
      <PortaalModal
        title={isEvent ? (editEvent ? 'Evenement bewerken' : 'Nieuw evenement') : (editEvent ? 'Activiteit bewerken' : 'Nieuwe activiteit')}
        onClose={requestClose}
        size="lg"
        footer={
          <>
            {editEvent && (
              <button type="button" className="p-btn p-btn--danger-ghost" onClick={() => setConfirmAction('delete')} disabled={loading}>
                <i className="fa-solid fa-trash-can" /> Verwijderen
              </button>
            )}
            {!evenementMode && editEvent?.is_evenement && (
              <Link href={`/portaal/evenementen/${editEvent.id}`} className="p-btn p-btn--ghost">
                <i className="fa-solid fa-star" /> Open in Evenementen
              </Link>
            )}
            <span className="p-modal-foot-spacer" />
            <button type="button" className="p-btn p-btn--ghost" onClick={requestClose}>Annuleren</button>
            <button type="submit" form={FORM_ID} className="p-btn p-btn--primary" disabled={loading || uploading}>
              {loading ? 'Bezig…' : 'Opslaan'}
            </button>
          </>
        }
      >
        {(flash || errorText) && (
          <div role="alert" className="p-alert p-alert--danger">
            <i className="fa-solid fa-circle-exclamation" />
            <span>{flash || errorText}</span>
          </div>
        )}

        <form id={FORM_ID} onSubmit={handleSubmit} className="p-form">
          {!evenementMode && canPublish && (
            <div className="p-switch-row p-evt-switch">
              <span className="p-switch-icon"><i className="fa-solid fa-star" /></span>
              <div className="p-switch-text">
                <strong>Evenement maken</strong>
                <span className="p-muted">Publiek, verschijnt ook bij Evenementen</span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={form.is_evenement}
                aria-label="Evenement maken"
                className="p-switch"
                onClick={() => setForm(p => ({ ...p, is_evenement: !p.is_evenement, audience: !p.is_evenement ? ['groep'] : p.audience }))}
              >
                <span />
              </button>
            </div>
          )}

          {!isEvent && <div className="p-field">
            <span className="p-field-label">Voor wie? *</span>
            <div className="p-chips" style={errors.has('audience') ? { outline: '2px solid var(--p-danger)', outlineOffset: 4, borderRadius: 8 } : undefined}>
              {selectableTags.map(tag => {
                const on = form.audience.includes(tag)
                return (
                  <button key={tag} type="button" className={`p-chip${on ? ' is-active' : ''}`} aria-pressed={on} onClick={() => toggleAudience(tag)}>
                    <span className="p-chip-dot" style={{ ['--chip-color' as string]: PORTAAL_AUDIENCE_KLEUREN[tag] }} />
                    {AUDIENCE_NAMEN[tag]}
                  </button>
                )
              })}
            </div>
          </div>}

          <ActiviteitBasisVelden draft={form} onChange={change} errors={errors} />

          {isEvent && renderBanner('Banner')}

          <details className="p-details" open={hasOptions}>
            <summary>Opties en links</summary>
            <div className="p-form">
              <ActiviteitOptieVelden draft={form} onChange={change} uploading={uploading} onUpload={upload} isEvent={isEvent} />
              {!isEvent && canPublish && form.audience.includes('groep') && renderBanner('Coverfoto voor de publieke kalender')}
            </div>
          </details>
        </form>
      </PortaalModal>

      {confirmAction === 'delete' && editEvent && (
        <ConfirmDialog
          title="Activiteit verwijderen"
          message={`Wil je "${editEvent.title}" definitief verwijderen? Dit kan niet ongedaan gemaakt worden.`}
          confirmLabel="Verwijderen"
          onConfirm={handleDelete}
          onCancel={() => setConfirmAction(null)}
        />
      )}
      {confirmAction === 'discard' && (
        <ConfirmDialog
          title="Wijzigingen niet opgeslagen"
          message="Je hebt wijzigingen die nog niet opgeslagen zijn. Wil je het venster sluiten zonder op te slaan?"
          confirmLabel="Sluiten zonder opslaan"
          cancelLabel="Verder bewerken"
          onConfirm={() => { setConfirmAction(null); onClose() }}
          onCancel={() => setConfirmAction(null)}
        />
      )}
    </>
  )
}
