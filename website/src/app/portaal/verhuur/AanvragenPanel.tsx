'use client'

import { useState } from 'react'
import type { ToastState } from '../_components/PortaalToast'
import ConfirmDialog from '../_components/ConfirmDialog'
import { EmptyState, PopoverMenu, PortaalModal } from '../_components/ui'
import {
  ACTIVE_REQUEST_STATUSES,
  REQUEST_STATUS_LABEL,
  formatDateTime,
  formatEuro,
  formatPeriod,
  nightsBetween,
  nightsLabel,
  type RentalRequest,
  type RequestStatus,
} from '@/lib/verhuur'

interface Props {
  requests: RentalRequest[]
  bankIban: string
  contractDays: number
  siteUrl: string
  today: string
  onChange: (request: RentalRequest | null, removedId?: string) => void
  onToast: (toast: ToastState) => void
}

type CloseKind = 'geweigerd' | 'ingetrokken'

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
    : `We hebben het getekende contract voor aanvraag ${r.reference} (${period}) niet ontvangen. Daarom hebben we de aanvraag ingetrokken en staat de periode terug vrij voor andere groepen.`
  return [
    `Dag ${r.contact_first},`,
    '',
    body,
    '',
    `Bekijk gerust de andere vrije periodes op ${siteUrl}/verhuur.`,
    '',
    'Vriendelijke groeten,',
    'De verhuurverantwoordelijke van Scouts Kriko-M',
  ].join('\n')
}

export default function AanvragenPanel({ requests, bankIban, contractDays, siteUrl, today, onChange, onToast }: Props) {
  const [busyId, setBusyId] = useState<string | null>(null)
  const [closing, setClosing] = useState<CloseDraft | null>(null)
  const [deleting, setDeleting] = useState<RentalRequest | null>(null)
  const [notes, setNotes] = useState<Record<string, string>>({})

  const open = requests.filter(r => OPEN.includes(r.status))
  const confirmed = requests.filter(r => r.status === 'bevestigd')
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
    setClosing({ request: r, kind, sendMail: true, message: closeMessage(r, kind, siteUrl) })
  }

  async function confirmClose() {
    if (!closing) return
    const { request, kind, sendMail, message } = closing
    const ok = await patch(
      request,
      { status: kind, send_mail: sendMail, mail_message: message },
      `${request.reference}: ${REQUEST_STATUS_LABEL[kind]}. De periode staat terug vrij.`,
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

  // ── Weergave ────────────────────────────────────────────────────────────

  function contractRows(r: RentalRequest): [string, string][] {
    const nights = nightsBetween(r.arrival, r.departure)
    const rows: [string, string][] = [
      ['Contactpersoon', `${r.contact_first} ${r.contact_last}`],
      ['E-mail', r.contact_email],
      ['Gsm', r.contact_phone],
      ['Groep', [r.group_name, r.group_type, r.group_city].filter(Boolean).join(', ')],
      ['Periode', `${formatPeriod(r.arrival, r.departure)} (${nightsLabel(nights)})`],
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
              {formatPeriod(r.arrival, r.departure)} · {nightsLabel(nights)} · {r.members + r.leaders} pers.
              {r.price.total > 0 && ` · ${formatEuro(r.price.total)}`}
            </span>
            <span className="p-muted vhp-req-meta">
              {r.group_type}{r.group_city && `, ${r.group_city}`} · aangevraagd {formatDateTime(r.created_at)}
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

        {(next || r.status === 'nieuw' || (r.status === 'bevestigd' && stayed)) && (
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
            {r.status === 'bevestigd' && stayed && (
              <button type="button" className="p-btn p-btn--secondary p-btn--sm" disabled={busy} onClick={() => setStatus(r, 'afgehandeld')}>
                <i className="fa-solid fa-flag-checkered" /> Afgehandeld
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

        <details className="p-details vhp-req-details">
          <summary>Gegevens en contract</summary>
          <div className="vhp-req-body">
            {renderContract(r)}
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
          <label className="p-check">
            <input type="checkbox" checked={closing.sendMail} onChange={e => set({ sendMail: e.target.checked })} />
            <span>Mail sturen naar {request.contact_email}</span>
          </label>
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
      {requests.length === 0 ? (
        <EmptyState
          icon="fa-solid fa-inbox"
          title="Nog geen aanvragen"
          text="Groepen vragen een vrije periode aan via de knop Aanvragen op de verhuurpagina. Hier volg je ze op."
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
