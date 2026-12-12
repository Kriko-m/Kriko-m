'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

/** Knop "aanvraag intrekken" op de statuspagina, met een bevestiging ervoor. */
export default function AanvraagIntrekken({ token }: { token: string }) {
  const router = useRouter()
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function withdraw() {
    setBusy(true)
    setError('')
    try {
      const res = await fetch(`/api/verhuur/aanvraag/${token}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'intrekken' }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error || 'Intrekken is niet gelukt.')
        return
      }
      router.refresh()
    } catch {
      setError('Geen verbinding. Probeer het opnieuw.')
    } finally {
      setBusy(false)
    }
  }

  if (!asking) {
    return (
      <button type="button" className="vh-req-withdraw" onClick={() => setAsking(true)}>
        Aanvraag intrekken
      </button>
    )
  }
  return (
    <div className="vh-req-confirm" role="alertdialog" aria-label="Aanvraag intrekken">
      <p><strong>Aanvraag echt intrekken?</strong> De periode komt meteen terug vrij voor andere groepen. Dit kan je niet ongedaan maken.</p>
      {error && <p className="vh-watch-error" role="alert">{error}</p>}
      <div className="vh-req-confirm-actions">
        <button type="button" className="is-danger" onClick={withdraw} disabled={busy}>{busy ? 'Bezig…' : 'Ja, intrekken'}</button>
        <button type="button" className="is-cancel" onClick={() => setAsking(false)} disabled={busy}>Nee, behouden</button>
      </div>
    </div>
  )
}
