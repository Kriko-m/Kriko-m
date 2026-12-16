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
  contract_verstuurd: { status: 'bevestigd', label: 'Contract terug: bevestigen', icon: 'fa-solid fa-file-signature' },
}

const OPEN: RequestStatus[] = ['nieuw', 'goedgekeurd', 'contract_verstuurd']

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

export default function AanvragenPanel({ requests, egwRates, bankIban, contractDays, siteUrl, today, onChange, onToast }: Props) {
  const [busyId, setBusyId] = useState<string | null>(null)
  const [settling, setSettling] = useState<SettleDraft | null>(null)
  const years = [...new Set(requests.filter(r => ['bevestigd', 'afgehandeld'].includes(r.status)).map(r => r.arrival.slice(0, 4)))].sort().reverse()
  const [exportYear, setExportYear] = useState(years[0] ?? today.slice(0, 4))
  const [closing, setClosing] = useState<CloseDraft | null>(null)
  const [deleting, setDeleting] = useState<RentalRequest | null>(null)
  const [notes, setNotes] = useState<Record<string, string>>({})

  const open = requests.filter(r => OPEN.includes(r.status))
  const toSettle = requests.filter(r => r.status === 'bevestigd' && r.departure <= today)
  const confirmed = requests.filter(r => r.status === 'bevestigd' && r.departure > today)
  const archive = requests
    .filter(r => !OPEN.includes(r.status) && r.status !== 'bevestigd')
    .sort((a, b) => b.arrival.localeCompare(a.arrival))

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
    return patch(r, { status }, `${r.reference}: ${REQUEST_STATUS_LABEL[status]}.`)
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
          <h4 className="vhp-contract-title"><i className="fa-solid fa-file-contract" aria-hidden="true" /> Contract sturen naar</h4>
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

  function renderRequest(r: RentalRequest) {
    const nights = nightsBetween(r.arrival, r.departure)
    const next = NEXT[r.status]
    const busy = busyId === r.id
    const sentDays = daysSince(r.contract_sent_at, today)
    const late = r.status === 'contract_verstuurd' && sentDays > contractDays
    const isActive = ACTIVE_REQUEST_STATUSES.includes(r.status)
    const canDelete = ['geweigerd', 'ingetrokken', 'afgehandeld'].includes(r.status)
    const stayed = r.departure <= today
    const note = notes[r.id] ?? r.note
    return (
      <li key={r.id} className={`p-card vhp-req${late ? ' is-late' : ''}`}>
        <div className="vhp-req-head">
          <div className="vhp-req-main">
            <span className="vhp-req-title">
              <strong>{r.group_name}</strong>
              <span className="p-muted vhp-req-ref">{r.reference}</span>
            </span>
            <span className="vhp-req-meta">
              {formatPeriod(r.arrival, r.departure)} · {nightsLabel(nights)}
              {r.members + r.leaders > 0 && ` · ${r.members + r.leaders} pers.`}
              {r.price.total > 0 && ` · ${formatEuro(r.price.total)}`}
            </span>
            <span className="p-muted vhp-req-meta">
              {r.manual
                ? <><i className="fa-solid fa-pen-to-square" aria-hidden="true" /> Manueel toegevoegd {formatDateTime(r.created_at)}</>
                : <>{r.group_type}{r.group_city && `, ${r.group_city}`} · aangevraagd {formatDateTime(r.created_at)}</>}
            </span>
          </div>
          <div className="vhp-req-side">
            <span className={`p-badge ${BADGE[r.status]}`}>{REQUEST_STATUS_LABEL[r.status]}</span>
            <PopoverMenu label={`Acties voor ${r.reference}`}>
              {close => (
                <>
                  {isActive && ACTIVE_REQUEST_STATUSES.filter(s => s !== r.status).map(s => (
                    <button key={s} type="button" role="menuitem" className="p-menu-item" onClick={() => { close(); setStatus(r, s) }}>
                      Zet op: {REQUEST_STATUS_LABEL[s]}
                    </button>
                  ))}
                  {isActive && (
                    <>
                      <button type="button" role="menuitem" className="p-menu-item" onClick={() => { close(); startClose(r, 'ingetrokken') }}>
                        <i className="fa-solid fa-rotate-left" /> Intrekken
                      </button>
                      <button type="button" role="menuitem" className="p-menu-item p-menu-item--danger" onClick={() => { close(); startClose(r, 'geweigerd') }}>
                        <i className="fa-solid fa-ban" /> Weigeren
                      </button>
                    </>
                  )}
                  {canDelete && (
                    <button type="button" role="menuitem" className="p-menu-item p-menu-item--danger" onClick={() => { close(); setDeleting(r) }}>
                      <i className="fa-solid fa-trash" /> Verwijderen
                    </button>
                  )}
                </>
              )}
            </PopoverMenu>
          </div>
        </div>

        {late && (
          <div className="p-alert p-alert--warning">
            <i className="fa-solid fa-hourglass-half" />
            <span>Contract al {sentDays} dagen onderweg (termijn {contractDays} dagen). Bel of mail de groep, of trek de aanvraag in.</span>
          </div>
        )}

        {(next || r.status === 'nieuw') && (
          <div className="p-row vhp-req-actions">
            {next && (
              <button type="button" className="p-btn p-btn--primary p-btn--sm" disabled={busy} onClick={() => setStatus(r, next.status)}>
                <i className={next.icon} /> {next.label}
              </button>
            )}
            {r.status === 'nieuw' && (
              <button type="button" className="p-btn p-btn--ghost p-btn--sm" disabled={busy} onClick={() => startClose(r, 'geweigerd')}>
                <i className="fa-solid fa-ban" /> Weigeren
              </button>
            )}
            {late && (
              <button type="button" className="p-btn p-btn--ghost p-btn--sm" disabled={busy} onClick={() => startClose(r, 'ingetrokken')}>
                <i className="fa-solid fa-rotate-left" /> Intrekken
              </button>
            )}

          </div>
        )}

        {isActive && (
          <div className="vhp-req-pay">
            <label className="p-check">
              <input type="checkbox" checked={r.huur_betaald} disabled={busy} onChange={e => patch(r, { huur_betaald: e.target.checked })} />
              <span>Huur betaald</span>
            </label>
            <label className="p-check">
              <input type="checkbox" checked={r.waarborg_betaald} disabled={busy} onChange={e => patch(r, { waarborg_betaald: e.target.checked })} />
              <span>Waarborg betaald</span>
            </label>
          </div>
        )}

        {(r.status === 'bevestigd' || r.status === 'afgehandeld') && renderSettlementSummary(r, stayed, busy)}

        <details className="p-details vhp-req-details">
          <summary>{r.manual ? 'Notitie' : 'Gegevens en contract'}</summary>
          <div className="vhp-req-body">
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
                r.approved_at && `Goedgekeurd ${formatDateTime(r.approved_at)}`,
                r.contract_sent_at && `contract verstuurd ${formatDateTime(r.contract_sent_at)}`,
                r.confirmed_at && `bevestigd ${formatDateTime(r.confirmed_at)}`,
                r.closed_at && `${REQUEST_STATUS_LABEL[r.status].toLowerCase()} ${formatDateTime(r.closed_at)}`,
              ].filter(Boolean).join(' · ')}
            </p>
          </div>
        </details>
      </li>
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
      {requests.length === 0 ? (
        <EmptyState
          icon="fa-solid fa-inbox"
          title="Nog geen aanvragen"
          text="Groepen vragen vrije nachten aan op de verhuurpagina. Hier volg je ze op. Boekingen via Kampas of mail voeg je toe in de Kalender."
        />
      ) : (
        <>
          <section className="p-section">
            <div className="p-section-head">
              <div>
                <h2 className="p-section-title">Op te volgen <span className="p-section-count">{open.length}</span></h2>
                <p className="p-section-sub">Goedkeuren, contract per mail sturen, en bevestigen als het getekende contract terug is.</p>
              </div>
            </div>
            {open.length === 0 ? <p className="p-muted">Niets op te volgen.</p> : <ul className="vhp-list">{open.map(renderRequest)}</ul>}
          </section>

          {toSettle.length > 0 && (
            <section className="p-section">
              <div className="p-section-head">
                <div>
                  <h2 className="p-section-title">Af te rekenen <span className="p-section-count">{toSettle.length}</span></h2>
                  <p className="p-section-sub">Meterstanden en kosten invullen, de afrekening mailen, en afvinken als de waarborg teruggestort is.</p>
                </div>
              </div>
              <ul className="vhp-list">{toSettle.map(renderRequest)}</ul>
            </section>
          )}

          {confirmed.length > 0 && (
            <section className="p-section">
              <div className="p-section-head">
                <h2 className="p-section-title">Bevestigd <span className="p-section-count">{confirmed.length}</span></h2>
              </div>
              <ul className="vhp-list">{confirmed.map(renderRequest)}</ul>
            </section>
          )}

          {archive.length > 0 && (
            <details className="p-details vhp-past">
              <summary>Archief <span className="p-section-count">{archive.length}</span></summary>
              <ul className="vhp-list">{archive.map(renderRequest)}</ul>
            </details>
          )}
        </>
      )}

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
