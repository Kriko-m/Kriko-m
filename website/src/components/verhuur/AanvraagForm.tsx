'use client'

import { useMemo, useState, type ReactNode } from 'react'
import Link from 'next/link'
import {
  ARRIVAL_WINDOW,
  DEPARTURE_WINDOW,
  GROUP_TYPES,
  checkStay,
  estimatePrice,
  formatDayShort,
  formatEuro,
  formatTime,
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
  /** Gekozen in de kalender (bovenaan de pop-up). */
  arrival: string | null
  departure: string | null
  /** De kalender om de data te kiezen; staat links van de gekozen data. */
  calendar: ReactNode
  /** Na het versturen (de pop-up toont dan de bedanking). */
  onSent?: () => void
}

interface Result {
  reference: string
  token: string
  mail_sent: boolean
}

const outside = (t: string, w: { from: string; to: string }) => !!t && (t < w.from || t > w.to)

/**
 * Aanvraagformulier voor een verblijf, in de pop-up op /verhuur. Bovenaan de kalender
 * met de gekozen data en uren ernaast, daaronder groep, contact en akkoord.
 * Stijl: vh-form-* in (public)/verhuur/verhuur.css.
 */
export default function AanvraagForm({ settings, freeNights, today, arrival, departure, calendar, onSent }: Props) {
  const [arrivalTime, setArrivalTime] = useState('')
  const [departureTime, setDepartureTime] = useState('')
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
  const hasDates = isDateStr(arrival) && isDateStr(departure)
  const nights = hasDates ? Math.max(0, nightsBetween(arrival!, departure!)) : 0
  const estimate = useMemo(() => estimatePrice(settings, persons, nights), [settings, persons, nights])
  const hasPrice = settings.price_pp_night > 0
  const freeSet = useMemo(() => new Set(freeNights), [freeNights])
  const stayError = hasDates
    ? checkStay(arrival!, departure!, { freeNights: freeSet, minNights: settings.min_nights, today })
    : null

  function body() {
    return {
      arrival: arrival ?? '', departure: departure ?? '',
      arrival_time: arrivalTime, departure_time: departureTime,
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
      onSent?.()
    } catch {
      setError('Geen verbinding. Controleer je internet en probeer opnieuw.')
    } finally {
      setSending(false)
    }
  }

  /* ── Verstuurd ───────────────────────────────────────────────────── */
  if (result) {
    return (
      <div className="vh-form-done">
        <div className="vh-form-done-icon" aria-hidden="true"><i className="fa-solid fa-circle-check" /></div>
        <h3 className="vh-form-done-title">Aanvraag verstuurd</h3>
        <p className="vh-form-done-sub">
          Aanvraagnummer <strong>{result.reference}</strong>.{' '}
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
        <Link href={`/verhuur/aanvraag/${result.token}`} className="vh-form-submit vh-form-done-link">
          Bekijk je aanvraag <i className="fa-solid fa-arrow-right" aria-hidden="true" />
        </Link>
      </div>
    )
  }

  const field = (label: string, input: ReactNode, help?: ReactNode) => (
    <label className="vh-field">
      <span className="vh-field-label">{label}</span>
      {input}
      {help && <small className="vh-field-help">{help}</small>}
    </label>
  )

  return (
    <form className="vh-form" onSubmit={handleSubmit} noValidate>
      <section className="vh-form-section vh-form-dates">
        <div className="vh-form-cal">{calendar}</div>
        <div className="vh-form-stay">
          <h3 className="vh-form-title">Jullie verblijf</h3>
          <dl className="vh-form-stay-dates">
            <div>
              <dt>Aankomst</dt>
              <dd>{isDateStr(arrival) ? formatDayShort(arrival) : <span className="vh-muted">kies in de kalender</span>}</dd>
            </div>
            <div>
              <dt>Vertrek</dt>
              <dd>{isDateStr(departure) ? formatDayShort(departure) : <span className="vh-muted">kies in de kalender</span>}</dd>
            </div>
          </dl>
          {nights > 0 && <p className="vh-form-nights">{nightsLabel(nights)}</p>}
          {stayError && <p className="vh-form-error" role="alert"><i className="fa-solid fa-circle-exclamation" /> {stayError}</p>}
          <div className="vh-form-grid">
            {field('Uur van aankomst *', (
              <input className="vh-input" type="time" step={900} value={arrivalTime} onChange={e => setArrivalTime(e.target.value)} />
            ), outside(arrivalTime, ARRIVAL_WINDOW)
              ? <span className="vh-warn">Aankomen kan normaal tussen {formatTime(ARRIVAL_WINDOW.from)} en {formatTime(ARRIVAL_WINDOW.to)}. Leg het uit bij de opmerkingen.</span>
              : `Tussen ${formatTime(ARRIVAL_WINDOW.from)} en ${formatTime(ARRIVAL_WINDOW.to)}`)}
            {field('Uur van vertrek *', (
              <input className="vh-input" type="time" step={900} value={departureTime} onChange={e => setDepartureTime(e.target.value)} />
            ), outside(departureTime, DEPARTURE_WINDOW)
              ? <span className="vh-warn">Vertrekken kan normaal tussen {formatTime(DEPARTURE_WINDOW.from)} en {formatTime(DEPARTURE_WINDOW.to)}. Leg het uit bij de opmerkingen.</span>
              : `Tussen ${formatTime(DEPARTURE_WINDOW.from)} en ${formatTime(DEPARTURE_WINDOW.to)}`)}
          </div>
        </div>
      </section>

      <section className="vh-form-section">
        <h3 className="vh-form-title">Jullie groep</h3>
        <div className="vh-form-grid">
          {field('Naam van de groep *', (
            <input className="vh-input" value={groupName} onChange={e => setGroupName(e.target.value)} maxLength={120} autoComplete="organization" />
          ))}
          {field('Jeugdbeweging *', (
            <select className="vh-input" value={groupType} onChange={e => setGroupType(e.target.value)}>
              <option value="">Kies…</option>
              {GROUP_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
            </select>
          ))}
          {field('Gemeente *', (
            <input className="vh-input" value={groupCity} onChange={e => setGroupCity(e.target.value)} maxLength={80} autoComplete="address-level2" />
          ))}
          <div className="vh-form-grid vh-form-grid--tight">
            {field('Leden *', (
              <input className="vh-input" type="number" inputMode="numeric" min={0} value={members} onChange={e => setMembers(e.target.value)} />
            ))}
            {field('Leiding *', (
              <input className="vh-input" type="number" inputMode="numeric" min={0} value={leaders} onChange={e => setLeaders(e.target.value)} />
            ))}
          </div>
        </div>
        {settings.max_persons > 0 && <p className="vh-form-hint">Het lokaal is voor maximaal {settings.max_persons} personen.</p>}
      </section>

      <section className="vh-form-section">
        <h3 className="vh-form-title">Contactpersoon</h3>
        <p className="vh-form-hint">Eén verantwoordelijke van de groep. Naar deze persoon sturen we het huurcontract.</p>
        <div className="vh-form-grid">
          {field('Voornaam *', <input className="vh-input" value={first} onChange={e => setFirst(e.target.value)} maxLength={80} autoComplete="given-name" />)}
          {field('Naam *', <input className="vh-input" value={last} onChange={e => setLast(e.target.value)} maxLength={80} autoComplete="family-name" />)}
          {field('E-mailadres *', <input className="vh-input" type="email" value={email} onChange={e => setEmail(e.target.value)} maxLength={160} autoComplete="email" />)}
          {field('Gsm *', <input className="vh-input" type="tel" value={phone} onChange={e => setPhone(e.target.value)} maxLength={40} autoComplete="tel" />)}
        </div>

        {/* Honeypot tegen bots */}
        <div aria-hidden="true" style={{ position: 'absolute', left: '-9999px', width: 1, height: 1, overflow: 'hidden', opacity: 0, pointerEvents: 'none' }}>
          <label htmlFor="hp-verhuur">Niet invullen</label>
          <input type="text" id="hp-verhuur" name="kriko_hp_verify" tabIndex={-1} autoComplete="off" data-lpignore="true" data-1p-ignore="true" />
        </div>
      </section>

      <section className="vh-form-section">
        <h3 className="vh-form-title">Nog iets?</h3>
        <label className="vh-check">
          <input type="checkbox" checked={campfire} onChange={e => setCampfire(e.target.checked)} />
          <span>We willen graag een kampvuur aanvragen.</span>
        </label>
        {field('Opmerkingen', (
          <textarea className="vh-input" rows={3} maxLength={1500} value={remarks} onChange={e => setRemarks(e.target.value)} />
        ))}
      </section>

      <section className="vh-form-section vh-form-summary">
        {hasPrice && (
          <div className="vh-form-price">
            <ul>
              <li>
                <span>Huur{persons > 0 && nights > 0 ? ` (${estimate.chargedPersons} pers. × ${nightsLabel(nights)})` : ''}</span>
                <span>{formatEuro(estimate.rent)}</span>
              </li>
              {estimate.forfaits.map(f => <li key={f.label}><span>{f.label}</span><span>{formatEuro(f.amount)}</span></li>)}
              <li className="is-total"><span>Geschat totaal</span><strong>{formatEuro(estimate.total)}</strong></li>
            </ul>
            {estimate.deposit > 0 && <p className="vh-form-hint">Plus een waarborg van {formatEuro(estimate.deposit)}. Die krijg je terug, min het verbruik en eventuele schade.</p>}
            {persons > 0 && settings.min_persons > persons && (
              <p className="vh-form-hint">We rekenen minimum {settings.min_persons} personen per nacht.</p>
            )}
          </div>
        )}

        <div className="vh-form-accept">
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

          {error && <p className="vh-form-error" role="alert"><i className="fa-solid fa-circle-exclamation" /> {error}</p>}
          <button type="submit" className="vh-form-submit" disabled={sending}>
            {sending ? <><i className="fa-solid fa-spinner fa-spin" /> Bezig…</> : <><i className="fa-solid fa-paper-plane" /> Aanvraag versturen</>}
          </button>
          <p className="vh-form-hint">Deze nachten staan meteen in optie voor jullie. Het verblijf is pas definitief als het getekende contract terug is.</p>
        </div>
      </section>
    </form>
  )
}
