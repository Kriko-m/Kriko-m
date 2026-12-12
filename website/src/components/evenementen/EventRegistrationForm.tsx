'use client'

import { useMemo, useState } from 'react'
import CopyButton from '@/components/CopyButton'
import { formatPrice } from '@/lib/utils'
import {
  MAX_QTY,
  buildRegistration,
  formatDayLong,
  isValidEmail,
  type EventForm,
  type EventFormSection,
  type PaymentChoice,
  type Quantities,
  type RegistrationLine,
} from '@/lib/evenementen'

interface Result {
  reference: string
  total: number
  jetons: number
  lines: RegistrationLine[]
  payment_choice: PaymentChoice
  bank_iban: string
  bank_holder: string
  confirmation_text: string
  mail_sent: boolean
  /** Andere open formulieren van hetzelfde evenement (bv. Kubb-toernooi bij de BBQ). */
  other_forms?: { slug: string; title: string }[]
}

interface Props {
  form: EventForm
  /** Open voor inschrijvingen (status open en deadline niet voorbij). */
  isOpen: boolean
  /** Voorbeeld in het portaal: alles werkt behalve versturen. */
  preview?: boolean
}

/**
 * Publiek inschrijfformulier voor een evenement. Stijl: klassen ev-* in globals.css,
 * met vaste merkkleuren zodat het voorbeeld in het portaal er hetzelfde uitziet.
 */
export default function EventRegistrationForm({ form, isOpen, preview = false }: Props) {
  const [quantities, setQuantities] = useState<Quantities>({})
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [voornaam, setVoornaam] = useState('')
  const [naam, setNaam] = useState('')
  const [email, setEmail] = useState('')
  const [payment, setPayment] = useState<PaymentChoice>('overschrijving')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<Result | null>(null)
  const [loadedAt] = useState(() => Date.now())

  const summary = useMemo(() => buildRegistration(form, quantities, answers, false), [form, quantities, answers])
  const lines = summary.ok ? summary.value.lines : []
  const total = summary.ok ? summary.value.total : 0
  const jetons = summary.ok ? summary.value.jetons : 0

  function setQty(id: string, value: number) {
    setError('')
    setQuantities(q => ({ ...q, [id]: Math.max(0, Math.min(MAX_QTY, Math.floor(value) || 0)) }))
  }

  function choose(section: EventFormSection, itemId: string | null) {
    setError('')
    setQuantities(q => {
      const next = { ...q }
      for (const it of section.items) next[it.id] = it.id === itemId ? 1 : 0
      return next
    })
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError('')
    if (preview) {
      setError('Dit is een voorbeeld: versturen kan hier niet.')
      return
    }
    const check = buildRegistration(form, quantities, answers, true)
    if (!check.ok) { setError(check.error); return }
    if (!voornaam.trim() || !naam.trim()) { setError('Vul je voornaam en naam in.'); return }
    if (!isValidEmail(email.trim())) { setError('Vul een geldig e-mailadres in, zodat we je een bevestiging kunnen sturen.'); return }

    const fd = new FormData(e.currentTarget)
    setSending(true)
    try {
      const res = await fetch('/api/evenementen/inschrijven', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug: form.slug,
          voornaam, naam, email,
          quantities, answers,
          payment_choice: payment,
          kriko_hp_verify: fd.get('kriko_hp_verify'),
          _sec_token: loadedAt,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error || 'Inschrijven is niet gelukt. Probeer het opnieuw.')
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

  /* ── Bevestiging ─────────────────────────────────────────────────── */
  if (result) {
    const onSite = result.payment_choice === 'ter_plaatse'
    return (
      <div className="ev-form ev-done">
        <div className="ev-card ev-done-card">
          <div className="ev-done-icon" aria-hidden="true"><i className="fa-solid fa-circle-check" /></div>
          <h2 className="ev-done-title">Je bent ingeschreven!</h2>
          <p className="ev-done-sub">
            Inschrijvingsnummer <strong className="ev-mono">{result.reference}</strong>
            {result.mail_sent ? <> &middot; je krijgt zo een bevestiging op <strong>{email}</strong>.</> : '.'}
          </p>

          <ul className="ev-sum-lines">
            {result.lines.map(l => (
              <li key={l.item_id}><span>{l.quantity}&times; {l.name}</span><span>{formatPrice(l.price * l.quantity)}</span></li>
            ))}
          </ul>
          <div className="ev-sum-total"><span>Totaal{result.jetons > 0 ? ` (${result.jetons} jetons)` : ''}</span><strong>{formatPrice(result.total)}</strong></div>

          {result.total > 0 && (onSite ? (
            <div className="ev-pay ev-pay--site">
              <strong>Betalen aan de kassa</strong>
              <p>Je betaalt {formatPrice(result.total)} bij aankomst (cash of Payconiq). Toch liever vooraf overschrijven? Dat kan met de gegevens hieronder.</p>
              <PayDetails iban={result.bank_iban} holder={result.bank_holder} total={result.total} reference={result.reference} />
            </div>
          ) : (
            <div className="ev-pay">
              <strong>Betalen via overschrijving</strong>
              <PayDetails iban={result.bank_iban} holder={result.bank_holder} total={result.total} reference={result.reference} />
              <p className="ev-pay-note">Vermeld zeker de mededeling. Niet betaald voor het evenement? Dan betaal je gewoon aan de kassa.</p>
            </div>
          ))}

          {result.confirmation_text.trim() && <p className="ev-done-extra">{result.confirmation_text}</p>}

          {(result.other_forms ?? []).length > 0 && (
            <div className="ev-done-more">
              {(result.other_forms ?? []).map(f => (
                <a key={f.slug} className="ev-btn ev-btn--ghost" href={`/evenementen/${f.slug}`}>
                  Ook inschrijven: {f.title} <i className="fa-solid fa-arrow-right" aria-hidden="true" />
                </a>
              ))}
            </div>
          )}
        </div>
      </div>
    )
  }

  /* ── Gesloten ────────────────────────────────────────────────────── */
  if (!isOpen && !preview) {
    return (
      <div className="ev-form">
        <div className="ev-card ev-closed">
          <i className="fa-solid fa-lock" aria-hidden="true" />
          <div>
            <strong>De inschrijvingen zijn afgesloten.</strong>
            <p>Wil je toch nog komen? Neem dan rechtstreeks contact op met de groepsleiding.</p>
          </div>
        </div>
      </div>
    )
  }

  /* ── Formulier ───────────────────────────────────────────────────── */
  return (
    <form className="ev-form ev-layout" onSubmit={handleSubmit} noValidate>
      <div className="ev-main">
        {form.intro.trim() && <div className="ev-card ev-intro">{form.intro}</div>}

        {form.sections.map(section => (
          <fieldset key={section.id} className="ev-card ev-section">
            <legend className="ev-section-title">
              {section.title}
              {section.required && section.type !== 'vast' && <span className="ev-required">verplicht</span>}
            </legend>
            {section.description && <p className="ev-section-desc">{section.description}</p>}

            {section.type === 'vast' ? (
              <ul className="ev-items">
                {section.items.map(item => (
                  <li key={item.id} className="ev-item ev-item--fixed is-on">
                    <span className="ev-item-text">
                      <span className="ev-item-name">{item.name}</span>
                      {item.description && <span className="ev-item-desc">{item.description}</span>}
                    </span>
                    <span className="ev-item-price">{formatPrice(item.price)}</span>
                    <span className="ev-fixed-tag">inbegrepen</span>
                  </li>
                ))}
              </ul>
            ) : section.type === 'keuze' ? (
              <div className="ev-choices" role="radiogroup" aria-label={section.title}>
                {!section.required && (
                  <label className={`ev-choice${section.items.every(it => !quantities[it.id]) ? ' is-on' : ''}`}>
                    <input type="radio" name={section.id} checked={section.items.every(it => !quantities[it.id])} onChange={() => choose(section, null)} />
                    <span className="ev-item-text"><span className="ev-item-name">Geen</span></span>
                  </label>
                )}
                {section.items.map(item => {
                  const on = (quantities[item.id] ?? 0) > 0
                  return (
                    <label key={item.id} className={`ev-choice${on ? ' is-on' : ''}`}>
                      <input type="radio" name={section.id} checked={on} onChange={() => choose(section, item.id)} />
                      <span className="ev-item-text">
                        <span className="ev-item-name">{item.name}</span>
                        {item.description && <span className="ev-item-desc">{item.description}</span>}
                      </span>
                      <span className="ev-item-price">{formatPrice(item.price)}</span>
                    </label>
                  )
                })}
              </div>
            ) : (
              <ul className="ev-items">
                {section.items.map(item => {
                  const qty = quantities[item.id] ?? 0
                  return (
                    <li key={item.id} className={`ev-item${qty > 0 ? ' is-on' : ''}`}>
                      <span className="ev-item-text">
                        <span className="ev-item-name">{item.name}</span>
                        {item.description && <span className="ev-item-desc">{item.description}</span>}
                      </span>
                      <span className="ev-item-price">{formatPrice(item.price)}</span>
                      <span className="ev-stepper">
                        <button type="button" onClick={() => setQty(item.id, qty - 1)} disabled={qty <= 0} aria-label={`Eén ${item.name} minder`}>
                          <i className="fa-solid fa-minus" />
                        </button>
                        <input
                          type="number"
                          inputMode="numeric"
                          min={0}
                          max={MAX_QTY}
                          value={qty}
                          onChange={e => setQty(item.id, Number(e.target.value))}
                          onFocus={e => e.target.select()}
                          aria-label={`Aantal ${item.name}`}
                        />
                        <button type="button" onClick={() => setQty(item.id, qty + 1)} disabled={qty >= MAX_QTY} aria-label={`Eén ${item.name} meer`}>
                          <i className="fa-solid fa-plus" />
                        </button>
                      </span>
                    </li>
                  )
                })}
              </ul>
            )}
          </fieldset>
        ))}

        <fieldset className="ev-card ev-section">
          <legend className="ev-section-title">Jouw gegevens</legend>
          <p className="ev-section-desc">Op deze naam staat je inschrijving. Schrijf je in met een groep, gezin of team? Dan volstaat één naam.</p>
          <div className="ev-grid-2">
            <label className="ev-field">
              <span>Voornaam *</span>
              <input className="ev-input" value={voornaam} onChange={e => setVoornaam(e.target.value)} autoComplete="given-name" maxLength={80} />
            </label>
            <label className="ev-field">
              <span>Naam *</span>
              <input className="ev-input" value={naam} onChange={e => setNaam(e.target.value)} autoComplete="family-name" maxLength={80} />
            </label>
          </div>
          <label className="ev-field">
            <span>E-mailadres *</span>
            <input className="ev-input" type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" maxLength={160} />
          </label>

          {form.fields.map(field => (
            <label key={field.id} className="ev-field">
              <span>{field.label}{field.required ? ' *' : ''}</span>
              {field.help && <small>{field.help}</small>}
              {field.type === 'keuze' ? (
                <select className="ev-input" value={answers[field.id] ?? ''} onChange={e => setAnswers(a => ({ ...a, [field.id]: e.target.value }))}>
                  <option value="">Kies…</option>
                  {(field.options ?? []).map(o => <option key={o} value={o}>{o}</option>)}
                </select>
              ) : field.type === 'telefoon' ? (
                <input className="ev-input" type="tel" inputMode="tel" autoComplete="tel" maxLength={30} value={answers[field.id] ?? ''} onChange={e => setAnswers(a => ({ ...a, [field.id]: e.target.value }))} />
              ) : field.type === 'textarea' ? (
                <textarea className="ev-input" rows={3} maxLength={1000} value={answers[field.id] ?? ''} onChange={e => setAnswers(a => ({ ...a, [field.id]: e.target.value }))} />
              ) : (
                <input className="ev-input" maxLength={1000} value={answers[field.id] ?? ''} onChange={e => setAnswers(a => ({ ...a, [field.id]: e.target.value }))} />
              )}
            </label>
          ))}

          {/* Honeypot tegen bots */}
          <div aria-hidden="true" style={{ position: 'absolute', left: '-9999px', width: 1, height: 1, overflow: 'hidden', opacity: 0, pointerEvents: 'none' }}>
            <label htmlFor={`hp-${form.id}`}>Niet invullen</label>
            <input type="text" id={`hp-${form.id}`} name="kriko_hp_verify" tabIndex={-1} autoComplete="off" data-lpignore="true" data-1p-ignore="true" />
          </div>
        </fieldset>
      </div>

      <aside className="ev-side">
        <div className="ev-card ev-summary">
          <h3 className="ev-summary-title">Jouw inschrijving</h3>
          {lines.length === 0 ? (
            <p className="ev-summary-empty">Kies hiernaast wat je wil.</p>
          ) : (
            <ul className="ev-sum-lines">
              {lines.map(l => (
                <li key={l.item_id}><span>{l.quantity}&times; {l.name}</span><span>{formatPrice(l.price * l.quantity)}</span></li>
              ))}
            </ul>
          )}
          <div className="ev-sum-total">
            <span>Totaal{jetons > 0 ? ` (${jetons} jetons)` : ''}</span>
            <strong>{formatPrice(total)}</strong>
          </div>

          {form.allow_pay_on_site && (
            <div className="ev-paychoice" role="radiogroup" aria-label="Betalen">
              <label className={`ev-choice${payment === 'overschrijving' ? ' is-on' : ''}`}>
                <input type="radio" name="payment" checked={payment === 'overschrijving'} onChange={() => setPayment('overschrijving')} />
                <span className="ev-item-text"><span className="ev-item-name">Vooraf overschrijven</span></span>
              </label>
              <label className={`ev-choice${payment === 'ter_plaatse' ? ' is-on' : ''}`}>
                <input type="radio" name="payment" checked={payment === 'ter_plaatse'} onChange={() => setPayment('ter_plaatse')} />
                <span className="ev-item-text"><span className="ev-item-name">Aan de kassa</span><span className="ev-item-desc">cash of Payconiq</span></span>
              </label>
            </div>
          )}

          {error && <p className="ev-error" role="alert"><i className="fa-solid fa-circle-exclamation" /> {error}</p>}

          <button type="submit" className="ev-submit" disabled={sending}>
            {sending ? <><i className="fa-solid fa-spinner fa-spin" /> Bezig…</> : <><i className="fa-solid fa-check" /> Inschrijven</>}
          </button>
          {form.closes_on && <p className="ev-deadline">Inschrijven kan tot en met {formatDayLong(form.closes_on)}.</p>}
        </div>
      </aside>
    </form>
  )
}

function PayDetails({ iban, holder, total, reference }: { iban: string; holder: string; total: number; reference: string }) {
  return (
    <dl className="ev-paydl">
      {holder && <><dt>Begunstigde</dt><dd>{holder}</dd></>}
      <dt>IBAN</dt>
      <dd><CopyButton text={iban.replace(/\s/g, '')} variant="inline"><span className="ev-mono">{iban}</span></CopyButton></dd>
      <dt>Bedrag</dt><dd><strong>{formatPrice(total)}</strong></dd>
      <dt>Mededeling</dt>
      <dd><CopyButton text={reference} variant="inline"><span className="ev-mono">{reference}</span></CopyButton></dd>
    </dl>
  )
}
