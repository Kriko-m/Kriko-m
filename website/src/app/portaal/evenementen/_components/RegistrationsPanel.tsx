'use client'

import { useMemo, useState, type CSSProperties } from 'react'
import ConfirmDialog from '../../_components/ConfirmDialog'
import PortaalToast, { type ToastState } from '../../_components/PortaalToast'
import { EmptyState, IconLabel, PopoverMenu, PortaalModal, Tabs } from '../../_components/ui'
import { formatPrice } from '@/lib/utils'
import { downloadXlsx } from '@/lib/xlsx'
import FormBlockFields from '@/components/evenementen/FormBlockFields'
import {
  PAID_VIA_LABEL,
  PAYMENT_CHOICE_LABEL,
  REGISTRATION_STATUS_LABEL,
  buildRegistration,
  formHasPrices,
  isChoice,
  valuesOf,
  type EventForm,
  type FormValues,
  type EventRegistration,
  type PaidVia,
  type PaymentChoice,
  type RegistrationStatus,
} from '@/lib/evenementen'
import { answerColumns, byName, cellOf, registrationSheet } from '@/lib/evenementen-table'

interface Props {
  form: EventForm
  initialRegistrations: EventRegistration[]
  initialSheetToken: string
  siteUrl: string
}

type StatusFilter = 'alle' | RegistrationStatus
type PayFilter = 'alle' | PaymentChoice
type SortKey = 'naam' | 'nummer' | 'nieuwste'

interface Draft {
  id: string | null
  voornaam: string
  naam: string
  email: string
  values: FormValues
  payment_choice: PaymentChoice
  status: RegistrationStatus
  paid_via: PaidVia | ''
  note: string
}

function emptyDraft(): Draft {
  return { id: null, voornaam: '', naam: '', email: '', values: {}, payment_choice: 'ter_plaatse', status: 'open', paid_via: '', note: '' }
}

function draftOf(form: EventForm, r: EventRegistration): Draft {
  return {
    id: r.id, voornaam: r.voornaam, naam: r.naam, email: r.email,
    values: valuesOf(form, r),
    payment_choice: r.payment_choice, status: r.status, paid_via: r.paid_via ?? '', note: r.note,
  }
}

function statusBadge(r: EventRegistration, priced: boolean) {
  if (r.status === 'betaald') return <span className="p-badge p-badge--success">Betaald{r.paid_via ? ` · ${PAID_VIA_LABEL[r.paid_via]}` : ''}</span>
  if (r.status === 'geannuleerd') return <span className="p-badge p-badge--neutral">Geannuleerd</span>
  return priced ? <span className="p-badge p-badge--warning">Niet betaald</span> : <span className="p-badge p-badge--info">Ingeschreven</span>
}

const plural = (n: number, one: string, more: string) => (n === 1 ? one : more)

function normalize(s: string) {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

export default function RegistrationsPanel({ form, initialRegistrations, initialSheetToken, siteUrl }: Props) {
  const [regs, setRegs] = useState(initialRegistrations)
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('alle')
  const [payFilter, setPayFilter] = useState<PayFilter>('alle')
  const [sort, setSort] = useState<SortKey>('naam')
  const [draft, setDraft] = useState<Draft | null>(null)
  const [saving, setSaving] = useState(false)
  const [modalError, setModalError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState<EventRegistration | null>(null)
  const [sheetToken, setSheetToken] = useState(initialSheetToken)
  const [confirmNewToken, setConfirmNewToken] = useState(false)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [toast, setToast] = useState<ToastState | null>(null)

  const columns = useMemo(() => answerColumns(form, regs), [form, regs])
  const active = useMemo(() => regs.filter(r => r.status !== 'geannuleerd'), [regs])
  /** Zonder prijzen gaat het niet over betalen: geen bedragen, betaalfilters of betaalstatus. */
  const priced = formHasPrices(form) || regs.some(r => r.total > 0)
  const anyJetons = regs.some(r => r.jetons > 0)

  /* ── Aantallen bovenaan ──────────────────────────────────────────── */
  const stats = useMemo(() => {
    const total = active.reduce((s, r) => s + r.total, 0)
    const paid = active.filter(r => r.status === 'betaald').reduce((s, r) => s + r.total, 0)
    const jetons = active.reduce((s, r) => s + r.jetons, 0)
    const people = active.reduce((s, r) => s + r.people, 0)
    const perItem = new Map<string, number>()
    for (const r of active) for (const l of r.lines) perItem.set(l.item_id, (perItem.get(l.item_id) ?? 0) + l.quantity)
    return { count: active.length, total, paid, open: total - paid, jetons, people, perItem }
  }, [active])

  const countsPeople = form.blocks.some(b => b.counts_people) || stats.people > 0

  /** Aantallen per blok, in de volgorde van het formulier: keuzeblokken per optie, Aantal-blokken als één getal. */
  const blockCounts = useMemo(() => form.blocks.flatMap(b => {
    if (isChoice(b.type)) {
      const rows = b.options.map(o => ({ id: o.id, label: o.label || 'Naamloze optie', qty: stats.perItem.get(o.id) ?? 0 }))
      return [{ id: b.id, title: b.title || 'Naamloos blok', rows, total: rows.reduce((sum, r) => sum + r.qty, 0) }]
    }
    if (b.type === 'getal') {
      const total = active.reduce((sum, r) => sum + (Number(r.answers.find(a => a.id === b.id)?.value) || 0), 0)
      return [{ id: b.id, title: b.title || 'Aantal', rows: [], total }]
    }
    return []
  }), [form, stats, active])

  /* ── Filteren en sorteren ────────────────────────────────────────── */
  const visible = useMemo(() => {
    const q = normalize(query.trim())
    const list = regs.filter(r => {
      if (statusFilter !== 'alle' && r.status !== statusFilter) return false
      if (payFilter !== 'alle' && r.payment_choice !== payFilter) return false
      if (!q) return true
      const hay = normalize([r.voornaam, r.naam, r.email, r.reference, r.note, ...r.answers.map(a => a.value)].join(' '))
      return q.split(/\s+/).every(part => hay.includes(part))
    })
    if (sort === 'naam') return [...list].sort(byName)
    if (sort === 'nieuwste') return [...list].sort((a, b) => b.number - a.number)
    return [...list].sort((a, b) => a.number - b.number)
  }, [regs, query, statusFilter, payFilter, sort])

  const statusCounts = useMemo(() => ({
    alle: regs.length,
    open: regs.filter(r => r.status === 'open').length,
    betaald: regs.filter(r => r.status === 'betaald').length,
    geannuleerd: regs.filter(r => r.status === 'geannuleerd').length,
  }), [regs])

  /* ── Acties ──────────────────────────────────────────────────────── */
  function replace(reg: EventRegistration) {
    setRegs(list => (list.some(r => r.id === reg.id) ? list.map(r => (r.id === reg.id ? reg : r)) : [...list, reg]))
  }

  async function quickStatus(reg: EventRegistration, status: RegistrationStatus, paidVia?: PaidVia) {
    const res = await fetch(`/api/admin/evenementen/inschrijvingen/${reg.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status, paid_via: paidVia ?? null }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) { setToast({ type: 'error', text: data.error || 'Bijwerken mislukt.' }); return }
    replace(data as EventRegistration)
    setToast({ type: 'success', text: `${reg.reference}: ${REGISTRATION_STATUS_LABEL[status].toLowerCase()}${paidVia ? ` (${PAID_VIA_LABEL[paidVia]})` : ''}.` })
  }

  async function saveDraft() {
    if (!draft) return
    setModalError('')
    if (!draft.voornaam.trim() || !draft.naam.trim()) { setModalError('Vul voornaam en naam in.'); return }
    setSaving(true)
    try {
      const payload = {
        form_id: form.id,
        voornaam: draft.voornaam, naam: draft.naam, email: draft.email,
        values: draft.values,
        payment_choice: draft.payment_choice, status: draft.status,
        paid_via: draft.status === 'betaald' ? (draft.paid_via || null) : null,
        note: draft.note,
      }
      const res = await fetch(draft.id ? `/api/admin/evenementen/inschrijvingen/${draft.id}` : '/api/admin/evenementen/inschrijvingen', {
        method: draft.id ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { setModalError(data.error || 'Opslaan mislukt.'); return }
      replace(data as EventRegistration)
      setToast({ type: 'success', text: draft.id ? 'Inschrijving opgeslagen.' : `Inschrijving ${data.reference} toegevoegd.` })
      setDraft(null)
    } catch {
      setModalError('Netwerkfout bij het opslaan.')
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete(reg: EventRegistration) {
    setConfirmDelete(null)
    const res = await fetch(`/api/admin/evenementen/inschrijvingen/${reg.id}`, { method: 'DELETE' })
    if (!res.ok) { setToast({ type: 'error', text: 'Verwijderen mislukt.' }); return }
    setRegs(list => list.filter(r => r.id !== reg.id))
    setDraft(null)
    setToast({ type: 'success', text: `${reg.reference} verwijderd.` })
  }

  function exportXlsx() {
    const { headers, rows } = registrationSheet(form, visible)
    downloadXlsx(`${form.slug}-inschrijvingen`, 'Inschrijvingen', headers, rows)
  }

  async function newSheetToken() {
    setConfirmNewToken(false)
    const res = await fetch(`/api/admin/evenementen/formulieren/${form.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ regenerate_sheet_token: true }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) { setToast({ type: 'error', text: data.error || 'Mislukt.' }); return }
    setSheetToken(data.sheet_token)
    setToast({ type: 'success', text: 'Nieuwe link gemaakt. Pas de formule in je sheet aan.' })
  }

  const sheetFormula = sheetToken ? `=IMPORTDATA("${siteUrl}/api/evenementen/sheet/${sheetToken}"; ","; "en_US")` : ''
  async function copyFormula() {
    try {
      await navigator.clipboard.writeText(sheetFormula)
      setToast({ type: 'success', text: 'Formule gekopieerd. Plak ze in cel A1 van een lege Google Sheet.' })
    } catch {
      setToast({ type: 'error', text: 'Kopiëren lukte niet.' })
    }
  }

  /* ── Weergave ────────────────────────────────────────────────────── */
  function renderSummary() {
    const cancelled = regs.length - active.length
    return (
      <section className="p-card p-evr-sum" aria-label="Overzicht">
        <div className="p-evr-head">
          <p className="p-evr-big">
            <strong>{stats.count}</strong> {plural(stats.count, 'inschrijving', 'inschrijvingen')}
            {countsPeople && <> <span className="p-evr-dot" aria-hidden="true">&middot;</span> <strong>{stats.people}</strong> {plural(stats.people, 'persoon', 'personen')}</>}
          </p>
          {(priced || anyJetons || cancelled > 0) && (
            <p className="p-evr-small">
              {priced && (
                <>
                  <span>Totaal <strong>{formatPrice(stats.total)}</strong></span>
                  <span>Betaald <strong className="is-ok">{formatPrice(stats.paid)}</strong></span>
                  <span>Nog open <strong className={stats.open > 0 ? 'is-warn' : ''}>{formatPrice(stats.open)}</strong></span>
                </>
              )}
              {anyJetons && <span><strong>{stats.jetons}</strong> {plural(stats.jetons, 'jeton', 'jetons')}</span>}
              {cancelled > 0 && <span className="p-muted">zonder {cancelled} {plural(cancelled, 'geannuleerde', 'geannuleerde')}</span>}
            </p>
          )}
        </div>
        {blockCounts.length > 0 && (
          <div className="p-evr-blocks">
            {blockCounts.map(b => {
              const max = Math.max(1, ...b.rows.map(r => r.qty))
              return (
                <div key={b.id} className="p-evr-block">
                  <div className="p-evr-block-head"><span>{b.title}</span><strong>{b.total}</strong></div>
                  {b.rows.length > 0 && (
                    <ul className="p-evr-rows">
                      {b.rows.map(r => (
                        <li key={r.id} className={r.qty === 0 ? 'is-zero' : undefined}>
                          <span className="p-evr-label" title={r.label}>{r.label}</span>
                          <span className="p-evr-bar" aria-hidden="true"><span style={{ '--w': `${(r.qty / max) * 100}%` } as CSSProperties} /></span>
                          <strong>{r.qty}</strong>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </section>
    )
  }

  function renderStatusCell(r: EventRegistration) {
    return (
      <PopoverMenu
        trigger={statusBadge(r, priced)}
        buttonClassName="p-ev-status-btn"
        label="Status wijzigen"
      >
        {close => (
          <>
            {priced && (['overschrijving', 'cash', 'payconiq'] as PaidVia[]).map(v => (
              <button key={v} type="button" role="menuitem" className="p-menu-item" onClick={() => { close(); quickStatus(r, 'betaald', v) }}>
                <i className="fa-solid fa-check" /> Betaald ({PAID_VIA_LABEL[v]})
              </button>
            ))}
            <button type="button" role="menuitem" className="p-menu-item" onClick={() => { close(); quickStatus(r, 'open') }}>
              <i className={priced ? 'fa-regular fa-clock' : 'fa-solid fa-check'} /> {priced ? 'Niet betaald' : 'Ingeschreven'}
            </button>
            <div className="p-menu-sep" />
            <button type="button" role="menuitem" className="p-menu-item p-menu-item--danger" onClick={() => { close(); quickStatus(r, 'geannuleerd') }}>
              <i className="fa-solid fa-ban" /> Geannuleerd
            </button>
          </>
        )}
      </PopoverMenu>
    )
  }

  function renderTable() {
    if (regs.length === 0) {
      return <EmptyState icon="fa-solid fa-inbox" title="Nog geen inschrijvingen" text={form.status === 'open' ? 'Zodra iemand inschrijft, verschijnt die hier.' : 'Zet het formulier op Open om inschrijvingen te ontvangen.'} />
    }
    if (visible.length === 0) {
      return <EmptyState icon="fa-solid fa-magnifying-glass" title="Niets gevonden" text="Pas je zoekterm of filters aan." />
    }
    return (
      <div className="p-card p-card--flush">
        <div className="p-table-wrap p-ev-table-wrap">
          <table className="p-table p-ev-table">
            <thead>
              <tr>
                <th>Nr</th>
                <th>Naam</th>
                {columns.map(c => <th key={c.key} className={c.kind === 'qty' ? 'is-center' : undefined} title={c.label}>{c.label}</th>)}
                {anyJetons && <th className="is-num">Jetons</th>}
                {priced && <th className="is-num">Totaal</th>}
                {priced && <th>Betaling</th>}
                <th>Status</th>
                <th aria-label="Notitie" />
              </tr>
            </thead>
            <tbody>
              {visible.map(r => (
                <tr key={r.id} className={`is-clickable${r.status === 'geannuleerd' ? ' is-cancelled' : ''}`} onClick={() => { setModalError(''); setDraft(draftOf(form, r)) }}>
                  <td className="p-ev-ref">{r.reference}</td>
                  <td className="p-ev-name"><strong>{r.naam}</strong> {r.voornaam}{r.source === 'manueel' && <span className="p-ev-manual" title="Manueel toegevoegd"> M</span>}</td>
                  {columns.map(c => {
                    const v = cellOf(r, c)
                    if (c.kind === 'qty') return <td key={c.key} className="is-center">{Number(v) > 0 ? <strong>{v}</strong> : <span className="p-ev-zero">&middot;</span>}</td>
                    return <td key={c.key} className="p-ev-answer" title={String(v)}>{v}</td>
                  })}
                  {anyJetons && <td className="is-num">{r.jetons || ''}</td>}
                  {priced && <td className="is-num"><strong>{formatPrice(r.total)}</strong></td>}
                  {priced && <td>{PAYMENT_CHOICE_LABEL[r.payment_choice]}</td>}
                  <td onClick={e => e.stopPropagation()}>{renderStatusCell(r)}</td>
                  <td>{r.note && <i className="fa-regular fa-note-sticky" title={r.note} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    )
  }

  function renderModal() {
    if (!draft) return null
    const preview = buildRegistration(form, draft.values, false)
    const total = preview.ok ? preview.value.total : 0
    const jetons = preview.ok ? preview.value.jetons : 0
    const existing = draft.id ? regs.find(r => r.id === draft.id) : null
    const setD = (patch: Partial<Draft>) => setDraft(d => (d ? { ...d, ...patch } : d))
    const setValue = (id: string, v: unknown) => setDraft(d => (d ? { ...d, values: { ...d.values, [id]: v } } : d))

    return (
      <PortaalModal
        title={existing ? `Inschrijving ${existing.reference}` : 'Inschrijving toevoegen'}
        size="lg"
        onClose={() => setDraft(null)}
        footer={
          <>
            {existing && (
              <button type="button" className="p-btn p-btn--danger-ghost" onClick={() => setConfirmDelete(existing)}>
                <i className="fa-solid fa-trash-can" /> Verwijderen
              </button>
            )}
            <span className="p-modal-foot-spacer" />
            {(priced || jetons > 0) && <span className="p-ev-modal-total">{priced ? formatPrice(total) : ''}{priced && jetons > 0 ? ' · ' : ''}{jetons > 0 ? `${jetons} ${plural(jetons, 'jeton', 'jetons')}` : ''}</span>}
            <button type="button" className="p-btn p-btn--ghost" onClick={() => setDraft(null)}>Annuleren</button>
            <button type="button" className="p-btn p-btn--primary" onClick={saveDraft} disabled={saving}>{saving ? 'Bezig…' : 'Opslaan'}</button>
          </>
        }
      >
        <div className="p-form">
          {modalError && <div className="p-alert p-alert--danger" role="alert"><i className="fa-solid fa-circle-exclamation" /><span>{modalError}</span></div>}
          {existing ? (
            <p className="p-field-hint">
              {existing.source === 'manueel' ? 'Manueel toegevoegd' : 'Online ingeschreven'} op {new Date(existing.created_at).toLocaleString('nl-BE', { dateStyle: 'medium', timeStyle: 'short' })}
              {priced && ' · het totaal volgt de huidige prijzen'}
            </p>
          ) : (
            <p className="p-field-hint"><i className="fa-regular fa-envelope" /> Er wordt geen bevestigingsmail gestuurd.</p>
          )}
          <div className="p-form-row">
            <label className="p-field"><span className="p-field-label">Voornaam *</span><input className="p-input" value={draft.voornaam} maxLength={80} onChange={e => setD({ voornaam: e.target.value })} /></label>
            <label className="p-field"><span className="p-field-label">Naam *</span><input className="p-input" value={draft.naam} maxLength={80} onChange={e => setD({ naam: e.target.value })} /></label>
            <label className="p-field"><span className="p-field-label">E-mailadres</span><input className="p-input" type="email" value={draft.email} maxLength={160} placeholder="Optioneel" onChange={e => setD({ email: e.target.value })} /></label>
          </div>

          <div className="ev-form ev-gf ev-gf--embed">
            <FormBlockFields blocks={form.blocks} values={draft.values} onChange={setValue} />
          </div>

          {priced ? (
            <div className="p-form-row">
              <label className="p-field">
                <span className="p-field-label">Betaalkeuze</span>
                <select className="p-input" value={draft.payment_choice} onChange={e => setD({ payment_choice: e.target.value === 'overschrijving' ? 'overschrijving' : 'ter_plaatse' })}>
                  <option value="overschrijving">Overschrijving</option>
                  <option value="ter_plaatse">Aan de kassa</option>
                </select>
              </label>
              <label className="p-field">
                <span className="p-field-label">Status</span>
                <select
                  className="p-input"
                  value={draft.status}
                  onChange={e => {
                    const status = e.target.value as RegistrationStatus
                    setD({ status, paid_via: status === 'betaald' && !draft.paid_via ? (draft.payment_choice === 'overschrijving' ? 'overschrijving' : 'cash') : draft.paid_via })
                  }}
                >
                  <option value="open">Niet betaald</option>
                  <option value="betaald">Betaald</option>
                  {existing && <option value="geannuleerd">Geannuleerd</option>}
                </select>
              </label>
              {draft.status === 'betaald' && (
                <label className="p-field">
                  <span className="p-field-label">Betaald via</span>
                  <select className="p-input" value={draft.paid_via} onChange={e => setD({ paid_via: e.target.value as PaidVia | '' })}>
                    <option value="">Onbekend</option>
                    <option value="overschrijving">Overschrijving</option>
                    <option value="cash">Cash</option>
                    <option value="payconiq">Payconiq</option>
                  </select>
                </label>
              )}
            </div>
          ) : existing && (
            <label className="p-field">
              <span className="p-field-label">Status</span>
              <select className="p-input" value={draft.status === 'geannuleerd' ? 'geannuleerd' : 'open'} onChange={e => setD({ status: e.target.value === 'geannuleerd' ? 'geannuleerd' : 'open', paid_via: '' })}>
                <option value="open">Ingeschreven</option>
                <option value="geannuleerd">Geannuleerd</option>
              </select>
            </label>
          )}
          <label className="p-field">
            <span className="p-field-label">Interne notitie</span>
            <textarea className="p-input" rows={2} maxLength={1000} value={draft.note} onChange={e => setD({ note: e.target.value })} placeholder="Enkel zichtbaar in het portaal" />
          </label>
        </div>
      </PortaalModal>
    )
  }

  return (
    <>
      {renderSummary()}

      <section className="p-section">
        <div className="p-toolbar p-evd-pagebar">
          <div className="p-search">
            <i className="fa-solid fa-magnifying-glass" />
            <input className="p-input" type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Zoek op naam, mededeling, e-mail…" aria-label="Zoeken" />
          </div>
          <Tabs<StatusFilter>
            value={statusFilter}
            onChange={setStatusFilter}
            label="Status"
            tabs={priced ? [
              { id: 'alle', label: 'Alle', count: statusCounts.alle },
              { id: 'open', label: 'Niet betaald', count: statusCounts.open },
              { id: 'betaald', label: 'Betaald', count: statusCounts.betaald },
              { id: 'geannuleerd', label: 'Geannuleerd', count: statusCounts.geannuleerd },
            ] : [
              { id: 'alle', label: 'Alle', count: statusCounts.alle },
              { id: 'geannuleerd', label: 'Geannuleerd', count: statusCounts.geannuleerd },
            ]}
          />
          {priced && form.allow_pay_on_site && (
            <select className="p-input p-ev-select" value={payFilter} onChange={e => setPayFilter(e.target.value as PayFilter)} aria-label="Betaalkeuze">
              <option value="alle">Alle betaalkeuzes</option>
              <option value="overschrijving">Overschrijving</option>
              <option value="ter_plaatse">Aan de kassa</option>
            </select>
          )}
          <select className="p-input p-ev-select" value={sort} onChange={e => setSort(e.target.value as SortKey)} aria-label="Sorteren">
            <option value="naam">Op naam</option>
            <option value="nummer">Op nummer</option>
            <option value="nieuwste">Nieuwste eerst</option>
          </select>
          <span className="p-toolbar-spacer" />
          <PopoverMenu
            label="Exporteren"
            buttonClassName="p-btn p-btn--ghost"
            trigger={<><IconLabel icon="fa-solid fa-file-export" label="Exporteren" /> <i className="fa-solid fa-chevron-down p-btn-caret" aria-hidden="true" /></>}
          >
            {close => (
              <>
                <button type="button" role="menuitem" className="p-menu-item" disabled={visible.length === 0} onClick={() => { close(); exportXlsx() }}>
                  <i className="fa-solid fa-file-excel" /> Excel-bestand{visible.length !== regs.length ? ` (${visible.length} getoonde rijen)` : ''}
                </button>
                <button type="button" role="menuitem" className="p-menu-item" disabled={!sheetToken} onClick={() => { close(); setSheetOpen(true) }}>
                  <i className="fa-brands fa-google-drive" /> Live Google Sheet…
                </button>
              </>
            )}
          </PopoverMenu>
          <button type="button" className="p-btn p-btn--primary" onClick={() => { setModalError(''); setDraft(emptyDraft()) }}>
            <IconLabel icon="fa-solid fa-plus" label="Manueel toevoegen" />
          </button>
        </div>
        {renderTable()}
        {visible.length > 0 && visible.length !== regs.length && (
          <p className="p-field-hint">{visible.length} van {regs.length} inschrijvingen getoond. Exporteren neemt enkel de getoonde rijen mee.</p>
        )}
      </section>

      {sheetOpen && (
        <PortaalModal title="Live Google Sheet" onClose={() => setSheetOpen(false)}>
          <div className="p-form">
            <p className="p-section-sub">
              Maak een lege Google Sheet en plak deze formule in cel A1. De sheet haalt de inschrijvingen zelf op en ververst ongeveer elk uur.
              Alleen-lezen: aanpassingen doe je hier in het portaal. Iedereen met deze formule kan de lijst zien, dus deel ze enkel met wie ze nodig heeft.
            </p>
            <div className="p-input-group">
              <input className="p-input p-ev-mono" value={sheetFormula} readOnly onFocus={e => e.target.select()} aria-label="Formule voor Google Sheets" />
              <button type="button" className="p-btn p-btn--ghost p-btn--icon p-btn--sm" onClick={copyFormula} aria-label="Formule kopiëren" title="Kopiëren"><i className="fa-regular fa-copy" /></button>
            </div>
            <div>
              <button type="button" className="p-btn p-btn--ghost p-btn--sm" onClick={() => setConfirmNewToken(true)}><i className="fa-solid fa-rotate" /> Nieuwe link maken</button>
            </div>
          </div>
        </PortaalModal>
      )}

      {renderModal()}

      {confirmDelete && (
        <ConfirmDialog
          title="Inschrijving verwijderen"
          message={`Wil je ${confirmDelete.reference} (${confirmDelete.voornaam} ${confirmDelete.naam}) definitief verwijderen? Annuleren via de status kan ook; dan blijft ze zichtbaar.`}
          confirmLabel="Verwijderen"
          danger
          onConfirm={() => handleDelete(confirmDelete)}
          onCancel={() => setConfirmDelete(null)}
        />
      )}
      {confirmNewToken && (
        <ConfirmDialog
          title="Nieuwe link voor de sheet"
          message="De huidige formule stopt dan met werken. Gebruik dit als de link bij de verkeerde persoon terechtkwam."
          confirmLabel="Nieuwe link maken"
          onConfirm={newSheetToken}
          onCancel={() => setConfirmNewToken(false)}
        />
      )}

      <PortaalToast toast={toast} onClose={() => setToast(null)} />
    </>
  )
}
