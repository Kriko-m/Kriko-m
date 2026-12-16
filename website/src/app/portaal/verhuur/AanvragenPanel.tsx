'use client'

import { useState } from 'react'
import type { ToastState } from '../_components/PortaalToast'
import ConfirmDialog from '../_components/ConfirmDialog'
import { EmptyState, IconLabel, PopoverMenu, PortaalModal, TopbarActions } from '../_components/ui'
import { downloadXlsx } from '@/lib/xlsx'
import {
  ACTIVE_REQUEST_STATUSES,
  REQUEST_STATUS_LABEL,
  computeSettlement,
  formatNumber,
  newId,
  readingsFromRates,
  sanitizeCosts,
  sanitizeReadings,
  type EgwRate,
  formatDateTime,
  formatEuro,
  formatPeriod,
  nightsBetween,
  nightsLabel,
  stayTimesLabel,
  type RentalRequest,
  type RequestStatus,
} from '@/lib/verhuur'

interface Props {
  /** Aanvragen = enkel nieuwe; Verhuringen = goedgekeurd tot afgehandeld. */
  view: 'aanvragen' | 'verhuringen'
  /** Meteen open bij het laden (klik op een verhuur in de kalender). */
  initialOpenId?: string | null
  requests: RentalRequest[]
  egwRates: EgwRate[]
  bankIban: string
  contractDays: number
  siteUrl: string
  today: string
  onChange: (request: RentalRequest | null, removedId?: string) => void
  onToast: (toast: ToastState) => void
}

type CloseKind = 'geweigerd' | 'ingetrokken'

/** Afrekening in bewerking: invoer als tekst (komma's toegestaan), omgezet bij bewaren. */
interface SettleDraft {
  request: RentalRequest
  readings: { id: string; label: string; unit: string; price: number; start: string; end: string }[]
  costs: { id: string; label: string; amount: string }[]
}

interface CloseDraft {
  request: RentalRequest
  kind: CloseKind
  sendMail: boolean
  message: string
}

const BADGE: Record<RequestStatus, string> = {
  nieuw: 'p-badge--warning',
  goedgekeurd: 'p-badge--info',
  contract_verstuurd: 'p-badge--info',
  bevestigd: 'p-badge--success',
  afgehandeld: 'p-badge--neutral',
  geweigerd: 'p-badge--danger',
  ingetrokken: 'p-badge--neutral',
}

/** De volgende stap van een aanvraag als één knop. */
const NEXT: Partial<Record<RequestStatus, { status: RequestStatus; label: string; icon: string }>> = {
  nieuw: { status: 'goedgekeurd', label: 'Goedkeuren', icon: 'fa-solid fa-check' },
  goedgekeurd: { status: 'contract_verstuurd', label: 'Contract verstuurd', icon: 'fa-solid fa-paper-plane' },
  contract_verstuurd: { status: 'bevestigd', label: 'Getekend contract ontvangen', icon: 'fa-solid fa-file-signature' },
}

/** Statussen van een verhuur (na goedkeuren, voor afgehandeld). */
const RENTAL: RequestStatus[] = ['goedgekeurd', 'contract_verstuurd', 'bevestigd']

const MON = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec']
const MONTH_LONG = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december']
const WD = ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za']

function dateParts(d: string) {
  const [y, m, day] = d.split('-').map(Number)
  return { y, m, day, wd: new Date(Date.UTC(y, m - 1, day)).getUTCDay() }
}

/** "25–27 dec" of "30 dec – 2 jan": groot in de lijst. */
function bigDates(arrival: string, departure: string): string {
  const a = dateParts(arrival)
  const b = dateParts(departure)
  return a.m === b.m && a.y === b.y
    ? `${a.day}–${b.day} ${MON[b.m - 1]}`
    : `${a.day} ${MON[a.m - 1]} – ${b.day} ${MON[b.m - 1]}`
}

function monthTitle(ym: string): string {
  const [y, m] = ym.split('-').map(Number)
  return `${MONTH_LONG[m - 1]} ${y}`
}

const byArrival = (a: RentalRequest, b: RentalRequest) => a.arrival.localeCompare(b.arrival)
const byArrivalDesc = (a: RentalRequest, b: RentalRequest) => b.arrival.localeCompare(a.arrival)

function daysSince(iso: string | null, today: string): number {
  if (!iso) return 0
  const then = Date.parse(iso.slice(0, 10) + 'T00:00:00Z')
  const now = Date.parse(today + 'T00:00:00Z')
  return Math.max(0, Math.round((now - then) / 86400000))
}

function closeMessage(r: RentalRequest, kind: CloseKind, siteUrl: string): string {
  const period = formatPeriod(r.arrival, r.departure)
  const body = kind === 'geweigerd'
    ? `Bedankt voor jullie aanvraag ${r.reference} om ons lokaal te huren van ${period}. Helaas kunnen we deze aanvraag niet goedkeuren.`
    : `We hebben het getekende contract voor aanvraag ${r.reference} (${period}) niet ontvangen. Daarom hebben we de aanvraag ingetrokken en staan die nachten terug vrij voor andere groepen.`
  return [
    `Dag ${r.contact_first},`,
    '',
    body,
    '',
    `Bekijk gerust de andere vrije data op ${siteUrl}/verhuur.`,
    '',
    'Vriendelijke groeten,',
    'De verhuurverantwoordelijke van Scouts Kriko-M',
  ].join('\n')
}

const numText = (n: number | null) => (n === null ? '' : String(n).replace('.', ','))

export default function AanvragenPanel({ view, initialOpenId = null, requests, egwRates, bankIban, contractDays, siteUrl, today, onChange, onToast }: Props) {
  const [busyId, setBusyId] = useState<string | null>(null)
  const [settling, setSettling] = useState<SettleDraft | null>(null)
  const years = [...new Set(requests.filter(r => ['bevestigd', 'afgehandeld'].includes(r.status)).map(r => r.arrival.slice(0, 4)))].sort().reverse()
  const [exportYear, setExportYear] = useState(years[0] ?? today.slice(0, 4))
  const [closing, setClosing] = useState<CloseDraft | null>(null)
  const [deleting, setDeleting] = useState<RentalRequest | null>(null)
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [selectedId, setSelectedId] = useState<string | null>(initialOpenId)

  // Aanvragen: nieuw (eerstvolgende verblijf eerst) + archief geweigerd/ingetrokken.
  const inbox = requests.filter(r => r.status === 'nieuw').sort(byArrival)
  const refused = requests.filter(r => r.status === 'geweigerd' || r.status === 'ingetrokken').sort(byArrivalDesc)
  // Verhuringen: voorbij en nog niet afgehandeld bovenaan, dan de komende per maand, dan het archief.
  const rentals = requests.filter(r => RENTAL.includes(r.status))
  const toSettle = rentals.filter(r => r.departure <= today).sort(byArrival)
  const upcoming = rentals.filter(r => r.departure > today).sort(byArrival)
  const done = requests.filter(r => r.status === 'afgehandeld').sort(byArrivalDesc)
  const byMonth: [string, RentalRequest[]][] = []
  for (const r of upcoming) {
    const ym = r.arrival.slice(0, 7)
    const last = byMonth[byMonth.length - 1]
    if (last && last[0] === ym) last[1].push(r)
    else byMonth.push([ym, [r]])
  }

  function isLate(r: RentalRequest) {
    return r.status === 'contract_verstuurd' && daysSince(r.contract_sent_at, today) > contractDays
  }

  async function patch(r: RentalRequest, body: Record<string, unknown>, success?: string) {
    setBusyId(r.id)
    try {
      const res = await fetch(`/api/admin/verhuur/aanvragen/${r.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        onToast({ type: 'error', text: data.error || 'Bewaren mislukt.' })
        return false
      }
      onChange(data.request as RentalRequest)
      let text = success
      if (data.watchers_notified) text = `${text ?? 'Bewaard.'} ${data.watchers_notified} wachtende(n) kregen een mail.`
      if (data.mail_sent === false) text = `${text ?? 'Bewaard.'} De mail naar de groep kon niet vertrekken.`
      if (text) onToast({ type: data.mail_sent === false ? 'error' : 'success', text })
      return true
    } catch {
      onToast({ type: 'error', text: 'Geen verbinding.' })
      return false
    } finally {
      setBusyId(null)
    }
  }

  function setStatus(r: RentalRequest, status: RequestStatus) {
    const text = status === 'goedgekeurd'
      ? `${r.reference} goedgekeurd. Stuur nu het contract; de verhuur staat voortaan bij Verhuringen.`
      : `${r.reference}: ${REQUEST_STATUS_LABEL[status]}.`
    return patch(r, { status }, text)
  }

  function startClose(r: RentalRequest, kind: CloseKind) {
    // Een manuele boeking heeft geen mailadres: dan gaat er nooit een mail.
    setClosing({ request: r, kind, sendMail: !r.manual && !!r.contact_email, message: closeMessage(r, kind, siteUrl) })
  }

  async function confirmClose() {
    if (!closing) return
    const { request, kind, sendMail, message } = closing
    const ok = await patch(
      request,
      { status: kind, send_mail: sendMail, mail_message: message },
      `${request.reference}: ${REQUEST_STATUS_LABEL[kind]}. De nachten staan terug vrij.`,
    )
    if (ok) setClosing(null)
  }

  async function remove() {
    if (!deleting) return
    const target = deleting
    setDeleting(null)
    const res = await fetch(`/api/admin/verhuur/aanvragen/${target.id}`, { method: 'DELETE' })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      onToast({ type: 'error', text: data.error || 'Verwijderen mislukt.' })
      return
    }
    onChange(null, target.id)
    if (selectedId === target.id) setSelectedId(null)
    onToast({ type: 'success', text: `${target.reference} verwijderd.` })
  }

  async function copy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text)
      onToast({ type: 'success', text: `${label} gekopieerd.` })
    } catch {
      onToast({ type: 'error', text: 'Kopiëren lukte niet.' })
    }
  }

  // ── Afrekening ──────────────────────────────────────────────────────────

  function openSettlement(r: RentalRequest) {
    const readings = r.meter_readings.length ? r.meter_readings : readingsFromRates(egwRates)
    setSettling({
      request: r,
      readings: readings.map(m => ({ id: m.id, label: m.label, unit: m.unit, price: m.price, start: numText(m.start), end: numText(m.end) })),
      costs: r.extra_costs.map(c => ({ id: c.id, label: c.label, amount: numText(c.amount) })),
    })
  }

  async function saveSettlement() {
    if (!settling) return
    const ok = await patch(
      settling.request,
      { meter_readings: settling.readings, extra_costs: settling.costs },
      'Afrekening bewaard.',
    )
    if (ok) setSettling(null)
  }

  async function mailSettlement(r: RentalRequest) {
    setBusyId(r.id)
    try {
      const res = await fetch(`/api/admin/verhuur/aanvragen/${r.id}/afrekening`, { method: 'POST' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        onToast({ type: 'error', text: data.error || 'Mailen mislukt.' })
        return
      }
      onChange(data.request as RentalRequest)
      onToast({ type: 'success', text: `Afrekening gemaild naar ${r.contact_email}.` })
    } catch {
      onToast({ type: 'error', text: 'Geen verbinding.' })
    } finally {
      setBusyId(null)
    }
  }

  function exportYearXlsx() {
    const list = requests
      .filter(r => ['bevestigd', 'afgehandeld'].includes(r.status) && r.arrival.startsWith(exportYear))
      .sort((a, b) => a.arrival.localeCompare(b.arrival))
    const headers = [
      'Nummer', 'Status', 'Aankomst', 'Vertrek', 'Nachten', 'Groep', 'Soort', 'Gemeente', 'Leden', 'Leiding', 'Contactpersoon',
      'Huur', 'Forfaits', 'Totaal huur', 'Huur betaald', 'Waarborg', 'Waarborg betaald', 'EGW', 'Schade en kosten',
      'Terug (+) / bij te betalen (-)', 'Afgerekend',
    ]
    const rows = list.map(r => {
      const st = computeSettlement(r)
      return [
        r.reference, REQUEST_STATUS_LABEL[r.status], r.arrival, r.departure, nightsBetween(r.arrival, r.departure),
        r.group_name, r.group_type, r.group_city, r.members, r.leaders, `${r.contact_first} ${r.contact_last}`.trim(),
        r.price.rent, r.price.forfaits.reduce((sum, f) => sum + f.amount, 0), r.price.total, r.huur_betaald ? 'ja' : 'nee',
        st.deposit, r.waarborg_betaald ? 'ja' : 'nee', st.egw, st.extra, st.balance, r.deposit_settled ? 'ja' : 'nee',
      ]
    })
    downloadXlsx(`verhuur-${exportYear}`, `Verhuur ${exportYear}`, headers, rows)
  }

  // ── Weergave ────────────────────────────────────────────────────────────

  function contractRows(r: RentalRequest): [string, string][] {
    const nights = nightsBetween(r.arrival, r.departure)
    const rows: [string, string][] = [
      ['Contactpersoon', `${r.contact_first} ${r.contact_last}`],
      ['E-mail', r.contact_email],
      ['Gsm', r.contact_phone],
      ['Groep', [r.group_name, r.group_type, r.group_city].filter(Boolean).join(', ')],
      ['Verblijf', `${formatPeriod(r.arrival, r.departure)} (${nightsLabel(nights)})`],
      ...(stayTimesLabel(r) ? [['Uren', stayTimesLabel(r)] as [string, string]] : []),
      ['Aantal', `${r.members + r.leaders} personen (${r.members} leden, ${r.leaders} leiding)`],
    ]
    if (r.price.price_pp_night > 0) {
      rows.push(['Huurprijs', `${r.price.charged_persons} × ${nightsLabel(r.price.nights)} × ${formatEuro(r.price.price_pp_night)} = ${formatEuro(r.price.rent)}`])
      for (const f of r.price.forfaits) rows.push([f.label, formatEuro(f.amount)])
      rows.push(['Totaal', formatEuro(r.price.total)])
    }
    if (r.price.deposit > 0) rows.push(['Waarborg', formatEuro(r.price.deposit)])
    rows.push(['Rekeningnummer', bankIban], ['Mededeling', r.reference])
    rows.push(['Kampvuur', r.campfire ? 'ja, aangevraagd' : 'nee'])
    if (r.remarks) rows.push(['Opmerkingen', r.remarks])
    return rows
  }

  function renderContract(r: RentalRequest) {
    const rows = contractRows(r)
    const all = rows.map(([k, v]) => `${k}: ${v}`).join('\n')
    const mailto = `mailto:${encodeURIComponent(r.contact_email)}?subject=${encodeURIComponent(`Huurcontract lokaal Scouts Kriko-M (${r.reference})`)}`
    return (
      <div className="vhp-contract">
        <div className="vhp-contract-head">
          <h4 className="vhp-contract-title">
            {r.status === 'goedgekeurd'
              ? <><i className="fa-solid fa-file-contract" aria-hidden="true" /> Contract sturen naar</>
              : <><i className="fa-regular fa-address-card" aria-hidden="true" /> Gegevens</>}
          </h4>
          <div className="p-row">
            <button type="button" className="p-btn p-btn--ghost p-btn--sm" onClick={() => copy(all, 'Alle gegevens')}>
              <i className="fa-regular fa-copy" /> Alles kopiëren
            </button>
            <a className="p-btn p-btn--secondary p-btn--sm" href={mailto}>
              <i className="fa-regular fa-envelope" /> Mail openen
            </a>
          </div>
        </div>
        <dl className="vhp-kv">
          {rows.map(([k, v]) => (
            <div key={k} className="vhp-kv-row">
              <dt>{k}</dt>
              <dd>
                <span>{v}</span>
                <button type="button" className="p-btn p-btn--ghost p-btn--icon p-btn--sm" aria-label={`${k} kopiëren`} title="Kopiëren" onClick={() => copy(v, k)}>
                  <i className="fa-regular fa-copy" />
                </button>
              </dd>
            </div>
          ))}
        </dl>
      </div>
    )
  }

  // ── Lijst ───────────────────────────────────────────────────────────────

  function renderDates(r: RentalRequest) {
    const a = dateParts(r.arrival)
    const b = dateParts(r.departure)
    return (
      <span className="vhp-item-date">
        <strong>{bigDates(r.arrival, r.departure)}</strong>
        <span>
          {WD[a.wd]} – {WD[b.wd]} · {nightsLabel(nightsBetween(r.arrival, r.departure))}
          {a.y !== Number(today.slice(0, 4)) && ` · ${a.y}`}
        </span>
      </span>
    )
  }

  function renderPeople(r: RentalRequest) {
    if (r.members + r.leaders === 0) return r.manual ? 'Manueel toegevoegd' : 'Aantal niet opgegeven'
    return `${r.members} leden + ${r.leaders} leiding`
  }

  function renderContractState(r: RentalRequest) {
    if (r.status === 'goedgekeurd') return <span className="p-badge p-badge--warning">Niet verstuurd</span>
    if (r.status === 'contract_verstuurd') {
      const days = daysSince(r.contract_sent_at, today)
      return <span className={`p-badge ${isLate(r) ? 'p-badge--danger' : 'p-badge--info'}`}>Verstuurd · {days} d</span>
    }
    return <span className="p-badge p-badge--success">Getekend</span>
  }

  function renderPaid(ok: boolean, label: string) {
    return (
      <span className={`vhp-paid${ok ? ' is-ok' : ''}`}>
        <i className={ok ? 'fa-solid fa-circle-check' : 'fa-regular fa-circle'} aria-hidden="true" /> {label}
        <span className="p-sr-only">{ok ? ' betaald' : ' niet betaald'}</span>
      </span>
    )
  }

  function renderSettleState(r: RentalRequest) {
    const st = computeSettlement(r)
    const started = r.meter_readings.some(m => m.start !== null) || r.extra_costs.length > 0
    if (r.status !== 'bevestigd') return <span className="p-badge p-badge--warning">Contract niet rond</span>
    if (!started || !st.complete) return <span className="p-badge p-badge--warning">Afrekening invullen</span>
    if (!r.settlement_sent_at) return <span className="p-badge p-badge--info">Afrekening mailen</span>
    return (
      <span className="p-badge p-badge--info">
        {st.balance >= 0 ? `${formatEuro(st.balance)} terugstorten` : `${formatEuro(-st.balance)} te ontvangen`}
      </span>
    )
  }

  function renderItem(r: RentalRequest, kind: 'nieuw' | 'komend' | 'voorbij' | 'archief') {
    return (
      <li key={r.id}>
        <button type="button" className={`vhp-item${isLate(r) ? ' is-late' : ''}`} onClick={() => setSelectedId(r.id)}>
          {renderDates(r)}
          <span className="vhp-item-main">
            <strong className="vhp-item-group">{r.group_name}</strong>
            <span className="vhp-item-sub">{[r.group_type, r.group_city].filter(Boolean).join(', ')}</span>
            <span className="vhp-item-sub">{renderPeople(r)}</span>
          </span>
          {kind === 'nieuw' && (
            <span className="vhp-item-cols">
              <span className="vhp-item-col">
                <span className="vhp-item-label">Aangevraagd</span>
                <span>{daysSince(r.created_at, today) === 0 ? 'vandaag' : `${daysSince(r.created_at, today)} d geleden`}</span>
              </span>
            </span>
          )}
          {(kind === 'komend' || kind === 'voorbij') && (
            <span className="vhp-item-cols">
              <span className="vhp-item-col">
                <span className="vhp-item-label">{kind === 'voorbij' ? 'Te doen' : 'Contract'}</span>
                {kind === 'voorbij' ? renderSettleState(r) : renderContractState(r)}
              </span>
              <span className="vhp-item-col">
                <span className="vhp-item-label">Betaald</span>
                <span className="vhp-paids">
                  {renderPaid(r.waarborg_betaald, 'Waarborg')}
                  {renderPaid(r.huur_betaald, 'Huur')}
                </span>
              </span>
            </span>
          )}
          {kind === 'archief' && (
            <span className="vhp-item-cols">
              <span className={`p-badge ${BADGE[r.status]}`}>{REQUEST_STATUS_LABEL[r.status]}</span>
            </span>
          )}
          <i className="fa-solid fa-chevron-right vhp-item-go" aria-hidden="true" />
        </button>
      </li>
    )
  }

  // ── Detail (pop-up) ─────────────────────────────────────────────────────

  function renderMenu(r: RentalRequest) {
    const isActive = ACTIVE_REQUEST_STATUSES.includes(r.status)
    const canDelete = ['geweigerd', 'ingetrokken', 'afgehandeld'].includes(r.status)
    if (!isActive && !canDelete) return null
    return (
      <PopoverMenu label={`Acties voor ${r.reference}`}>
        {close => (
          <>
            {isActive && ACTIVE_REQUEST_STATUSES.filter(s => s !== r.status).map(s => (
              <button key={s} type="button" role="menuitem" className="p-menu-item" onClick={() => { close(); setStatus(r, s) }}>
                Zet op: {REQUEST_STATUS_LABEL[s]}
              </button>
            ))}
            {isActive && r.status !== 'nieuw' && (
              <button type="button" role="menuitem" className="p-menu-item" onClick={() => { close(); startClose(r, 'ingetrokken') }}>
                <i className="fa-solid fa-rotate-left" /> Intrekken
              </button>
            )}
            {isActive && r.status !== 'nieuw' && (
              <button type="button" role="menuitem" className="p-menu-item p-menu-item--danger" onClick={() => { close(); startClose(r, 'geweigerd') }}>
                <i className="fa-solid fa-ban" /> Weigeren
              </button>
            )}
            {canDelete && (
              <button type="button" role="menuitem" className="p-menu-item p-menu-item--danger" onClick={() => { close(); setDeleting(r) }}>
                <i className="fa-solid fa-trash" /> Verwijderen
              </button>
            )}
          </>
        )}
      </PopoverMenu>
    )
  }

  function renderSteps(r: RentalRequest) {
    const steps: { label: string; done: boolean; when: string | null }[] = [
      { label: 'Goedgekeurd', done: true, when: r.approved_at },
      { label: 'Contract verstuurd', done: r.status !== 'goedgekeurd', when: r.contract_sent_at },
      { label: 'Getekend ontvangen', done: r.status === 'bevestigd' || r.status === 'afgehandeld', when: r.confirmed_at },
    ]
    return (
      <ol className="vhp-steps">
        {steps.map(s => (
          <li key={s.label} className={s.done ? 'is-done' : ''}>
            <i className={s.done ? 'fa-solid fa-circle-check' : 'fa-regular fa-circle'} aria-hidden="true" />
            <span>
              <strong>{s.label}</strong>
              {s.done && s.when && <span className="p-muted">{formatDateTime(s.when)}</span>}
            </span>
          </li>
        ))}
      </ol>
    )
  }

  function renderDetail() {
    const r = requests.find(x => x.id === selectedId)
    if (!r) return null
    const next = NEXT[r.status]
    const busy = busyId === r.id
    const late = isLate(r)
    const stayed = r.departure <= today
    const note = notes[r.id] ?? r.note
    const isRental = RENTAL.includes(r.status) || r.status === 'afgehandeld'
    const times = stayTimesLabel(r)
    return (
      <PortaalModal
        size="lg"
        title={r.group_name}
        onClose={() => setSelectedId(null)}
        headerExtra={
          <div className="vhp-detail-actions">
            {r.status === 'nieuw' && (
              <button type="button" className="p-btn p-btn--ghost p-btn--sm" disabled={busy} onClick={() => startClose(r, 'geweigerd')}>
                <i className="fa-solid fa-ban" /> Weigeren
              </button>
            )}
            {next && (
              <button type="button" className="p-btn p-btn--primary p-btn--sm" disabled={busy} onClick={() => setStatus(r, next.status)}>
                <i className={next.icon} /> {next.label}
              </button>
            )}
            {!next && <span className={`p-badge ${BADGE[r.status]}`}>{REQUEST_STATUS_LABEL[r.status]}</span>}
            {renderMenu(r)}
          </div>
        }
      >
        <div className="vhp-detail">
          <div className="vhp-detail-top">
            {renderDates(r)}
            <dl className="vhp-detail-facts">
              <div><dt>Aanvraag</dt><dd>{r.reference}{r.manual && ' · manueel'}</dd></div>
              {times && <div><dt>Uren</dt><dd>{times}</dd></div>}
              <div><dt>Groep</dt><dd>{renderPeople(r)}</dd></div>
              {r.price.total > 0 && <div><dt>Huur</dt><dd>{formatEuro(r.price.total)}{r.price.deposit > 0 && ` + waarborg ${formatEuro(r.price.deposit)}`}</dd></div>}
            </dl>
          </div>

          {late && (
            <div className="p-alert p-alert--warning">
              <i className="fa-solid fa-hourglass-half" />
              <span>Contract al {daysSince(r.contract_sent_at, today)} dagen onderweg (termijn {contractDays} dagen). Bel of mail de groep, of trek de aanvraag in.</span>
            </div>
          )}

          {isRental && (
            <div className="vhp-follow">
              <section className="vhp-follow-col">
                <h3 className="vhp-settle-title">Contract</h3>
                {renderSteps(r)}
              </section>
              <section className="vhp-follow-col">
                <h3 className="vhp-settle-title">Betalingen</h3>
                <label className="p-check">
                  <input type="checkbox" checked={r.waarborg_betaald} disabled={busy || r.status === 'afgehandeld'} onChange={e => patch(r, { waarborg_betaald: e.target.checked })} />
                  <span>Waarborg betaald{r.price.deposit > 0 && ` (${formatEuro(r.price.deposit)})`}</span>
                </label>
                <label className="p-check">
                  <input type="checkbox" checked={r.huur_betaald} disabled={busy || r.status === 'afgehandeld'} onChange={e => patch(r, { huur_betaald: e.target.checked })} />
                  <span>Huur betaald{r.price.total > 0 && ` (${formatEuro(r.price.total)})`}</span>
                </label>
                <p className="p-muted vhp-req-stamps">Waarborg terugstorten doe je bij de afrekening, na het verblijf.</p>
              </section>
            </div>
          )}

          {(r.status === 'bevestigd' || r.status === 'afgehandeld') && renderSettlementSummary(r, stayed, busy)}

          {!r.manual && renderContract(r)}

          <label className="p-field">
            <span className="p-field-label">Interne notitie</span>
            <textarea
              className="p-input"
              rows={2}
              maxLength={1500}
              value={note}
              placeholder="bv. contract verstuurd op 3/1, gebeld op 10/1"
              onChange={e => setNotes(n => ({ ...n, [r.id]: e.target.value }))}
              onBlur={() => { if (note !== r.note) patch(r, { note }, 'Notitie bewaard.') }}
            />
          </label>
          <p className="p-muted vhp-req-stamps">
            {[
              r.manual ? `Manueel toegevoegd ${formatDateTime(r.created_at)}` : `Aangevraagd ${formatDateTime(r.created_at)}`,
              r.closed_at && `${REQUEST_STATUS_LABEL[r.status].toLowerCase()} ${formatDateTime(r.closed_at)}`,
            ].filter(Boolean).join(' · ')}
          </p>
        </div>
      </PortaalModal>
    )
  }

  function renderSettlementSummary(r: RentalRequest, stayed: boolean, busy: boolean) {
    const st = computeSettlement(r)
    const started = r.meter_readings.some(m => m.start !== null) || r.extra_costs.length > 0
    return (
      <div className="vhp-settle">
        <div className="vhp-settle-head">
          <strong><i className="fa-solid fa-scale-balanced" aria-hidden="true" /> Afrekening waarborg</strong>
          {started ? (
            <span className="vhp-settle-sum">
              EGW {formatEuro(st.egw)}{st.extra > 0 && ` · kosten ${formatEuro(st.extra)}`} ·{' '}
              <strong>{st.balance >= 0 ? `terug ${formatEuro(st.balance)}` : `nog te betalen ${formatEuro(-st.balance)}`}</strong>
              {!st.complete && <span className="p-muted"> (meterstanden onvolledig)</span>}
            </span>
          ) : (
            <span className="p-muted">{stayed ? 'Nog niet ingevuld.' : 'Vul bij aankomst de beginstanden van de meters in.'}</span>
          )}
        </div>
        <div className="p-row vhp-req-actions">
          {r.status === 'bevestigd' && (
            <button type="button" className={`p-btn p-btn--sm ${stayed ? 'p-btn--primary' : 'p-btn--secondary'}`} disabled={busy} onClick={() => openSettlement(r)}>
              <i className="fa-solid fa-gauge" /> {stayed ? 'Afrekening invullen' : 'Meterstanden'}
            </button>
          )}
          {started && (
            <a className="p-btn p-btn--ghost p-btn--sm" href={`/api/admin/verhuur/aanvragen/${r.id}/afrekening`} target="_blank" rel="noopener noreferrer">
              <i className="fa-solid fa-file-pdf" /> PDF
            </a>
          )}
          {stayed && st.complete && started && r.contact_email && (
            <button type="button" className="p-btn p-btn--ghost p-btn--sm" disabled={busy} onClick={() => mailSettlement(r)}>
              <i className="fa-regular fa-envelope" /> {r.settlement_sent_at ? 'Opnieuw mailen' : 'Mail naar de groep'}
            </button>
          )}
        </div>
        {r.settlement_sent_at && <p className="p-muted vhp-req-stamps">Gemaild op {formatDateTime(r.settlement_sent_at)}.</p>}
        {stayed && (
          <label className="p-check">
            <input type="checkbox" checked={r.deposit_settled} disabled={busy} onChange={e => patch(r, { deposit_settled: e.target.checked }, e.target.checked ? `${r.reference} afgehandeld.` : `${r.reference} terug op bevestigd.`)} />
            <span>{st.balance >= 0 ? 'Waarborg teruggestort' : 'Bijbetaling ontvangen'}: verhuur afgehandeld</span>
          </label>
        )}
      </div>
    )
  }

  function renderSettleModal() {
    if (!settling) return null
    const { request } = settling
    const preview = computeSettlement({
      price: request.price,
      meter_readings: sanitizeReadings(settling.readings),
      extra_costs: sanitizeCosts(settling.costs),
    })
    const setReading = (id: string, patch: Partial<SettleDraft['readings'][number]>) =>
      setSettling(d => (d ? { ...d, readings: d.readings.map(m => (m.id === id ? { ...m, ...patch } : m)) } : d))
    const setCost = (id: string, patch: Partial<SettleDraft['costs'][number]>) =>
      setSettling(d => (d ? { ...d, costs: d.costs.map(c => (c.id === id ? { ...c, ...patch } : c)) } : d))
    return (
      <PortaalModal
        title={`Afrekening ${request.reference}`}
        onClose={() => setSettling(null)}
        footer={
          <>
            <span className="p-modal-foot-spacer" />
            <button type="button" className="p-btn p-btn--ghost" onClick={() => setSettling(null)}>Annuleren</button>
            <button type="button" className="p-btn p-btn--primary" onClick={saveSettlement} disabled={busyId === request.id}>
              {busyId === request.id ? 'Bezig…' : 'Bewaren'}
            </button>
          </>
        }
      >
        <div className="p-form">
          <p className="p-section-sub">{request.group_name} · {formatPeriod(request.arrival, request.departure)}</p>

          <h3 className="vhp-settle-title">Meterstanden</h3>
          {settling.readings.length === 0 ? (
            <p className="p-muted">Er zijn geen EGW-tarieven ingesteld (tabblad Tarieven en info).</p>
          ) : (
            <div className="vhp-meters">
              {settling.readings.map((m, i) => {
                const line = preview.lines[i]
                return (
                  <div key={m.id} className="vhp-meter">
                    <div className="vhp-meter-label">
                      <strong>{m.label}</strong>
                      <span className="p-muted">{formatEuro(m.price)} per {m.unit}</span>
                    </div>
                    <label className="p-field">
                      <span className="p-field-label">Begin</span>
                      <input className="p-input" inputMode="decimal" value={m.start} onChange={e => setReading(m.id, { start: e.target.value })} />
                    </label>
                    <label className="p-field">
                      <span className="p-field-label">Einde</span>
                      <input className="p-input" inputMode="decimal" value={m.end} onChange={e => setReading(m.id, { end: e.target.value })} />
                    </label>
                    <div className="vhp-meter-result">
                      {line?.complete
                        ? <><span>{formatNumber(line.used)} {m.unit}</span><strong>{formatEuro(line.amount)}</strong></>
                        : <span className="p-muted">{m.start && m.end ? 'Einde lager dan begin' : '—'}</span>}
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          <div className="vhp-settle-costs-head">
            <h3 className="vhp-settle-title">Schade en andere kosten</h3>
            <button type="button" className="p-btn p-btn--secondary p-btn--sm" onClick={() => setSettling(d => (d ? { ...d, costs: [...d.costs, { id: newId('xc'), label: '', amount: '' }] } : d))}>
              <i className="fa-solid fa-plus" /> Kost
            </button>
          </div>
          {settling.costs.length === 0 ? (
            <p className="p-muted">Geen schade of extra kosten.</p>
          ) : (
            <div className="vhp-rows">
              {settling.costs.map(c => (
                <div key={c.id} className="vhp-row vhp-row--cost">
                  <input className="p-input" aria-label="Omschrijving" placeholder="bv. gebroken ruit" value={c.label} onChange={e => setCost(c.id, { label: e.target.value })} />
                  <input className="p-input vhp-num" aria-label="Bedrag in euro" inputMode="decimal" placeholder="0,00" value={c.amount} onChange={e => setCost(c.id, { amount: e.target.value })} />
                  <button type="button" className="p-btn p-btn--ghost p-btn--icon p-btn--sm" aria-label="Kost verwijderen" title="Verwijderen" onClick={() => setSettling(d => (d ? { ...d, costs: d.costs.filter(x => x.id !== c.id) } : d))}>
                    <i className="fa-solid fa-xmark" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <dl className="vhp-settle-total">
            <div><dt>Waarborg</dt><dd>{formatEuro(preview.deposit)}</dd></div>
            <div><dt>Verbruik (EGW)</dt><dd>− {formatEuro(preview.egw)}</dd></div>
            <div><dt>Schade en kosten</dt><dd>− {formatEuro(preview.extra)}</dd></div>
            <div className="is-total">
              <dt>{preview.balance >= 0 ? 'Terug te storten' : 'Nog te betalen door de groep'}</dt>
              <dd>{formatEuro(Math.abs(preview.balance))}</dd>
            </div>
          </dl>
        </div>
      </PortaalModal>
    )
  }

  function renderCloseModal() {
    if (!closing) return null
    const { request, kind } = closing
    const set = (patch: Partial<CloseDraft>) => setClosing(c => (c ? { ...c, ...patch } : c))
    const verb = kind === 'geweigerd' ? 'weigeren' : 'intrekken'
    return (
      <PortaalModal
        title={`${request.reference} ${verb}`}
        onClose={() => setClosing(null)}
        footer={
          <>
            <span className="p-modal-foot-spacer" />
            <button type="button" className="p-btn p-btn--ghost" onClick={() => setClosing(null)}>Annuleren</button>
            <button type="button" className="p-btn p-btn--danger" onClick={confirmClose} disabled={busyId === request.id || (closing.sendMail && !closing.message.trim())}>
              {busyId === request.id ? 'Bezig…' : `Aanvraag ${verb}`}
            </button>
          </>
        }
      >
        <div className="p-form">
          <p className="p-section-sub">
            {formatPeriod(request.arrival, request.departure)} komt meteen terug vrij op de website. Wie gevraagd heeft om
            verwittigd te worden, krijgt een mail. Dit kan je niet ongedaan maken.
          </p>
          {request.contact_email && !request.manual && (
            <label className="p-check">
              <input type="checkbox" checked={closing.sendMail} onChange={e => set({ sendMail: e.target.checked })} />
              <span>Mail sturen naar {request.contact_email}</span>
            </label>
          )}
          {closing.sendMail && (
            <label className="p-field">
              <span className="p-field-label">Bericht</span>
              <textarea className="p-input" rows={10} maxLength={3000} value={closing.message} onChange={e => set({ message: e.target.value })} />
            </label>
          )}
        </div>
      </PortaalModal>
    )
  }

  function renderInbox() {
    return (
      <>
        <section className="p-section">
          <div className="p-section-head">
            <div>
              <h2 className="p-section-title">Nieuwe aanvragen <span className="p-section-count">{inbox.length}</span></h2>
              <p className="p-section-sub">Klik op een aanvraag om alles te zien en ze goed te keuren of te weigeren.</p>
            </div>
          </div>
          {inbox.length === 0 ? (
            <EmptyState
              icon="fa-solid fa-inbox"
              title="Geen nieuwe aanvragen"
              text="Groepen vragen vrije nachten aan op de verhuurpagina. Goedgekeurde aanvragen vind je bij Verhuringen. Boekingen via Kampas of mail voeg je toe in de Kalender."
            />
          ) : (
            <ul className="vhp-list">{inbox.map(r => renderItem(r, 'nieuw'))}</ul>
          )}
        </section>

        {refused.length > 0 && (
          <details className="p-details vhp-past">
            <summary>Geweigerd en ingetrokken <span className="p-section-count">{refused.length}</span></summary>
            <ul className="vhp-list">{refused.map(r => renderItem(r, 'archief'))}</ul>
          </details>
        )}
      </>
    )
  }

  function renderRentals() {
    return (
      <>
        {years.length > 0 && (
          <TopbarActions>
            <select className="p-input vhp-year" aria-label="Jaar voor de export" value={exportYear} onChange={e => setExportYear(e.target.value)}>
              {years.map(y => <option key={y} value={y}>{y}</option>)}
            </select>
            <button type="button" className="p-btn p-btn--secondary" onClick={exportYearXlsx}>
              <IconLabel icon="fa-solid fa-file-excel" label="Exporteren" />
            </button>
          </TopbarActions>
        )}

        {toSettle.length > 0 && (
          <section className="p-section vhp-urgent">
            <div className="p-section-head">
              <div>
                <h2 className="p-section-title">Af te handelen <span className="p-section-count">{toSettle.length}</span></h2>
                <p className="p-section-sub">Voorbije verblijven: meterstanden en kosten invullen, de afrekening mailen en de waarborg terugstorten. Zo snel mogelijk.</p>
              </div>
            </div>
            <ul className="vhp-list">{toSettle.map(r => renderItem(r, 'voorbij'))}</ul>
          </section>
        )}

        <section className="p-section">
          <div className="p-section-head">
            <div>
              <h2 className="p-section-title">Komende verhuringen <span className="p-section-count">{upcoming.length}</span></h2>
              <p className="p-section-sub">Contract sturen, getekend contract en betalingen opvolgen. Klik voor alle gegevens.</p>
            </div>
          </div>
          {byMonth.length === 0 ? (
            <EmptyState
              icon="fa-solid fa-house-flag"
              title="Geen komende verhuringen"
              text="Een aanvraag die je goedkeurt, komt hier te staan tot ze afgehandeld is."
            />
          ) : (
            byMonth.map(([ym, list]) => (
              <div key={ym} className="vhp-month">
                <h3 className="vhp-month-title">{monthTitle(ym)}</h3>
                <ul className="vhp-list">{list.map(r => renderItem(r, 'komend'))}</ul>
              </div>
            ))
          )}
        </section>

        {done.length > 0 && (
          <details className="p-details vhp-past">
            <summary>Afgehandeld <span className="p-section-count">{done.length}</span></summary>
            <ul className="vhp-list">{done.map(r => renderItem(r, 'archief'))}</ul>
          </details>
        )}
      </>
    )
  }

  return (
    <>
      {view === 'aanvragen' ? renderInbox() : renderRentals()}

      {renderDetail()}
      {renderSettleModal()}
      {renderCloseModal()}

      {deleting && (
        <ConfirmDialog
          title="Aanvraag verwijderen"
          message={`${deleting.reference} van ${deleting.group_name} en de contactgegevens worden definitief gewist.`}
          danger
          onConfirm={remove}
          onCancel={() => setDeleting(null)}
        />
      )}
    </>
  )
}
