import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import CopyButton from '@/components/CopyButton'
import AanvraagIntrekken from '@/components/verhuur/AanvraagIntrekken'
import { createAdminClient } from '@/lib/supabase'
import { getSettings } from '@/lib/db'
import {
  ACTIVE_REQUEST_STATUSES,
  RENTAL_REQUEST_COLUMNS,
  REQUEST_STATUS_LABEL,
  computeSettlement,
  formatEuro,
  formatPeriod,
  nightsBetween,
  nightsLabel,
  stayTimesLabel,
  toRentalRequest,
  type RentalRequest,
} from '@/lib/verhuur'

// Statuspagina van één aanvraag. Enkel bereikbaar met de geheime link uit de
// bevestigingsmail; altijd vers (de status verandert in het portaal).
export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Je aanvraag',
  robots: { index: false, follow: false },
}

type Params = { params: Promise<{ token: string }> }

async function load(token: string): Promise<RentalRequest | null> {
  if (!/^[a-f0-9]{32}$/.test(token) || !process.env.SUPABASE_SERVICE_ROLE_KEY) return null
  const { data } = await createAdminClient().from('rental_requests').select(RENTAL_REQUEST_COLUMNS).eq('status_token', token).maybeSingle()
  return data ? toRentalRequest(data as unknown as Record<string, unknown>) : null
}

const STEPS = [
  'Aanvraag ontvangen: de periode staat in optie voor jullie',
  'Goedgekeurd door de verhuurverantwoordelijke',
  'Huurcontract per mail verstuurd',
  'Getekend contract terug: de periode is bevestigd',
  'Verblijf afgerekend met de waarborg',
]

export default async function AanvraagStatusPage({ params }: Params) {
  const { token } = await params
  const [r, settings] = await Promise.all([load(token), getSettings()])
  if (!r) notFound()
  const verhuurEmail = settings?.verhuur_email || 'verhuur@kriko-m.be'

  const closed = !ACTIVE_REQUEST_STATUSES.includes(r.status)
  const reached = ACTIVE_REQUEST_STATUSES.indexOf(r.status)
  const canWithdraw = ['nieuw', 'goedgekeurd', 'contract_verstuurd'].includes(r.status)
  const nights = nightsBetween(r.arrival, r.departure)
  const statusClass = closed ? 'bezet' : r.status === 'bevestigd' || r.status === 'afgehandeld' ? 'te_huur' : 'in_optie'

  return (
    <>
      <section className="tak-hero primair ev-hero">
        <div className="container">
          <span className="hero-eyebrow">Lokaal huren</span>
          <h1 className="tak-hero-title">Aanvraag {r.reference}</h1>
          <p className="ev-hero-meta">
            <span><i className="fa-regular fa-calendar" aria-hidden="true" /> {formatPeriod(r.arrival, r.departure)}</span>
          </p>
        </div>
      </section>

      <section className="section section--no-top">
        <div className="container">
          <div className="ev-form ev-done">
            <div className="ev-card ev-done-card">
              <div className="vh-req-status-head">
                <h2 className="ev-done-title">{r.group_name}</h2>
                <span className={`vh-status vh-status--${statusClass}`}>{REQUEST_STATUS_LABEL[r.status]}</span>
              </div>

              {closed ? (
                <p className="ev-done-sub">
                  {r.status === 'ingetrokken' ? 'Deze aanvraag is ingetrokken.' : 'Deze aanvraag is niet goedgekeurd.'} De periode is niet
                  meer voor jullie vastgehouden. <Link href="/verhuur#beschikbaarheid">Bekijk de vrije periodes</Link>.
                </p>
              ) : (
                <ol className="vh-req-steps">
                  {STEPS.map((step, i) => (
                    <li key={step} className={i <= reached ? 'is-done' : i === reached + 1 ? 'is-current' : ''}>{step}</li>
                  ))}
                </ol>
              )}

              <dl className="vh-req-facts">
                <dt>Periode</dt><dd>{formatPeriod(r.arrival, r.departure)} ({nightsLabel(nights)})</dd>
                {stayTimesLabel(r) && <><dt>Uren</dt><dd>{stayTimesLabel(r)}</dd></>}
                <dt>Groep</dt><dd>{[r.group_name, r.group_city].filter(Boolean).join(', ')}</dd>
                <dt>Aantal</dt><dd>{r.members + r.leaders} personen ({r.members} leden, {r.leaders} leiding)</dd>
                <dt>Contact</dt><dd>{r.contact_first} {r.contact_last}</dd>
                {r.campfire && <><dt>Kampvuur</dt><dd>aangevraagd</dd></>}
                {r.price.total > 0 && <><dt>Geschatte prijs</dt><dd>{formatEuro(r.price.total)}</dd></>}
                {r.price.deposit > 0 && <><dt>Waarborg</dt><dd>{formatEuro(r.price.deposit)}</dd></>}
                {r.settlement_sent_at && (() => {
                  const st = computeSettlement(r)
                  return (
                    <>
                      <dt>Afrekening</dt>
                      <dd>
                        {st.balance >= 0
                          ? `${formatEuro(st.balance)} ${r.deposit_settled ? 'teruggestort' : 'terug te storten aan jullie'}`
                          : r.deposit_settled
                            ? `${formatEuro(-st.balance)} bijbetaald, ontvangen`
                            : `nog ${formatEuro(-st.balance)} te betalen`}
                      </dd>
                    </>
                  )
                })()}
              </dl>
              {r.price.total > 0 && !closed && (
                <p className="vh-req-hint">De definitieve prijs en de betaaltermijnen staan in het huurcontract. Het verbruik (elektriciteit, gas, water) rekenen we na het verblijf af met de waarborg.</p>
              )}

              {canWithdraw && <AanvraagIntrekken token={token} />}
              <p className="vh-req-hint">
                Iets aanpassen of een vraag? Mail naar <CopyButton text={verhuurEmail}>{verhuurEmail}</CopyButton> en vermeld {r.reference}.
              </p>
            </div>
          </div>
        </div>
      </section>
    </>
  )
}
