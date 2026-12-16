'use client'

import { useMemo, useState } from 'react'
import Image from 'next/image'
import CopyButton from '@/components/CopyButton'
import { formatPrice } from '@/lib/utils'
import FormBlockFields from './FormBlockFields'
import {
  afterBlocks,
  buildRegistration,
  formHasPrices,
  formatDayLong,
  formatDateShort,
  isValidEmail,
  type EventForm,
  type FormValues,
  type RegistrationLine,
} from '@/lib/evenementen'

interface Result {
  reference: string
  total: number
  lines: RegistrationLine[]
  bank_iban: string
  bank_holder: string
  mail_sent: boolean
  /** Andere open formulieren van hetzelfde evenement (bv. Kubb-toernooi bij de BBQ). */
  other_forms?: { slug: string; title: string }[]
}

const CONTACT_EMAIL = 'groepsleiding@kriko-m.be'

/** Wat het formulier van het evenement toont (kalenderitem). */
export interface EventHeader {
  title: string
  date?: string | null
  datum_tot?: string | null
  time?: string | null
  location?: string | null
  banner_image?: string | null
}

interface Props {
  form: EventForm
  event: EventHeader | null
  /** Open voor inschrijvingen (status open en deadline niet voorbij). */
  isOpen: boolean
  /** Niet open: nog niet open (concept) of te laat (gesloten / deadline voorbij). */
  closedReason?: 'nog_niet_open' | 'te_laat'
  /** Voorbeeld in het portaal: alles werkt behalve versturen. */
  preview?: boolean
}

/**
 * Publiek inschrijfformulier in de stijl van Google Forms: banner, kopkaart met titel
 * en uitleg, één kaart per blok, je gegevens en versturen. Stijl: klassen ev-* in
 * globals.css met vaste merkkleuren, zodat het voorbeeld in het portaal hetzelfde is.
 */
export default function EventRegistrationForm({ form, event, isOpen, closedReason = 'te_laat', preview = false }: Props) {
  const [values, setValues] = useState<FormValues>({})
  const [voornaam, setVoornaam] = useState('')
  const [naam, setNaam] = useState('')
  const [email, setEmail] = useState('')
  /** Stap 1: het formulier invullen. Stap 2: overzicht en betaalgegevens, dan pas inschrijven. */
  const [step, setStep] = useState<'formulier' | 'overzicht'>('formulier')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<Result | null>(null)
  const [loadedAt] = useState(() => Date.now())

  const priced = formHasPrices(form)
  const summary = useMemo(() => buildRegistration(form, values, false), [form, values])
  const lines = summary.ok ? summary.value.lines : []
  const answers = summary.ok ? summary.value.answers.filter(a => a.value.trim()) : []
  const total = summary.ok ? summary.value.total : 0

  function setValue(blockId: string, value: unknown) {
    setError('')
    setValues(v => ({ ...v, [blockId]: value }))
  }

  function scrollTop() {
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  /** Stap 1 → 2: eerst alles nakijken, dan het overzicht tonen. */
  function toOverview(): boolean {
    const check = buildRegistration(form, values, true)
    if (!check.ok) { setError(check.error); return false }
    if (!voornaam.trim() || !naam.trim()) { setError('Vul je voornaam en naam in.'); return false }
    if (!isValidEmail(email.trim())) { setError('Vul een geldig e-mailadres in, zodat we je een bevestiging kunnen sturen.'); return false }
    setError('')
    setStep('overzicht')
    scrollTop()
    return true
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError('')
    if (step === 'formulier') { toOverview(); return }
    if (preview) {
      setError('Dit is een voorbeeld: inschrijven kan hier niet.')
      return
    }
    const check = buildRegistration(form, values, true)
    if (!check.ok) { setError(check.error); setStep('formulier'); return }

    const fd = new FormData(e.currentTarget)
    setSending(true)
    try {
      const res = await fetch('/api/evenementen/inschrijven', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug: form.slug,
          voornaam, naam, email,
          values,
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
      scrollTop()
    } catch {
      setError('Geen verbinding. Controleer je internet en probeer opnieuw.')
    } finally {
      setSending(false)
    }
  }

  const when = [formatDateShort(event?.date, event?.datum_tot), event?.time].filter(Boolean).join(' · ')

  function renderGegevens() {
    return (
      <>
        <div className="ev-grid-2 ev-q-body">
          <label className="ev-field">
            <span>Voornaam <span className="ev-req">*</span></span>
            <input className="ev-input" value={voornaam} onChange={e => setVoornaam(e.target.value)} autoComplete="given-name" maxLength={80} />
          </label>
          <label className="ev-field">
            <span>Naam <span className="ev-req">*</span></span>
            <input className="ev-input" value={naam} onChange={e => setNaam(e.target.value)} autoComplete="family-name" maxLength={80} />
          </label>
        </div>
        <label className="ev-field">
          <span>E-mailadres <span className="ev-req">*</span></span>
          <input className="ev-input" type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" maxLength={160} />
        </label>
      </>
    )
  }

  function renderBanner() {
    if (!event?.banner_image) return null
    return (
      <div className="ev-gf-banner">
        <Image src={event.banner_image} alt="" fill priority={!preview} sizes="(max-width: 800px) 100vw, 760px" style={{ objectFit: 'cover' }} />
      </div>
    )
  }

  function renderHead(withIntro: boolean) {
    return (
      <header className="ev-card ev-gf-head">
        {event?.title && event.title !== form.title && <p className="ev-gf-event">{event.title}</p>}
        <h1 className="ev-gf-title">{form.title}</h1>
        {(when || event?.location) && (
          <p className="ev-gf-meta">
            {when && <span><i className="fa-regular fa-calendar" aria-hidden="true" /> {when}</span>}
            {event?.location && (
              preview
                ? <span><i className="fa-solid fa-location-dot" aria-hidden="true" /> {event.location}</span>
                : (
                  <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(event.location)}`} target="_blank" rel="noopener noreferrer">
                    <i className="fa-solid fa-location-dot" aria-hidden="true" /> {event.location}
                  </a>
                )
            )}
          </p>
        )}
        {withIntro && form.intro.trim() && <div className="ev-gf-intro">{form.intro}</div>}
        {withIntro && <p className="ev-gf-req">* verplicht</p>}
      </header>
    )
  }

  /* ── Bevestiging ─────────────────────────────────────────────────── */
  if (result) {
    return (
      <div className="ev-form ev-gf">
        {renderBanner()}
        <div className="ev-card ev-gf-head ev-done-card">
          <div className="ev-done-icon" aria-hidden="true"><i className="fa-solid fa-circle-check" /></div>
          <h1 className="ev-done-title">Je bent ingeschreven!</h1>
          <p className="ev-done-sub">
            Inschrijvingsnummer <strong className="ev-mono">{result.reference}</strong>
            {result.mail_sent ? <> &middot; je krijgt zo een bevestiging op <strong>{email}</strong>.</> : '.'}
          </p>

          {result.lines.length > 0 && (
            <ul className="ev-sum-lines">
              {result.lines.map(l => (
                <li key={`${l.section_id}-${l.item_id}`}><span>{l.quantity}&times; {l.name}</span><span>{l.price > 0 ? formatPrice(l.price * l.quantity) : ''}</span></li>
              ))}
            </ul>
          )}
          {result.total > 0 && (
            <div className="ev-sum-total"><span>Totaal</span><strong>{formatPrice(result.total)}</strong></div>
          )}

          {result.total > 0 && (
            <div className="ev-pay">
              <strong>Gelieve {formatPrice(result.total)} over te schrijven</strong>
              <PayDetails iban={result.bank_iban} holder={result.bank_holder} total={result.total} reference={result.reference} />
              <p className="ev-pay-note">Vermeld zeker de mededeling, zo weten we dat het jouw betaling is.</p>
            </div>
          )}

          {afterBlocks(form.blocks).filter(b => b.title.trim() || b.description.trim()).map(b => (
            <div key={b.id} className="ev-done-extra">
              {b.title.trim() && <strong className="ev-done-extra-title">{b.title}</strong>}
              {b.description.trim() && <p>{b.description}</p>}
            </div>
          ))}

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

  /* ── Niet open: nog niet open of te laat ──────────────────────────── */
  if (!isOpen && !preview) {
    const early = closedReason === 'nog_niet_open'
    return (
      <div className="ev-form ev-gf">
        {renderBanner()}
        {renderHead(false)}
        <div className={`ev-card ev-closed${early ? ' ev-closed--early' : ''}`}>
          <i className={early ? 'fa-regular fa-clock' : 'fa-solid fa-hourglass-end'} aria-hidden="true" />
          <div>
            {early ? (
              <>
                <strong>De inschrijvingen zijn nog niet open.</strong>
                <p>Je bent er vroeg bij! Kom later nog eens terug: zodra je kunt inschrijven, staat het formulier op deze pagina.</p>
              </>
            ) : (
              <>
                <strong>Oei, je bent te laat!</strong>
                <p>De inschrijvingen zijn afgesloten. Wil je toch nog komen? Neem dan contact op met de groepsleiding:</p>
                <p className="ev-closed-contact">
                  <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
                  <CopyButton text={CONTACT_EMAIL} variant="inline">kopiëren</CopyButton>
                </p>
              </>
            )}
          </div>
        </div>
      </div>
    )
  }

  /* ── Stap 2: overzicht ───────────────────────────────────────────── */
  function renderOverview() {
    return (
      <section className="ev-card ev-gf-sum ev-review" aria-label="Overzicht van je inschrijving">
        <div className="ev-steps" aria-hidden="true"><span>1. Formulier</span><span className="is-on">2. Overzicht</span></div>
        <h2 className="ev-review-title">Kijk je inschrijving na</h2>
        <dl className="ev-review-who">
          <dt>Naam</dt><dd>{voornaam} {naam}</dd>
          <dt>E-mail</dt><dd>{email}</dd>
          {answers.map(a => <FragmentRow key={a.id} label={a.label} value={a.value} />)}
        </dl>
        {lines.length > 0 && (
          <ul className="ev-sum-lines">
            {lines.map(l => (
              <li key={`${l.section_id}-${l.item_id}`}><span>{l.quantity}&times; {l.name}</span><span>{l.price > 0 ? formatPrice(l.price * l.quantity) : ''}</span></li>
            ))}
          </ul>
        )}
        {priced && (
          <>
            <div className="ev-sum-total"><span>Totaal</span><strong>{formatPrice(total)}</strong></div>
            {total > 0 && (
              <div className="ev-pay">
                <strong>Gelieve {formatPrice(total)} over te schrijven</strong>
                <p>naar <span className="ev-mono">{form.bank_iban}</span>. De mededeling (je inschrijvingsnummer) krijg je meteen na het inschrijven, ook per mail.</p>
              </div>
            )}
          </>
        )}

        {error && <p className="ev-error" role="alert"><i className="fa-solid fa-circle-exclamation" /> {error}</p>}

        <div className="ev-review-actions">
          <button type="button" className="ev-btn ev-btn--ghost" onClick={() => { setError(''); setStep('formulier'); scrollTop() }}>
            <i className="fa-solid fa-arrow-left" aria-hidden="true" /> Vorige
          </button>
          <button type="submit" className="ev-submit" disabled={sending}>
            {sending ? <><i className="fa-solid fa-spinner fa-spin" /> Bezig…</> : <><i className="fa-solid fa-check" /> Inschrijven</>}
          </button>
        </div>
        <p className="ev-deadline">Pas na &lsquo;Inschrijven&rsquo; is je inschrijving bevestigd.</p>
      </section>
    )
  }

  /* ── Stap 1: formulier ───────────────────────────────────────────── */
  return (
    <form className="ev-form ev-gf" onSubmit={handleSubmit} noValidate>
      {renderBanner()}
      {renderHead(step === 'formulier')}

      {/* Honeypot tegen bots */}
      <div aria-hidden="true" style={{ position: 'absolute', left: '-9999px', width: 1, height: 1, overflow: 'hidden', opacity: 0, pointerEvents: 'none' }}>
        <label htmlFor={`hp-${form.id}`}>Niet invullen</label>
        <input type="text" id={`hp-${form.id}`} name="kriko_hp_verify" tabIndex={-1} autoComplete="off" data-lpignore="true" data-1p-ignore="true" />
      </div>

      {step === 'overzicht' ? renderOverview() : (
        <>
          <FormBlockFields blocks={form.blocks} values={values} onChange={setValue} renderGegevens={renderGegevens} />

          <section className="ev-card ev-gf-sum" aria-label="Verder">
            {priced && (
              <div className="ev-sum-total">
                <span>Totaal</span>
                <strong>{formatPrice(total)}</strong>
              </div>
            )}

            {error && <p className="ev-error" role="alert"><i className="fa-solid fa-circle-exclamation" /> {error}</p>}

            <button type="submit" className="ev-submit">
              Verder <i className="fa-solid fa-arrow-right" aria-hidden="true" />
            </button>
            {form.closes_on && <p className="ev-deadline">Inschrijven kan tot en met {formatDayLong(form.closes_on)}.</p>}
          </section>
        </>
      )}
    </form>
  )
}

function FragmentRow({ label, value }: { label: string; value: string }) {
  return <><dt>{label}</dt><dd>{value}</dd></>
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
