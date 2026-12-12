'use client'

import { useState } from 'react'
import { PortaalModal } from '../../_components/ui'
import EventRegistrationForm from '@/components/evenementen/EventRegistrationForm'
import type { CalendarEvent } from '@/lib/types'
import { isFormOpen, type EventForm } from '@/lib/evenementen'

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
 * Voorbeeld van de publieke inschrijfpagina zoals ze er nu (ook niet-opgeslagen) uitziet.
 * De gsm-weergave werkt met container queries (.ev-gf in globals.css), zodat de opbouw
 * dezelfde is als op een echte gsm.
 */
export default function FormPreviewModal({ form, savedForm, event, publicUrl, onClose }: Props) {
  const [device, setDevice] = useState<Device>('laptop')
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
          Versturen staat uit{JSON.stringify(form) !== JSON.stringify(savedForm) ? ' · met niet-opgeslagen wijzigingen' : ''}
          {((savedForm.status === 'open' && !isFormOpen(savedForm)) || savedForm.status === 'gesloten') && ' · bezoekers zien nu "afgesloten"'}
        </span>
      </div>
      <div className={`p-ev-pv-stage p-ev-pv-stage--${device}`}>
        <div className="ev-pv">
          <EventRegistrationForm key={device} form={form} event={event} isOpen preview />
        </div>
      </div>
    </PortaalModal>
  )
}
