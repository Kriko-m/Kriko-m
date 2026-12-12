'use client'

import { useState } from 'react'
import { PortaalModal } from '../../_components/ui'
import EventRegistrationForm from '@/components/evenementen/EventRegistrationForm'
import type { CalendarEvent } from '@/lib/types'
import { formatDayLong, isFormOpen, type EventForm } from '@/lib/evenementen'

interface Props {
  form: EventForm
  /** Opgeslagen versie: bepaalt of de echte pagina al bestaat (knop "nieuw tabblad"). */
  savedForm: EventForm
  event: CalendarEvent | null
  publicUrl: string
  onClose: () => void
}

type Device = 'laptop' | 'gsm'

/**
 * Voorbeeld van de publieke inschrijfpagina zoals ze er nu (ook niet-opgeslagen) uitziet:
 * kop met banner, uitleg en formulier. De gsm-weergave werkt met container queries
 * (.ev-pv in globals.css), zodat de opbouw dezelfde is als op een echte gsm.
 */
export default function FormPreviewModal({ form, savedForm, event, publicUrl, onClose }: Props) {
  const [device, setDevice] = useState<Device>('laptop')
  const when = [formatDayLong(event?.date), event?.time].filter(Boolean).join(' · ')
  const title = event?.title || form.title
  const live = savedForm.status !== 'concept'

  const headerExtra = (
    <div className="p-ev-pv-tools">
      <div className="p-seg" role="group" aria-label="Weergave">
        <button type="button" className={`p-seg-btn${device === 'laptop' ? ' is-active' : ''}`} aria-pressed={device === 'laptop'} onClick={() => setDevice('laptop')}>
          <i className="fa-solid fa-laptop" /> Laptop
        </button>
        <button type="button" className={`p-seg-btn${device === 'gsm' ? ' is-active' : ''}`} aria-pressed={device === 'gsm'} onClick={() => setDevice('gsm')}>
          <i className="fa-solid fa-mobile-screen" /> Gsm
        </button>
      </div>
      {live && (
        <a className="p-btn p-btn--ghost p-btn--sm" href={publicUrl} target="_blank" rel="noopener noreferrer" title="De opgeslagen versie op de site">
          <i className="fa-solid fa-arrow-up-right-from-square" /> Nieuw tabblad
        </a>
      )}
    </div>
  )

  return (
    <PortaalModal title="Voorbeeld" size="xl" onClose={onClose} headerExtra={headerExtra}>
      <div className="p-ev-pv-note">
        <i className="fa-solid fa-eye" />
        <span>
          Zo ziet de inschrijfpagina eruit{JSON.stringify(form) !== JSON.stringify(savedForm) ? ', met je niet-opgeslagen wijzigingen' : ''}.
          Je kan alles uitproberen; versturen staat uit.
          {savedForm.status === 'open' && !isFormOpen(savedForm) && ' Let op: de deadline is voorbij, bezoekers zien "afgesloten".'}
          {savedForm.status === 'gesloten' && ' Let op: het formulier staat op Gesloten, bezoekers zien "afgesloten".'}
        </span>
      </div>
      <div className={`p-ev-pv-stage p-ev-pv-stage--${device}`}>
        <div className="ev-pv">
          <header className="ev-pv-hero">
            {event?.banner_image && (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element -- voorbeeld, geen next/image nodig */}
                <img src={event.banner_image} alt="" className="ev-pv-hero-img" />
                <div className="ev-hero-overlay" aria-hidden="true" />
              </>
            )}
            <div className="ev-pv-hero-inner">
              <span className="ev-pv-eyebrow">Inschrijven</span>
              <h1 className="ev-pv-title">{title}</h1>
              {(when || event?.location) && (
                <p className="ev-hero-meta">
                  {when && <span><i className="fa-regular fa-calendar" aria-hidden="true" /> {when}</span>}
                  {event?.location && <span><i className="fa-solid fa-location-dot" aria-hidden="true" /> {event.location}</span>}
                </p>
              )}
            </div>
          </header>
          <div className="ev-pv-body">
            {!form.intro.trim() && event?.description && <div className="ev-form"><div className="ev-card ev-intro">{event.description}</div></div>}
            <EventRegistrationForm key={device} form={form} isOpen preview />
          </div>
        </div>
      </div>
    </PortaalModal>
  )
}
