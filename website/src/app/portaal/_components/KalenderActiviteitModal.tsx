'use client'

import { useState } from 'react'
import Link from 'next/link'
import { CalendarEvent, AudienceTag } from '@/lib/types'
import { AUDIENCE_TAGS, AUDIENCE_NAMEN, PORTAAL_AUDIENCE_KLEUREN } from '@/lib/constants'
import { PRESET_EVENT_ICONS } from '@/lib/calendar'
import ConfirmDialog from './ConfirmDialog'
import { PortaalModal } from './ui'

type FormState = {
  title: string; date: string; datum_tot: string; timeStart: string; timeEnd: string
  location: string; description: string; audience: AudienceTag[]
  is_evenement: boolean; banner_image: string; icon: string
  facebook_event_url: string; facebook_post_url: string; external_link_url: string; document_url: string
}

function parseTime(time: string) {
  const parts = time.split(/\s*[-–]\s*/)
  return { timeStart: parts[0]?.trim() ?? '', timeEnd: parts[1]?.trim() ?? '' }
}

function emptyForm(preAudience: AudienceTag[], date = ''): FormState {
  return {
    title: '', date, datum_tot: '', timeStart: '', timeEnd: '',
    location: '', description: '', audience: preAudience,
    is_evenement: false, banner_image: '', icon: '',
    facebook_event_url: '', facebook_post_url: '', external_link_url: '', document_url: '',
  }
}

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
      ? {
          title: editEvent.title, date: editEvent.date, datum_tot: editEvent.datum_tot ?? '',
          location: editEvent.location, description: editEvent.description, audience: editEvent.audience,
          is_evenement: editEvent.is_evenement, banner_image: editEvent.banner_image ?? '', icon: editEvent.icon ?? '',
          facebook_event_url: editEvent.facebook_event_url ?? '', facebook_post_url: editEvent.facebook_post_url ?? '',
          external_link_url: editEvent.external_link_url ?? '', document_url: editEvent.document_url ?? '',
          ...parseTime(editEvent.time),
        }
      : evenementMode
        ? { ...emptyForm(['groep'], defaultDate ?? ''), is_evenement: true }
        : emptyForm(initialAudience, defaultDate ?? '')
  )
  const [loading, setLoading] = useState(false)
  const [flash, setFlash] = useState('')
  const [errors, setErrors] = useState<Set<string>>(new Set())
  const [facebookLinkOpen, setFacebookLinkOpen] = useState(!!(editEvent?.facebook_event_url || editEvent?.facebook_post_url))
  const [externalLinkOpen, setExternalLinkOpen] = useState(!!editEvent?.external_link_url)
  const [documentOpen, setDocumentOpen] = useState(!!editEvent?.document_url)
  const [isMeerdaags, setIsMeerdaags] = useState(!!editEvent?.datum_tot)
  const [confirmAction, setConfirmAction] = useState<'delete' | 'discard' | null>(null)
  const hasOptions = !!(editEvent && (editEvent.icon || editEvent.external_link_url || editEvent.document_url || editEvent.facebook_event_url || editEvent.facebook_post_url || editEvent.banner_image))

  // Momentopname bij openen: zo weten we of er niet-opgeslagen wijzigingen zijn.
  const snapshot = JSON.stringify({ form, isMeerdaags, facebookLinkOpen, externalLinkOpen, documentOpen })
  const [initialSnapshot] = useState(snapshot)
  const isDirty = snapshot !== initialSnapshot

  // Een evenement is altijd publiek (enkel tag 'groep'); aanvinken kan enkel wie mag publiceren.
  const isEvent = evenementMode || form.is_evenement

  const selectableTags: AudienceTag[] = canPublish ? [...AUDIENCE_TAGS] : AUDIENCE_TAGS.filter(t => t !== 'groep' && t !== 'grl')

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm(p => ({ ...p, [key]: value }))
  }

  function toggleAudience(tag: AudienceTag) {
    setForm(p => ({ ...p, audience: p.audience.includes(tag) ? p.audience.filter(a => a !== tag) : [...p.audience, tag] }))
  }

  async function uploadMedia(file: File, type: 'evenement-banner' | 'evenement-document'): Promise<string | null> {
    const fd = new FormData()
    fd.append('file', file)
    fd.append('type', type)
    const res = await fetch('/api/admin/upload', { method: 'POST', body: fd })
    if (!res.ok) { setFlash('Fout bij het uploaden van het bestand.'); return null }
    return ((await res.json()).url) as string
  }

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>, type: 'evenement-banner' | 'evenement-document') {
    const file = e.target.files?.[0]
    if (!file) return
    setLoading(true)
    const url = await uploadMedia(file, type)
    if (url) set(type === 'evenement-banner' ? 'banner_image' : 'document_url', url)
    setLoading(false)
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const next = new Set<string>()
    if (!form.title.trim()) next.add('title')
    if (!form.date) next.add('date')
    if (!form.timeStart && !form.timeEnd) next.add('time')
    if (!isEvent && form.audience.length === 0) next.add('audience')
    if (isMeerdaags && form.date && form.datum_tot && form.datum_tot < form.date) next.add('datum_tot')
    setErrors(next)
    if (next.size > 0) return

    setLoading(true)
    setFlash('')
    const payload = {
      title: form.title.trim(), date: form.date, datum_tot: isMeerdaags && form.datum_tot ? form.datum_tot : null,
      time: [form.timeStart, form.timeEnd].filter(Boolean).join(' - '),
      location: form.location.trim(), description: form.description.trim(),
      audience: isEvent ? ['groep'] : form.audience,
      is_evenement: isEvent,
      banner_image: form.banner_image || '',
      icon: form.icon || null,
      // Een uitgevinkte optie wist de link (anders bleef de oude waarde bewaard).
      facebook_event_url: facebookLinkOpen ? form.facebook_event_url.trim() : '',
      facebook_post_url: facebookLinkOpen ? form.facebook_post_url.trim() : '',
      external_link_url: externalLinkOpen ? form.external_link_url.trim() : '',
      document_url: documentOpen ? form.document_url : '',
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
        <input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => handleFile(e, 'evenement-banner')} />
        {form.banner_image && (
          <div className="p-row">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={form.banner_image} alt="" style={{ width: 120, height: 50, objectFit: 'cover', borderRadius: 8 }} />
            <button type="button" className="p-btn p-btn--danger-ghost p-btn--sm" onClick={() => set('banner_image', '')}>Weghalen</button>
          </div>
        )}
      </div>
    )
  }

  const errStyle = (f: string): React.CSSProperties | undefined =>
    errors.has(f) ? { borderColor: 'var(--p-danger)', background: 'var(--p-danger-bg)' } : undefined

  const errorText = [
    [...errors].some(f => f !== 'datum_tot') && (isEvent ? 'Vul titel, datum en tijdstip in.' : 'Vul titel, datum, tijdstip en voor wie in.'),
    errors.has('datum_tot') && 'De einddatum mag niet vóór de startdatum liggen.',
  ].filter(Boolean).join(' ')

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
            <button type="submit" form={FORM_ID} className="p-btn p-btn--primary" disabled={loading}>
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

          <label className="p-field">
            <span className="p-field-label">Titel *</span>
            <input className="p-input" style={errStyle('title')} value={form.title} onChange={e => set('title', e.target.value)} />
          </label>

          <div className="p-form-row">
            <label className="p-field">
              <span className="p-field-label">{isMeerdaags ? 'Van *' : 'Datum *'}</span>
              <input type="date" className="p-input" style={errStyle('date')} value={form.date} onChange={e => set('date', e.target.value)} />
            </label>
            {isMeerdaags && (
              <label className="p-field">
                <span className="p-field-label">Tot en met</span>
                <input type="date" className="p-input" style={errStyle('datum_tot')} min={form.date || undefined} value={form.datum_tot} onChange={e => set('datum_tot', e.target.value)} />
              </label>
            )}
          </div>
          <label className="p-check">
            <input
              type="checkbox"
              checked={isMeerdaags}
              onChange={e => {
                setIsMeerdaags(e.target.checked)
                setForm(p => ({ ...p, datum_tot: e.target.checked ? (p.datum_tot || p.date) : '' }))
              }}
            />
            Meerdaags (weekend, kamp…)
          </label>

          <div className="p-form-row">
            <label className="p-field">
              <span className="p-field-label">Van (uur) *</span>
              <input type="time" className="p-input" style={errStyle('time')} value={form.timeStart} onChange={e => set('timeStart', e.target.value)} />
            </label>
            <label className="p-field">
              <span className="p-field-label">Tot (uur)</span>
              <input type="time" className="p-input" style={errStyle('time')} value={form.timeEnd} onChange={e => set('timeEnd', e.target.value)} />
            </label>
          </div>

          <label className="p-field">
            <span className="p-field-label">Locatie</span>
            <input className="p-input" value={form.location} onChange={e => set('location', e.target.value)} placeholder="bv. Scoutslokaal" />
          </label>

          <label className="p-field">
            <span className="p-field-label">Omschrijving</span>
            <textarea className="p-input" rows={3} value={form.description} onChange={e => set('description', e.target.value)} placeholder="Korte tekst voor de kalender" />
          </label>

          {isEvent && renderBanner('Banner')}

          <details className="p-details" open={hasOptions}>
            <summary>Opties en links</summary>
            <div className="p-form">
              <div className="p-field">
                <span className="p-field-label">Icoon (optioneel)</span>
                <div className="p-icon-picker">
                  {PRESET_EVENT_ICONS.map(ic => {
                    const on = form.icon === ic.id
                    return (
                      <button key={ic.id} type="button" title={ic.label} aria-label={ic.label} aria-pressed={on}
                        className={on ? 'is-active' : ''} onClick={() => set('icon', on ? '' : ic.id)}>
                        <i className={`fa-solid ${ic.id}`} />
                      </button>
                    )
                  })}
                </div>
              </div>

              {(!isEvent || externalLinkOpen) && (
                <label className="p-check">
                  <input type="checkbox" checked={externalLinkOpen} onChange={e => setExternalLinkOpen(e.target.checked)} />
                  Inschrijflink (extern)
                </label>
              )}
              {externalLinkOpen && (
                <input className="p-input" value={form.external_link_url} onChange={e => set('external_link_url', e.target.value)} placeholder="https://…" aria-label="Inschrijflink" />
              )}

              <label className="p-check">
                <input type="checkbox" checked={documentOpen} onChange={e => setDocumentOpen(e.target.checked)} />
                Uitnodiging (PDF of foto)
              </label>
              {documentOpen && (
                <div className="p-field">
                  <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={e => handleFile(e, 'evenement-document')} />
                  {form.document_url && (
                    <div className="p-row">
                      <a href={form.document_url} target="_blank" rel="noopener noreferrer" className="p-btn p-btn--ghost p-btn--sm"><i className="fa-solid fa-file-lines" /> Huidige uitnodiging</a>
                      <button type="button" className="p-btn p-btn--danger-ghost p-btn--sm" onClick={() => set('document_url', '')}>Weghalen</button>
                    </div>
                  )}
                </div>
              )}

              <label className="p-check">
                <input type="checkbox" checked={facebookLinkOpen} onChange={e => setFacebookLinkOpen(e.target.checked)} />
                Facebook
              </label>
              {facebookLinkOpen && (
                <div className="p-form-row">
                  <label className="p-field">
                    <span className="p-field-label">Facebook-evenement</span>
                    <input className="p-input" value={form.facebook_event_url} onChange={e => set('facebook_event_url', e.target.value)} placeholder="https://facebook.com/events/…" />
                  </label>
                  <label className="p-field">
                    <span className="p-field-label">Facebook-bericht (embed)</span>
                    <input className="p-input" value={form.facebook_post_url} onChange={e => set('facebook_post_url', e.target.value)} placeholder="https://www.facebook.com/…/posts/…" />
                  </label>
                </div>
              )}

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
