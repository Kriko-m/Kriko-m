'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import ConfirmDialog from '../../../_components/ConfirmDialog'
import PortaalToast, { type ToastState } from '../../../_components/PortaalToast'
import { EmptyState, IconLabel, PopoverMenu, PortaalModal, Tabs, TopbarActions } from '../../../_components/ui'
import { FormStatusBadge } from '../../EvenementenClient'
import { formatPrice } from '@/lib/utils'
import { downloadXlsx } from '@/lib/xlsx'
import type { CalendarEvent } from '@/lib/types'
import {
  MAX_QTY,
  PAID_VIA_LABEL,
  PAYMENT_CHOICE_LABEL,
  REGISTRATION_STATUS_LABEL,
  answersOf,
  buildRegistration,
  formatDayLong,
  quantitiesOf,
  type EventForm,
  type EventRegistration,
  type PaidVia,
  type PaymentChoice,
  type RegistrationStatus,
} from '@/lib/evenementen'
import { answerOf, byName, fieldColumns, itemColumns, qtyOf, registrationSheet } from '@/lib/evenementen-table'

interface Props {
  form: EventForm
  event: CalendarEvent | null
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
  quantities: Record<string, number>
  answers: Record<string, string>
  payment_choice: PaymentChoice
  status: RegistrationStatus
  paid_via: PaidVia | ''
  note: string
}

function emptyDraft(): Draft {
  return { id: null, voornaam: '', naam: '', email: '', quantities: {}, answers: {}, payment_choice: 'ter_plaatse', status: 'open', paid_via: '', note: '' }
}

function draftOf(r: EventRegistration): Draft {
  return {
    id: r.id, voornaam: r.voornaam, naam: r.naam, email: r.email,
    quantities: quantitiesOf(r.lines), answers: answersOf(r.answers),
    payment_choice: r.payment_choice, status: r.status, paid_via: r.paid_via ?? '', note: r.note,
  }
}

function statusBadge(r: EventRegistration) {
  if (r.status === 'betaald') return <span className="p-badge p-badge--success">Betaald{r.paid_via ? ` · ${PAID_VIA_LABEL[r.paid_via]}` : ''}</span>
  if (r.status === 'geannuleerd') return <span className="p-badge p-badge--neutral">Geannuleerd</span>
  return <span className="p-badge p-badge--warning">Niet betaald</span>
}

function normalize(s: string) {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

export default function InschrijvingenClient({ form, event, initialRegistrations, initialSheetToken, siteUrl }: Props) {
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
  const [toast, setToast] = useState<ToastState | null>(null)

  const items = useMemo(() => itemColumns(form, regs), [form, regs])
  const fields = useMemo(() => fieldColumns(form, regs), [form, regs])
  const active = useMemo(() => regs.filter(r => r.status !== 'geannuleerd'), [regs])

  /* ── Aantallen bovenaan ──────────────────────────────────────────── */
  const stats = useMemo(() => {
    const total = active.reduce((s, r) => s + r.total, 0)
    const paid = active.filter(r => r.status === 'betaald').reduce((s, r) => s + r.total, 0)
    const jetons = active.reduce((s, r) => s + r.jetons, 0)
    const perItem = new Map<string, number>()
    for (const r of active) for (const l of r.lines) perItem.set(l.item_id, (perItem.get(l.item_id) ?? 0) + l.quantity)
    return { count: active.length, total, paid, open: total - paid, jetons, perItem }
  }, [active])

  const itemGroups = useMemo(() => {
    const groups: { section: string; items: { id: string; name: string; qty: number }[] }[] = []
    for (const col of items) {
      const qty = stats.perItem.get(col.id) ?? 0
      let g = groups.find(x => x.section === col.section)
      if (!g) { g = { section: col.section, items: [] }; groups.push(g) }
      g.items.push({ id: col.id, name: col.name, qty })
    }
    return groups.filter(g => g.items.some(i => i.qty > 0))
  }, [items, stats])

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
        quantities: draft.quantities, answers: draft.answers,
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
  function renderStats() {
    return (
      <section className="p-ev-stats">
        <div className="p-ev-stat"><span className="p-label">Inschrijvingen</span><strong>{stats.count}</strong></div>
        <div className="p-ev-stat"><span className="p-label">Totaal</span><strong>{formatPrice(stats.total)}</strong></div>
        <div className="p-ev-stat"><span className="p-label">Betaald</span><strong className="is-ok">{formatPrice(stats.paid)}</strong></div>
        <div className="p-ev-stat"><span className="p-label">Nog open</span><strong className={stats.open > 0 ? 'is-warn' : ''}>{formatPrice(stats.open)}</strong></div>
        {stats.jetons > 0 && <div className="p-ev-stat"><span className="p-label">Jetons</span><strong>{stats.jetons}</strong></div>}
        {itemGroups.length > 0 && (
          <div className="p-ev-stat p-ev-stat--wide">
            <span className="p-label">Aantallen (zonder geannuleerde)</span>
            <div className="p-ev-counts">
              {itemGroups.map(g => (
                <div key={g.section} className="p-ev-count-group">
                  {g.section && <span className="p-ev-count-section">{g.section}</span>}
                  {g.items.filter(i => i.qty > 0).map(i => (
                    <span key={i.id} className="p-ev-count"><strong>{i.qty}</strong> {i.name}</span>
                  ))}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    )
  }

  function renderStatusCell(r: EventRegistration) {
    return (
      <PopoverMenu
        trigger={statusBadge(r)}
        buttonClassName="p-ev-status-btn"
        label="Status wijzigen"
      >
        {close => (
          <>
            {(['overschrijving', 'cash', 'payconiq'] as PaidVia[]).map(v => (
              <button key={v} type="button" role="menuitem" className="p-menu-item" onClick={() => { close(); quickStatus(r, 'betaald', v) }}>
                <i className="fa-solid fa-check" /> Betaald ({PAID_VIA_LABEL[v]})
              </button>
            ))}
            <button type="button" role="menuitem" className="p-menu-item" onClick={() => { close(); quickStatus(r, 'open') }}>
              <i className="fa-regular fa-clock" /> Niet betaald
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
                {items.map(i => <th key={i.id} className="is-center" title={i.section ? `${i.section}: ${i.name}` : i.name}>{i.name}</th>)}
                <th className="is-num">Jetons</th>
                <th className="is-num">Totaal</th>
                <th>Betaling</th>
                <th>Status</th>
                {fields.map(f => <th key={f.id} title={f.label}>{f.label}</th>)}
                <th aria-label="Notitie" />
              </tr>
            </thead>
            <tbody>
              {visible.map(r => (
                <tr key={r.id} className={`is-clickable${r.status === 'geannuleerd' ? ' is-cancelled' : ''}`} onClick={() => { setModalError(''); setDraft(draftOf(r)) }}>
                  <td className="p-ev-ref">{r.reference}</td>
                  <td className="p-ev-name"><strong>{r.naam}</strong> {r.voornaam}{r.source === 'manueel' && <span className="p-ev-manual" title="Manueel toegevoegd"> M</span>}</td>
                  {items.map(i => {
                    const q = qtyOf(r, i.id)
                    return <td key={i.id} className="is-center">{q > 0 ? <strong>{q}</strong> : <span className="p-ev-zero">&middot;</span>}</td>
                  })}
                  <td className="is-num">{r.jetons || ''}</td>
                  <td className="is-num"><strong>{formatPrice(r.total)}</strong></td>
                  <td>{PAYMENT_CHOICE_LABEL[r.payment_choice]}</td>
                  <td onClick={e => e.stopPropagation()}>{renderStatusCell(r)}</td>
                  {fields.map(f => <td key={f.id} className="p-ev-answer" title={answerOf(r, f.id)}>{answerOf(r, f.id)}</td>)}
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
    const preview = buildRegistration(form, draft.quantities, draft.answers, false)
    const total = preview.ok ? preview.value.total : 0
    const jetons = preview.ok ? preview.value.jetons : 0
    const existing = draft.id ? regs.find(r => r.id === draft.id) : null
    const setD = (patch: Partial<Draft>) => setDraft(d => (d ? { ...d, ...patch } : d))
    const setQty = (id: string, v: number) => setDraft(d => (d ? { ...d, quantities: { ...d.quantities, [id]: Math.max(0, Math.min(MAX_QTY, Math.floor(v) || 0)) } } : d))

    return (
      <PortaalModal
        title={existing ? `Inschrijving ${existing.reference}` : 'Inschrijving manueel toevoegen'}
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
            <span className="p-ev-modal-total">{formatPrice(total)}{jetons > 0 ? ` · ${jetons} jetons` : ''}</span>
            <button type="button" className="p-btn p-btn--ghost" onClick={() => setDraft(null)}>Annuleren</button>
            <button type="button" className="p-btn p-btn--primary" onClick={saveDraft} disabled={saving}>{saving ? 'Bezig…' : 'Opslaan'}</button>
          </>
        }
      >
        <div className="p-form">
          {modalError && <div className="p-alert p-alert--danger" role="alert"><i className="fa-solid fa-circle-exclamation" /><span>{modalError}</span></div>}
          {existing && (
            <p className="p-field-hint">
              {existing.source === 'manueel' ? 'Manueel toegevoegd' : 'Online ingeschreven'} op {new Date(existing.created_at).toLocaleString('nl-BE', { dateStyle: 'medium', timeStyle: 'short' })}.
              {' '}Aantallen aanpassen rekent het totaal opnieuw uit met de prijzen van het huidige formulier.
            </p>
          )}
          <div className="p-form-row">
            <label className="p-field"><span className="p-field-label">Voornaam *</span><input className="p-input" value={draft.voornaam} maxLength={80} onChange={e => setD({ voornaam: e.target.value })} /></label>
            <label className="p-field"><span className="p-field-label">Naam *</span><input className="p-input" value={draft.naam} maxLength={80} onChange={e => setD({ naam: e.target.value })} /></label>
            <label className="p-field"><span className="p-field-label">E-mailadres</span><input className="p-input" type="email" value={draft.email} maxLength={160} onChange={e => setD({ email: e.target.value })} /></label>
          </div>

          {form.sections.map(section => (
            <div key={section.id} className="p-ev-modal-sec">
              <span className="p-field-label">{section.title}</span>
              {section.type === 'keuze' ? (
                <select
                  className="p-input"
                  value={section.items.find(it => (draft.quantities[it.id] ?? 0) > 0)?.id ?? ''}
                  onChange={e => setDraft(d => {
                    if (!d) return d
                    const q = { ...d.quantities }
                    for (const it of section.items) q[it.id] = it.id === e.target.value ? 1 : 0
                    return { ...d, quantities: q }
                  })}
                >
                  <option value="">Geen</option>
                  {section.items.map(it => <option key={it.id} value={it.id}>{it.name} ({formatPrice(it.price)})</option>)}
                </select>
              ) : (
                <div className="p-ev-modal-items">
                  {section.items.map(it => (
                    <label key={it.id} className="p-ev-modal-item">
                      <span className="p-truncate">{it.name} <span className="p-muted">{formatPrice(it.price)}</span></span>
                      <input className="p-input" type="number" min={0} max={MAX_QTY} value={draft.quantities[it.id] ?? 0} onChange={e => setQty(it.id, Number(e.target.value))} onFocus={e => e.target.select()} />
                    </label>
                  ))}
                </div>
              )}
            </div>
          ))}

          {form.fields.map(f => (
            <label key={f.id} className="p-field">
              <span className="p-field-label">{f.label}</span>
              {f.type === 'textarea'
                ? <textarea className="p-input" rows={2} value={draft.answers[f.id] ?? ''} onChange={e => setD({ answers: { ...draft.answers, [f.id]: e.target.value } })} />
                : <input className="p-input" value={draft.answers[f.id] ?? ''} onChange={e => setD({ answers: { ...draft.answers, [f.id]: e.target.value } })} />}
            </label>
          ))}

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
              <select className="p-input" value={draft.status} onChange={e => setD({ status: e.target.value as RegistrationStatus })}>
                <option value="open">Niet betaald</option>
                <option value="betaald">Betaald</option>
                <option value="geannuleerd">Geannuleerd</option>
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
          <label className="p-field">
            <span className="p-field-label">Interne notitie</span>
            <textarea className="p-input" rows={2} maxLength={1000} value={draft.note} onChange={e => setD({ note: e.target.value })} placeholder="Enkel zichtbaar in het portaal" />
          </label>
        </div>
      </PortaalModal>
    )
  }

  return (
    <div className="p-page">
      <TopbarActions>
        <button type="button" className="p-btn p-btn--ghost" onClick={exportXlsx} disabled={visible.length === 0}>
          <IconLabel icon="fa-solid fa-file-excel" label="Exporteren" />
        </button>
        <button type="button" className="p-btn p-btn--primary" onClick={() => { setModalError(''); setDraft(emptyDraft()) }}>
          <IconLabel icon="fa-solid fa-plus" label="Manueel toevoegen" />
        </button>
      </TopbarActions>

      <div className="p-toolbar">
        <Link href="/portaal/evenementen" className="p-btn p-btn--ghost p-btn--sm"><i className="fa-solid fa-arrow-left" /> Evenementen</Link>
        <strong className="p-truncate">{form.title}</strong>
        <FormStatusBadge form={form} />
        {event && <span className="p-muted">{formatDayLong(event.date)}</span>}
        <span className="p-toolbar-spacer" />
        <Link href={`/portaal/evenementen/formulier/${form.id}`} className="p-btn p-btn--ghost p-btn--sm"><i className="fa-solid fa-sliders" /> Formulier</Link>
      </div>

      {renderStats()}

      <section className="p-section">
        <div className="p-toolbar">
          <div className="p-search">
            <i className="fa-solid fa-magnifying-glass" />
            <input className="p-input" type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Zoek op naam, mededeling, e-mail…" aria-label="Zoeken" />
          </div>
          <Tabs<StatusFilter>
            value={statusFilter}
            onChange={setStatusFilter}
            label="Status"
            tabs={[
              { id: 'alle', label: 'Alle', count: statusCounts.alle },
              { id: 'open', label: 'Niet betaald', count: statusCounts.open },
              { id: 'betaald', label: 'Betaald', count: statusCounts.betaald },
              { id: 'geannuleerd', label: 'Geannuleerd', count: statusCounts.geannuleerd },
            ]}
          />
          <select className="p-input p-ev-select" value={payFilter} onChange={e => setPayFilter(e.target.value as PayFilter)} aria-label="Betaalkeuze">
            <option value="alle">Alle betaalkeuzes</option>
            <option value="overschrijving">Overschrijving</option>
            <option value="ter_plaatse">Aan de kassa</option>
          </select>
          <select className="p-input p-ev-select" value={sort} onChange={e => setSort(e.target.value as SortKey)} aria-label="Sorteren">
            <option value="naam">Op naam</option>
            <option value="nummer">Op nummer</option>
            <option value="nieuwste">Nieuwste eerst</option>
          </select>
        </div>
        {renderTable()}
        {visible.length > 0 && visible.length !== regs.length && (
          <p className="p-field-hint">{visible.length} van {regs.length} inschrijvingen getoond. Exporteren neemt enkel de getoonde rijen mee.</p>
        )}
      </section>

      {sheetToken && (
        <details className="p-details p-card">
          <summary>Live Google Sheet</summary>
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
        </details>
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
    </div>
  )
}
