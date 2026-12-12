'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import {
  GROUP_TYPES,
  addDays,
  checkStay,
  estimatePrice,
  formatEuro,
  formatPeriod,
  isDateStr,
  nightsBetween,
  nightsLabel,
  validateRequest,
  type RentalPublicSettings,
} from '@/lib/verhuur'

interface Props {
  settings: RentalPublicSettings
  /** Vrije nachten vanaf vandaag (op het moment dat de pagina gemaakt werd). */
  freeNights: string[]
  today: string
  initialArrival: string
  initialDeparture: string
}

interface Result {
  reference: string
  token: string
  mail_sent: boolean
}

/** Aanvraagformulier voor een verblijf. Stijl: ev-* (evenementen) + vh-req-* in globals.css. */
export default function AanvraagForm({ settings, freeNights, today, initialArrival, initialDeparture }: Props) {
  const [arrival, setArrival] = useState(initialArrival)
  const [departure, setDeparture] = useState(initialDeparture)
  const [groupName, setGroupName] = useState('')
  const [groupType, setGroupType] = useState('')
  const [groupCity, setGroupCity] = useState('')
  const [members, setMembers] = useState('')
  const [leaders, setLeaders] = useState('')
  const [first, setFirst] = useState('')
  const [last, setLast] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [campfire, setCampfire] = useState(false)
  const [remarks, setRemarks] = useState('')
  const [acceptReglement, setAcceptReglement] = useState(false)
  const [acceptPrivacy, setAcceptPrivacy] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<Result | null>(null)
  const [loadedAt] = useState(() => Date.now())

  const persons = (Number(members) || 0) + (Number(leaders) || 0)
  const nights = isDateStr(arrival) && isDateStr(departure) ? Math.max(0, nightsBetween(arrival, departure)) : 0
  const estimate = useMemo(() => estimatePrice(settings, persons, nights), [settings, persons, nights])
  const hasPrice = settings.price_pp_night > 0
  const freeSet = useMemo(() => new Set(freeNights), [freeNights])
  // Meteen tonen of de gekozen nachten vrij zijn (pas zodra beide data ingevuld zijn).
  const stayError = isDateStr(arrival) && isDateStr(departure)
    ? checkStay(arrival, departure, { freeNights: freeSet, minNights: settings.min_nights, today })
    : null

  function body() {
    return {
      arrival, departure,
      group_name: groupName, group_type: groupType, group_city: groupCity,
      members: Number(members) || 0, leaders: Number(leaders) || 0,
      contact_first: first, contact_last: last, contact_email: email, contact_phone: phone,
      campfire, remarks,
      accept_reglement: acceptReglement, accept_privacy: acceptPrivacy,
    }
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const checked = validateRequest(body(), settings, { today, freeNights: freeSet })
    if ('error' in checked) {
      setError(checked.error)
      return
    }
    setSending(true)
    setError('')
    try {
      const hp = (e.currentTarget.elements.namedItem('kriko_hp_verify') as HTMLInputElement | null)?.value ?? ''
      const res = await fetch('/api/verhuur/aanvragen', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body(), kriko_hp_verify: hp, _sec_token: loadedAt }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error || 'Aanvragen is niet gelukt. Probeer het opnieuw.')
        return
      }
      setResult(data as Result)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch {
      setError('Geen verbinding. Controleer je internet en probeer opnieuw.')
    } finally {
      setSending(false)
    }
  }

  /* ── Verstuurd ───────────────────────────────────────────────────── */
  if (result) {
    return (
      <div className="ev-form ev-done">
        <div className="ev-card ev-done-card">
          <div className="ev-done-icon" aria-hidden="true"><i className="fa-solid fa-circle-check" /></div>
          <h2 className="ev-done-title">Aanvraag verstuurd</h2>
          <p className="ev-done-sub">
            Aanvraagnummer <strong className="ev-mono">{result.reference}</strong>.{' '}
            {result.mail_sent
              ? <>Je krijgt zo een bevestiging op <strong>{email.trim().toLowerCase()}</strong>, met een link naar je aanvraag.</>
              : <>We konden geen bevestigingsmail sturen. Bewaar de link hieronder goed.</>}
          </p>
          <ol className="vh-req-steps">
            <li className="is-done">Deze nachten staan nu <strong>in optie</strong> voor {groupName.trim()}.</li>
            <li>De verhuurverantwoordelijke bekijkt je aanvraag.</li>
            <li>Bij goedkeuring krijg je het huurcontract per mail.</li>
            <li>Pas als het getekende contract terug is, is het verblijf definitief voor jullie.</li>
          </ol>
          <Link href={`/verhuur/aanvraag/${result.token}`} className="ev-submit vh-req-link">
            <i className="fa-solid fa-arrow-right" aria-hidden="true" /> Bekijk je aanvraag
          </Link>
        </div>
      </div>
    )
  }

  const field = (label: string, input: React.ReactNode, help?: string) => (
    <label className="ev-field">
      <span>{label}</span>
      {help && <small>{help}</small>}
      {input}
    </label>
  )

  return (
    <form className="ev-form ev-layout" onSubmit={handleSubmit} noValidate>
      <div className="ev-main">
        <fieldset className="ev-card ev-section">
          <legend className="ev-section-title">Aankomst en vertrek</legend>
          <p className="ev-section-desc">
            Elke nacht tussen aankomst en vertrek moet vrij zijn.{settings.min_nights > 1 && ` Minimum ${nightsLabel(settings.min_nights)}.`}{' '}
            <Link href="/verhuur#beschikbaarheid">Bekijk de vrije data</Link>.
          </p>
          <div className="ev-grid-2">
            {field('Aankomst *', (
              <input className="ev-input" type="date" value={arrival} min={today}
                onChange={e => setArrival(e.target.value)} />
            ))}
            {field('Vertrek *', (
              <input className="ev-input" type="date" value={departure} min={isDateStr(arrival) ? addDays(arrival, 1) : today}
                onChange={e => setDeparture(e.target.value)} />
            ))}
          </div>
          {stayError && <p className="ev-error" role="alert"><i className="fa-solid fa-circle-exclamation" /> {stayError}</p>}
        </fieldset>

        <fieldset className="ev-card ev-section">
          <legend className="ev-section-title">Jullie groep</legend>
          {field('Naam van de groep *', (
            <input className="ev-input" value={groupName} onChange={e => setGroupName(e.target.value)} maxLength={120} autoComplete="organization" />
          ))}
          <div className="ev-grid-2">
            {field('Jeugdbeweging *', (
              <select className="ev-input" value={groupType} onChange={e => setGroupType(e.target.value)}>
                <option value="">Kies…</option>
                {GROUP_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
            ))}
            {field('Gemeente *', (
              <input className="ev-input" value={groupCity} onChange={e => setGroupCity(e.target.value)} maxLength={80} autoComplete="address-level2" />
            ))}
          </div>
          <div className="ev-grid-2">
            {field('Aantal leden *', (
              <input className="ev-input" type="number" inputMode="numeric" min={0} value={members} onChange={e => setMembers(e.target.value)} />
            ))}
            {field('Aantal leiding *', (
              <input className="ev-input" type="number" inputMode="numeric" min={0} value={leaders} onChange={e => setLeaders(e.target.value)} />
            ))}
          </div>
          {settings.max_persons > 0 && <p className="vh-req-hint">Het lokaal is voor maximaal {settings.max_persons} personen.</p>}
        </fieldset>

        <fieldset className="ev-card ev-section">
          <legend className="ev-section-title">Contactpersoon</legend>
          <p className="ev-section-desc">Eén verantwoordelijke van de groep. Naar deze persoon sturen we het huurcontract.</p>
          <div className="ev-grid-2">
            {field('Voornaam *', <input className="ev-input" value={first} onChange={e => setFirst(e.target.value)} maxLength={80} autoComplete="given-name" />)}
            {field('Naam *', <input className="ev-input" value={last} onChange={e => setLast(e.target.value)} maxLength={80} autoComplete="family-name" />)}
          </div>
          <div className="ev-grid-2">
            {field('E-mailadres *', <input className="ev-input" type="email" value={email} onChange={e => setEmail(e.target.value)} maxLength={160} autoComplete="email" />)}
            {field('Gsm *', <input className="ev-input" type="tel" value={phone} onChange={e => setPhone(e.target.value)} maxLength={40} autoComplete="tel" />)}
          </div>

          {/* Honeypot tegen bots */}
          <div aria-hidden="true" style={{ position: 'absolute', left: '-9999px', width: 1, height: 1, overflow: 'hidden', opacity: 0, pointerEvents: 'none' }}>
            <label htmlFor="hp-verhuur">Niet invullen</label>
            <input type="text" id="hp-verhuur" name="kriko_hp_verify" tabIndex={-1} autoComplete="off" data-lpignore="true" data-1p-ignore="true" />
          </div>
        </fieldset>

        <fieldset className="ev-card ev-section">
          <legend className="ev-section-title">Nog iets?</legend>
          <label className="vh-check">
            <input type="checkbox" checked={campfire} onChange={e => setCampfire(e.target.checked)} />
            <span>We willen graag een kampvuur aanvragen.</span>
          </label>
          {field('Opmerkingen', (
            <textarea className="ev-input" rows={3} maxLength={1500} value={remarks} onChange={e => setRemarks(e.target.value)} />
          ))}
        </fieldset>
      </div>

      <aside className="ev-side">
        <div className="ev-card ev-summary">
          <h3 className="ev-summary-title">Jouw aanvraag</h3>
          <p className="vh-req-sum-period">
            {nights > 0 ? <>{formatPeriod(arrival, departure)}<br /><small>{nightsLabel(nights)}</small></> : 'Kies je data.'}
          </p>
          {hasPrice && (
            <>
              <ul className="ev-sum-lines">
                <li>
                  <span>Huur{persons > 0 && nights > 0 ? ` (${estimate.chargedPersons} × ${nightsLabel(nights)})` : ''}</span>
                  <span>{formatEuro(estimate.rent)}</span>
                </li>
                {estimate.forfaits.map(f => <li key={f.label}><span>{f.label}</span><span>{formatEuro(f.amount)}</span></li>)}
              </ul>
              <div className="ev-sum-total"><span>Geschat totaal</span><strong>{formatEuro(estimate.total)}</strong></div>
              {estimate.deposit > 0 && <p className="vh-req-hint">Plus een waarborg van {formatEuro(estimate.deposit)}. Die krijg je terug, min het verbruik en eventuele schade.</p>}
              {persons > 0 && settings.min_persons > persons && (
                <p className="vh-req-hint">We rekenen minimum {settings.min_persons} personen per nacht.</p>
              )}
            </>
          )}

          <label className="vh-check">
            <input type="checkbox" checked={acceptReglement} onChange={e => setAcceptReglement(e.target.checked)} />
            <span>
              Ik las het{' '}
              {settings.reglement_url
                ? <a href={settings.reglement_url} target="_blank" rel="noopener noreferrer">huishoudelijk reglement</a>
                : 'huishoudelijk reglement'}
              {' '}en de groep houdt zich eraan. *
            </span>
          </label>
          <label className="vh-check">
            <input type="checkbox" checked={acceptPrivacy} onChange={e => setAcceptPrivacy(e.target.checked)} />
            <span>Ik las de <Link href="/privacy" target="_blank">privacyverklaring</Link>. *</span>
          </label>

          {error && <p className="ev-error" role="alert"><i className="fa-solid fa-circle-exclamation" /> {error}</p>}
          <button type="submit" className="ev-submit" disabled={sending}>
            {sending ? <><i className="fa-solid fa-spinner fa-spin" /> Bezig…</> : <><i className="fa-solid fa-paper-plane" /> Aanvraag versturen</>}
          </button>
          <p className="ev-deadline">Deze nachten staan meteen in optie voor jullie. Het verblijf is pas definitief als het getekende contract terug is.</p>
        </div>
      </aside>
    </form>
  )
}
