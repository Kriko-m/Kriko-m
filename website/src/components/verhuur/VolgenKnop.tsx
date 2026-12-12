'use client'

import { useId, useState } from 'react'

/**
 * "Mail me als ze vrijkomt" bij nachten in optie. Rendert een knop (grid-area
 * action) en, na een klik, een paneel over de volle breedte van de kaart.
 */
export default function VolgenKnop({ arrival, departure }: { arrival: string; departure: string }) {
  const [open, setOpen] = useState(false)
  const [email, setEmail] = useState('')
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle')
  const [error, setError] = useState('')
  const id = useId()

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setState('busy')
    setError('')
    try {
      const hp = (e.currentTarget.elements.namedItem('kriko_hp_verify') as HTMLInputElement | null)?.value ?? ''
      const res = await fetch('/api/verhuur/volgen', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ arrival, departure, email, kriko_hp_verify: hp }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error || 'Dat is niet gelukt. Probeer het opnieuw.')
        setState('idle')
        return
      }
      setState('done')
    } catch {
      setError('Geen verbinding. Probeer het opnieuw.')
      setState('idle')
    }
  }

  return (
    <>
      <button
        type="button"
        className="vh-period-btn vh-period-btn--ghost"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(o => !o)}
      >
        <i className="fa-regular fa-bell" aria-hidden="true" /> Mail me als ze vrijkomt
      </button>
      {open && (
        <div id={id} className="vh-watch">
          {state === 'done' ? (
            <p className="vh-watch-done" role="status">
              <i className="fa-solid fa-circle-check" aria-hidden="true" /> Genoteerd. Komen deze nachten vrij, dan krijg je één mail,
              op hetzelfde moment als iedereen op de lijst.
            </p>
          ) : (
            <form className="vh-watch-form" onSubmit={submit} noValidate>
              <label htmlFor={`${id}-email`}>Je e-mailadres</label>
              <div className="vh-watch-row">
                <input
                  id={`${id}-email`}
                  type="email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  autoComplete="email"
                  maxLength={160}
                  required
                />
                <button type="submit" disabled={state === 'busy'}>
                  {state === 'busy' ? 'Bezig…' : 'Verwittig mij'}
                </button>
              </div>
              <div aria-hidden="true" style={{ position: 'absolute', left: '-9999px', width: 1, height: 1, overflow: 'hidden' }}>
                <input type="text" name="kriko_hp_verify" tabIndex={-1} autoComplete="off" />
              </div>
              {error && <p className="vh-watch-error" role="alert">{error}</p>}
              <small>We bewaren enkel je mailadres, en wissen het zodra de mail vertrokken is of de nachten definitief verhuurd zijn.</small>
            </form>
          )}
        </div>
      )}
    </>
  )
}
