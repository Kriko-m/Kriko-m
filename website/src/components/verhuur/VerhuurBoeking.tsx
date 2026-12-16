'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import BeschikbaarheidKalender from './BeschikbaarheidKalender'
import AanvraagForm from './AanvraagForm'
import { useScrollLock } from '@/lib/useScrollLock'
import { isDateStr, type DateRange, type RentalPublicSettings } from '@/lib/verhuur'

// Beschikbaarheid (kaartje rechts bovenaan /verhuur) en de aanvraag-pop-up. Beide
// kalenders delen dezelfde gekozen data. Een link /verhuur?aankomst=…&vertrek=…
// (ook de oude /verhuur/aanvragen) opent de pop-up meteen met die data.

interface Props {
  settings: RentalPublicSettings
  freeNights: string[]
  options: DateRange[]
  today: string
  /** Kop en eventuele notitie boven de kalender (Live bewerken). */
  header?: ReactNode
  /** Onder de kalender, bv. de contactregel. */
  footer?: ReactNode
}

export default function VerhuurBoeking({ settings, freeNights, options, today, header, footer }: Props) {
  const [arrival, setArrival] = useState<string | null>(null)
  const [departure, setDeparture] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [sent, setSent] = useState(false)
  const [mounted, setMounted] = useState(false)
  const panelRef = useRef<HTMLDivElement>(null)

  useScrollLock(open)

  // Pas na het laden: de pagina komt uit de cache, de link-parameters lezen we in de browser.
  useEffect(() => {
    setMounted(true)
    const q = new URLSearchParams(window.location.search)
    const a = q.get('aankomst')
    const d = q.get('vertrek')
    if (isDateStr(a)) {
      setArrival(a)
      setDeparture(isDateStr(d) && d > a ? d : null)
      setOpen(true)
    }
  }, [])

  function choose(a: string | null, d: string | null) {
    setArrival(a)
    setDeparture(d)
  }

  function close() {
    setOpen(false)
    // Na het versturen zijn de gekozen nachten in optie: begin opnieuw.
    if (sent) {
      choose(null, null)
      setSent(false)
    }
    if (window.location.search) window.history.replaceState(null, '', window.location.pathname + window.location.hash)
  }

  // Focus naar de pop-up bij het openen (niet bij elke render: dan verlies je de focus in een veld).
  useEffect(() => {
    if (open) panelRef.current?.focus()
  }, [open])

  const closeRef = useRef(close)
  useEffect(() => { closeRef.current = close })
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeRef.current() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  const common = { freeNights, options, minNights: settings.min_nights, today, arrival, departure, onChange: choose }

  return (
    <>
      <div className="vh-book" id="beschikbaarheid">
        {header}
        <BeschikbaarheidKalender {...common} onRequest={() => setOpen(true)} />
        {footer}
      </div>

      {mounted && open && createPortal(
        <div className="vh-modal-overlay" onMouseDown={e => { if (e.target === e.currentTarget) close() }}>
          <div className="vh-modal" role="dialog" aria-modal="true" aria-labelledby="vh-modal-title" ref={panelRef} tabIndex={-1}>
            <div className="vh-modal-head">
              <h2 id="vh-modal-title" className="vh-modal-title">{sent ? 'Bedankt!' : 'Verblijf aanvragen'}</h2>
              <button type="button" className="vh-modal-close" onClick={close} aria-label="Sluiten">
                <i className="fa-solid fa-xmark" aria-hidden="true" />
              </button>
            </div>
            <div className="vh-modal-body">
              <AanvraagForm
                settings={settings}
                freeNights={freeNights.filter(n => n >= today)}
                today={today}
                arrival={arrival}
                departure={departure}
                onSent={() => setSent(true)}
                calendar={<BeschikbaarheidKalender {...common} />}
              />
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}
