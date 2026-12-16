'use client'

import type { CalendarEvent } from '@/lib/types'
import { PRESET_EVENT_ICONS } from '@/lib/calendar'

/**
 * De velden van een agenda-item, gedeeld door de Agenda-pop-up (KalenderActiviteitModal) en de tab
 * Agenda-item van een evenement (EventDetailsEditor). Zo kunnen beide nooit uit elkaar lopen:
 * een veld erbij = hier erbij. "Voor wie", "Evenement maken" en de banner regelt elke plek zelf.
 */

export interface ActiviteitDraft {
  title: string
  date: string
  multiDay: boolean
  datum_tot: string
  timeStart: string
  timeEnd: string
  location: string
  description: string
  icon: string
  banner_image: string
  document_url: string
  facebook_event_url: string
  facebook_post_url: string
  external_link_url: string
}

export type UploadType = 'evenement-banner' | 'evenement-document'

export function draftFromEvent(e: CalendarEvent | undefined, defaultDate = ''): ActiviteitDraft {
  const [timeStart = '', timeEnd = ''] = (e?.time ?? '').split(/\s*[-–]\s*/)
  return {
    title: e?.title ?? '',
    date: e?.date ?? defaultDate,
    multiDay: Boolean(e?.datum_tot),
    datum_tot: e?.datum_tot ?? '',
    timeStart: timeStart.trim(),
    timeEnd: timeEnd.trim(),
    location: e?.location ?? '',
    description: e?.description ?? '',
    icon: e?.icon ?? '',
    banner_image: e?.banner_image ?? '',
    document_url: e?.document_url ?? '',
    facebook_event_url: e?.facebook_event_url ?? '',
    facebook_post_url: e?.facebook_post_url ?? '',
    external_link_url: e?.external_link_url ?? '',
  }
}

/** Velden met een fout (titel, datum, uur, einddatum). Leeg = in orde. */
export function draftErrors(d: ActiviteitDraft): Set<string> {
  const errors = new Set<string>()
  if (!d.title.trim()) errors.add('title')
  if (!d.date) errors.add('date')
  if (!d.timeStart && !d.timeEnd) errors.add('time')
  if (d.multiDay && d.date && d.datum_tot && d.datum_tot < d.date) errors.add('datum_tot')
  return errors
}

export function draftErrorText(errors: Set<string>, extra = ''): string {
  return [
    [...errors].some(f => f !== 'datum_tot') && `Vul titel, datum, tijdstip${extra} in.`,
    errors.has('datum_tot') && 'De einddatum mag niet vóór de startdatum liggen.',
  ].filter(Boolean).join(' ')
}

/** Wat de API (/api/admin/calendar) krijgt; "Voor wie" en is_evenement voegt de plek zelf toe. */
export function draftPayload(d: ActiviteitDraft) {
  return {
    title: d.title.trim(),
    date: d.date,
    datum_tot: d.multiDay && d.datum_tot ? d.datum_tot : null,
    time: [d.timeStart, d.timeEnd].filter(Boolean).join(' - '),
    location: d.location.trim(),
    description: d.description.trim(),
    icon: d.icon || null,
    banner_image: d.banner_image,
    document_url: d.document_url,
    facebook_event_url: d.facebook_event_url.trim(),
    facebook_post_url: d.facebook_post_url.trim(),
    external_link_url: d.external_link_url.trim(),
  }
}

interface Props {
  draft: ActiviteitDraft
  onChange: (patch: Partial<ActiviteitDraft>) => void
  errors?: Set<string>
  uploading?: boolean
  onUpload: (file: File, type: UploadType) => void
}

const cls = (errors: Set<string> | undefined, field: string) => `p-input${errors?.has(field) ? ' is-invalid' : ''}`

/** Titel, datum, uren, locatie en omschrijving. */
export function ActiviteitBasisVelden({ draft, onChange, errors }: Omit<Props, 'onUpload' | 'uploading'>) {
  return (
    <>
      <label className="p-field">
        <span className="p-field-label">Titel *</span>
        <input className={cls(errors, 'title')} value={draft.title} maxLength={120} onChange={e => onChange({ title: e.target.value })} />
      </label>

      <div className="p-form-row">
        <label className="p-field">
          <span className="p-field-label">{draft.multiDay ? 'Van *' : 'Datum *'}</span>
          <input type="date" className={cls(errors, 'date')} value={draft.date} onChange={e => onChange({ date: e.target.value })} />
        </label>
        {draft.multiDay && (
          <label className="p-field">
            <span className="p-field-label">Tot en met</span>
            <input type="date" className={cls(errors, 'datum_tot')} min={draft.date || undefined} value={draft.datum_tot} onChange={e => onChange({ datum_tot: e.target.value })} />
          </label>
        )}
      </div>
      <label className="p-check">
        <input
          type="checkbox"
          checked={draft.multiDay}
          onChange={e => onChange({ multiDay: e.target.checked, datum_tot: e.target.checked ? (draft.datum_tot || draft.date) : '' })}
        />
        Meerdaags (weekend, kamp…)
      </label>

      <div className="p-form-row">
        <label className="p-field">
          <span className="p-field-label">Van (uur) *</span>
          <input type="time" className={cls(errors, 'time')} value={draft.timeStart} onChange={e => onChange({ timeStart: e.target.value })} />
        </label>
        <label className="p-field">
          <span className="p-field-label">Tot (uur)</span>
          <input type="time" className={cls(errors, 'time')} value={draft.timeEnd} onChange={e => onChange({ timeEnd: e.target.value })} />
        </label>
      </div>

      <label className="p-field">
        <span className="p-field-label">Locatie</span>
        <input className="p-input" value={draft.location} maxLength={200} onChange={e => onChange({ location: e.target.value })} placeholder="bv. Scoutslokaal" />
      </label>

      <label className="p-field">
        <span className="p-field-label">Omschrijving</span>
        <textarea className="p-input" rows={3} maxLength={4000} value={draft.description} onChange={e => onChange({ description: e.target.value })} placeholder="Korte tekst voor de kalender" />
      </label>
    </>
  )
}

/**
 * Icoon, uitnodiging, Facebook en externe inschrijflink.
 * De externe link verschijnt bij een evenement enkel als hij al ingevuld was (inschrijven gaat daar via een formulier).
 */
export function ActiviteitOptieVelden({ draft, onChange, uploading = false, onUpload, isEvent }: Props & { isEvent: boolean }) {
  function pick(e: React.ChangeEvent<HTMLInputElement>, type: UploadType) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (file) onUpload(file, type)
  }

  return (
    <>
      <div className="p-field">
        <span className="p-field-label">Icoon</span>
        <div className="p-icon-picker">
          {PRESET_EVENT_ICONS.map(ic => {
            const on = draft.icon === ic.id
            return (
              <button key={ic.id} type="button" title={ic.label} aria-label={ic.label} aria-pressed={on}
                className={on ? 'is-active' : ''} onClick={() => onChange({ icon: on ? '' : ic.id })}>
                <i className={`fa-solid ${ic.id}`} />
              </button>
            )
          })}
        </div>
      </div>

      <div className="p-field">
        <span className="p-field-label">Uitnodiging (PDF of foto)</span>
        <div className="p-row">
          {draft.document_url && (
            <a href={draft.document_url} target="_blank" rel="noopener noreferrer" className="p-btn p-btn--ghost p-btn--sm"><i className="fa-solid fa-file-lines" /> Bekijken</a>
          )}
          <label className={`p-btn p-btn--secondary p-btn--sm${uploading ? ' is-disabled' : ''}`}>
            <i className={uploading ? 'fa-solid fa-spinner fa-spin' : 'fa-solid fa-upload'} /> {draft.document_url ? 'Vervangen' : 'Kiezen'}
            <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" hidden onChange={e => pick(e, 'evenement-document')} disabled={uploading} />
          </label>
          {draft.document_url && (
            <button type="button" className="p-btn p-btn--danger-ghost p-btn--sm" onClick={() => onChange({ document_url: '' })}>Weghalen</button>
          )}
        </div>
      </div>

      <div className="p-form-row">
        <label className="p-field">
          <span className="p-field-label">Facebook-evenement</span>
          <input className="p-input" type="url" value={draft.facebook_event_url} onChange={e => onChange({ facebook_event_url: e.target.value })} placeholder="https://www.facebook.com/events/…" />
        </label>
        <label className="p-field">
          <span className="p-field-label">Facebook-bericht (embed)</span>
          <input className="p-input" type="url" value={draft.facebook_post_url} onChange={e => onChange({ facebook_post_url: e.target.value })} placeholder="https://www.facebook.com/…/posts/…" />
        </label>
      </div>

      {(!isEvent || draft.external_link_url) && (
        <label className="p-field">
          <span className="p-field-label">Inschrijflink (extern)</span>
          <input className="p-input" type="url" value={draft.external_link_url} onChange={e => onChange({ external_link_url: e.target.value })} placeholder="https://…" />
        </label>
      )}
    </>
  )
}
