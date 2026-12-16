import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import CopyButton from '@/components/CopyButton'
import EditableText from '@/components/editing/EditableText'
import AanvraagIntrekken from '@/components/verhuur/AanvraagIntrekken'
import { BUURT, VERTREK } from '@/components/verhuur/verhuurTeksten'
import { createAdminClient } from '@/lib/supabase'
import { getSettings } from '@/lib/db'
import { fetchRentalSettings } from '@/lib/verhuur-db'
import { todayInBrussels } from '@/lib/evenementen'
import {
  ACTIVE_REQUEST_STATUSES,
  RENTAL_REQUEST_COLUMNS,
  REQUEST_STATUS_LABEL,
  computeSettlement,
  formatDateTime,
  formatDayShort,
  formatTime,
  formatEuro,
  formatPeriod,
  nightsBetween,
  nightsLabel,
  stayTimesLabel,
  toRentalRequest,
  type RentalRequest,
  type RequestStatus,
} from '@/lib/verhuur'
import '../../verhuur.css'

// Pagina van de huurder: de stappen van de verhuur bovenaan, daaronder alles wat de groep
// nodig heeft (betalen, verblijf, reglement, buurt, contact). Enkel bereikbaar met de geheime
// link uit de bevestigingsmail; altijd vers (de status verandert in het portaal).
export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Jullie verblijf',
  robots: { index: false, follow: false },
}

type Params = { params: Promise<{ token: string }> }

async function load(token: string): Promise<RentalRequest | null> {
  if (!/^[a-f0-9]{32}$/.test(token) || !process.env.SUPABASE_SERVICE_ROLE_KEY) return null
  const { data } = await createAdminClient().from('rental_requests').select(RENTAL_REQUEST_COLUMNS).eq('status_token', token).maybeSingle()
  return data ? toRentalRequest(data as unknown as Record<string, unknown>) : null
}

const ORDER: RequestStatus[] = ['nieuw', 'goedgekeurd', 'contract_verstuurd', 'bevestigd', 'afgehandeld']
const atLeast = (r: RentalRequest, s: RequestStatus) => ORDER.indexOf(r.status) >= ORDER.indexOf(s)

interface Step { label: string; done: boolean }

function stepsOf(r: RentalRequest): Step[] {
  return [
    { label: 'Ontvangen', done: true },
    { label: 'Goedgekeurd', done: atLeast(r, 'goedgekeurd') },
    { label: 'Contract', done: atLeast(r, 'contract_verstuurd') },
    { label: 'Getekend', done: atLeast(r, 'bevestigd') },
    { label: 'Waarborg betaald', done: r.waarborg_betaald || r.status === 'afgehandeld' },
    { label: 'Huur betaald', done: r.huur_betaald || r.status === 'afgehandeld' },
    { label: 'Afgerekend', done: r.status === 'afgehandeld' || r.deposit_settled },
  ]
}

/** Wat de groep nu moet weten of doen: één titel en één zin. */
function nextOf(r: RentalRequest, today: string, contractDays: number, email: string): { title: string; text: string } {
  const stayed = r.departure <= today
  switch (r.status) {
    case 'nieuw':
      return { title: 'We bekijken jullie aanvraag', text: 'De nachten staan in optie voor jullie. Je krijgt een mail zodra de verhuurverantwoordelijke de aanvraag goedkeurt.' }
    case 'goedgekeurd':
      return { title: 'Goedgekeurd!', text: `Het huurcontract komt binnenkort per mail naar ${email}.` }
    case 'contract_verstuurd':
      return { title: 'Teken het huurcontract', text: `Het contract is per mail verstuurd naar ${email}. Stuur het getekend terug binnen ${contractDays} dagen. Pas dan is jullie verblijf bevestigd.` }
    case 'bevestigd':
      if (stayed) {
        return r.settlement_sent_at
          ? { title: 'De afrekening is verstuurd', text: 'Hieronder zie je wat we van de waarborg aftrekken en wat we terugstorten.' }
          : { title: 'Bedankt voor jullie verblijf', text: 'We maken de afrekening van het verbruik en de waarborg. Je krijgt ze per mail.' }
      }
      if (!r.waarborg_betaald) return { title: 'Betaal de waarborg', text: 'Jullie verblijf is bevestigd. Schrijf nu de waarborg over, daarna de huur. De gegevens staan hieronder.' }
      if (!r.huur_betaald) return { title: 'Betaal de huur', text: 'De waarborg is binnen, bedankt. Schrijf nu de huur over. De gegevens staan hieronder.' }
      return { title: 'Alles is in orde', text: 'Contract en betalingen zijn binnen. Tot binnenkort!' }
    case 'afgehandeld':
      return { title: 'Afgehandeld', text: 'De waarborg is afgerekend. Bedankt en graag tot een volgende keer!' }
    default:
      return { title: '', text: '' }
  }
}

export default async function HuurderPage({ params }: Params) {
  const { token } = await params
  const [r, settings, rates] = await Promise.all([load(token), getSettings(), fetchRentalSettings().catch(() => null)])
  if (!r) notFound()

  const today = todayInBrussels()
  const verhuurEmail = settings?.verhuur_email || 'verhuur@kriko-m.be'
  const address = settings?.contact_address ?? ''
  const mapsUrl = address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}` : ''
  const iban = rates?.bank_iban || ''
  const contractDays = rates?.contract_days || 14

  const closed = !ACTIVE_REQUEST_STATUSES.includes(r.status)
  const approved = !closed && atLeast(r, 'goedgekeurd')
  const canWithdraw = ['nieuw', 'goedgekeurd', 'contract_verstuurd'].includes(r.status)
  const nights = nightsBetween(r.arrival, r.departure)
  const times = stayTimesLabel(r)
  const steps = stepsOf(r)
  const current = steps.findIndex(s => !s.done)
  const next = nextOf(r, today, contractDays, r.contact_email)
  const settlement = r.settlement_sent_at ? computeSettlement(r) : null
  const upcoming = r.departure > today

  return (
    <>
      <section className="tak-hero primair ev-hero">
        <div className="container">
          <span className="hero-eyebrow">Lokaal Scouts Kriko-M · {r.reference}</span>
          <h1 className="tak-hero-title">{r.group_name}</h1>
          <p className="ev-hero-meta">
            <span><i className="fa-regular fa-calendar" aria-hidden="true" /> {formatPeriod(r.arrival, r.departure)} · {nightsLabel(nights)}</span>
          </p>
        </div>
      </section>

      <section className="section section--no-top vhs">
        <div className="container">
          {closed ? (
            <div className="vhs-card vhs-closed">
              <h2>{r.status === 'ingetrokken' ? 'Deze aanvraag is ingetrokken' : 'Deze aanvraag is niet goedgekeurd'}</h2>
              <p>
                De nachten worden niet meer voor jullie vastgehouden. <Link href="/verhuur#beschikbaarheid">Bekijk de vrije data</Link> of
                mail naar <CopyButton text={verhuurEmail}>{verhuurEmail}</CopyButton>.
              </p>
            </div>
          ) : (
            <>
              <ol className="vhs-steps" aria-label="Stappen van de verhuur">
                {steps.map((s, i) => (
                  <li key={s.label} className={s.done ? 'is-done' : i === current ? 'is-current' : ''} aria-current={i === current ? 'step' : undefined}>
                    <span className="vhs-step-dot">{s.done ? <i className="fa-solid fa-check" aria-hidden="true" /> : i + 1}</span>
                    <span className="vhs-step-label">{s.label}</span>
                  </li>
                ))}
              </ol>

              <div className="vhs-next">
                <span className={`vh-status vh-status--${r.status === 'nieuw' || r.status === 'goedgekeurd' || r.status === 'contract_verstuurd' ? 'in_optie' : 'te_huur'}`}>
                  {REQUEST_STATUS_LABEL[r.status]}
                </span>
                <h2>{next.title}</h2>
                <p>{next.text}</p>
              </div>
            </>
          )}

          <div className="vhs-grid">
            <div className="vhs-main">
              {approved && (
                <section className="vhs-card">
                  <h2><i className="fa-solid fa-euro-sign" aria-hidden="true" /> Betalen</h2>
                  <p className="vh-muted">Eerst de waarborg, daarna de huur. De bedragen en termijnen staan in het huurcontract.</p>
                  <ul className="vhs-pay">
                    <li className={r.waarborg_betaald || r.status === 'afgehandeld' ? 'is-ok' : ''}>
                      <span>1. Waarborg</span>
                      <strong>{r.price.deposit > 0 ? formatEuro(r.price.deposit) : 'zie contract'}</strong>
                      <span className="vhs-pay-state">{r.waarborg_betaald || r.status === 'afgehandeld' ? 'Ontvangen' : 'Te betalen'}</span>
                    </li>
                    <li className={r.huur_betaald || r.status === 'afgehandeld' ? 'is-ok' : ''}>
                      <span>2. Huur</span>
                      <strong>{r.price.total > 0 ? formatEuro(r.price.total) : 'zie contract'}</strong>
                      <span className="vhs-pay-state">{r.huur_betaald || r.status === 'afgehandeld' ? 'Ontvangen' : 'Te betalen'}</span>
                    </li>
                    <li className={r.deposit_settled || r.status === 'afgehandeld' ? 'is-ok' : ''}>
                      <span>3. Terugbetaling waarborg</span>
                      <strong>{settlement ? formatEuro(Math.abs(settlement.balance)) : 'na het verblijf'}</strong>
                      <span className="vhs-pay-state">{r.deposit_settled || r.status === 'afgehandeld' ? 'Afgerekend' : 'Na de afrekening'}</span>
                    </li>
                  </ul>
                  {iban && (
                    <dl className="vhs-bank">
                      <div><dt>Rekeningnummer</dt><dd><CopyButton text={iban.replace(/\s+/g, '')}>{iban}</CopyButton></dd></div>
                      <div><dt>Ontvanger</dt><dd>Scouts Kriko-M vzw</dd></div>
                      <div><dt>Mededeling</dt><dd><CopyButton text={r.reference}>{r.reference}</CopyButton></dd></div>
                    </dl>
                  )}
                </section>
              )}

              {settlement && (
                <section className="vhs-card">
                  <h2><i className="fa-solid fa-scale-balanced" aria-hidden="true" /> Afrekening waarborg</h2>
                  <dl className="vhs-settle">
                    <div><dt>Waarborg</dt><dd>{formatEuro(settlement.deposit)}</dd></div>
                    <div><dt>Verbruik (elektriciteit, gas, water)</dt><dd>− {formatEuro(settlement.egw)}</dd></div>
                    {settlement.extra > 0 && <div><dt>Schade en andere kosten</dt><dd>− {formatEuro(settlement.extra)}</dd></div>}
                    <div className="is-total">
                      <dt>{settlement.balance >= 0 ? 'Terug naar jullie' : 'Nog te betalen'}</dt>
                      <dd>{formatEuro(Math.abs(settlement.balance))}</dd>
                    </div>
                  </dl>
                  <p className="vh-muted">
                    Verstuurd op {formatDateTime(r.settlement_sent_at)}.{' '}
                    {r.deposit_settled ? (settlement.balance >= 0 ? 'Het bedrag is teruggestort.' : 'De bijbetaling is ontvangen.') : ''}
                  </p>
                </section>
              )}

              <section className="vhs-card">
                <h2><i className="fa-regular fa-calendar" aria-hidden="true" /> Jullie verblijf</h2>
                <dl className="vhs-facts">
                  <div><dt>Aankomst</dt><dd>{formatDayShort(r.arrival)}{r.arrival_time && `, rond ${formatTime(r.arrival_time)}`}</dd></div>
                  <div><dt>Vertrek</dt><dd>{formatDayShort(r.departure)}{r.departure_time && `, rond ${formatTime(r.departure_time)}`}</dd></div>
                  <div><dt>Groep</dt><dd>{[r.group_name, r.group_type, r.group_city].filter(Boolean).join(', ')}</dd></div>
                  <div><dt>Aantal</dt><dd>{r.members + r.leaders} personen ({r.members} leden, {r.leaders} leiding)</dd></div>
                  <div><dt>Contactpersoon</dt><dd>{r.contact_first} {r.contact_last}</dd></div>
                  {r.campfire && <div><dt>Kampvuur</dt><dd>aangevraagd</dd></div>}
                  {!times && <div><dt>Uren</dt><dd>nog door te geven</dd></div>}
                </dl>
                {upcoming && (
                  <a className="btn btn-outline vhs-ics" href={`/api/verhuur/aanvraag/${token}/ics`}>
                    <i className="fa-regular fa-calendar-plus" aria-hidden="true" /> Zet in je agenda
                  </a>
                )}
              </section>

              {approved && (
                <section className="vhs-card">
                  <h2><i className="fa-solid fa-list-check" aria-hidden="true" /> Voor jullie vertrekken</h2>
                  <ul className="vhs-check">
                    {VERTREK.map(item => (
                      <li key={item.id}>
                        <i className="fa-regular fa-square-check" aria-hidden="true" />
                        <EditableText blockKey={`verhuur.vertrek.${item.id}`} page="verhuur" section="vertrek" defaultValue={item.text} as="span" />
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <section className="vhs-card">
                <h2><i className="fa-solid fa-map-location-dot" aria-hidden="true" /> Ligging en buurt</h2>
                <div className="vhs-buurt">
                  {BUURT.map(({ id, icon, title, text }) => (
                    <article key={id}>
                      <i className={`fas ${icon}`} aria-hidden="true" />
                      <div>
                        <EditableText blockKey={`verhuur.buurt.${id}.title`} page="verhuur" section="buurt" field="title" defaultValue={title} as="h3" />
                        <EditableText blockKey={`verhuur.buurt.${id}.text`} page="verhuur" section="buurt" field="content" defaultValue={text} as="p" multiline />
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            </div>

            <aside className="vhs-side">
              {address && (
                <section className="vhs-card">
                  <h2><i className="fa-solid fa-location-dot" aria-hidden="true" /> Adres</h2>
                  <p>Scouts Kriko-M<br />{address}</p>
                  {mapsUrl && (
                    <a className="btn btn-outline vhs-side-btn" href={mapsUrl} target="_blank" rel="noopener noreferrer">
                      <i className="fa-solid fa-route" aria-hidden="true" /> Route in Google Maps
                    </a>
                  )}
                </section>
              )}

              <section className="vhs-card">
                <h2><i className="fa-solid fa-file-lines" aria-hidden="true" /> Huishoudelijk reglement</h2>
                {rates?.reglement_url ? (
                  <a className="btn btn-outline vhs-side-btn" href={rates.reglement_url} target="_blank" rel="noopener noreferrer">
                    <i className="fa-solid fa-file-pdf" aria-hidden="true" /> Reglement (PDF)
                  </a>
                ) : (
                  <p className="vh-muted">Het reglement krijgen jullie samen met het huurcontract.</p>
                )}
              </section>

              <section className="vhs-card">
                <h2><i className="fa-regular fa-envelope" aria-hidden="true" /> Vragen?</h2>
                <p>Mail naar <CopyButton text={verhuurEmail}>{verhuurEmail}</CopyButton> en vermeld <strong>{r.reference}</strong>.</p>
              </section>

              {canWithdraw && (
                <section className="vhs-card">
                  <AanvraagIntrekken token={token} />
                </section>
              )}
            </aside>
          </div>
        </div>
      </section>
    </>
  )
}
