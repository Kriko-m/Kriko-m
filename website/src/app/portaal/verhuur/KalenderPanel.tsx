'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import type { ToastState } from '../_components/PortaalToast'
import { PortaalModal, TopbarActions, IconLabel } from '../_components/ui'
import {
  ACTIVE_REQUEST_STATUSES,
  LIMITS,
  OPTION_REQUEST_STATUSES,
  REQUEST_STATUS_LABEL,
  addDays,
  formatDayShort,
  formatMonth,
  formatPeriod,
  isDateStr,
  monthGrid,
  nightsBetween,
  nightsInRange,
  nightsLabel,
  nightsOf,
  shiftMonth,
  weekdayOf,
  type NightStatus,
  type RentalRequest,
} from '@/lib/verhuur'

// Kalender van de verhuur: elke dag is de nacht die die dag begint. Standaard is elke nacht
// dicht; je zet nachten open door te klikken of te slepen (of met een reeks). In optie en
// bezet volgen uit de lopende aanvragen en boekingen.

interface Props {
  openNights: string[]
  requests: RentalRequest[]
  today: string
  onOpenNights: (nights: string[]) => void
  onRequestCreated: (request: RentalRequest) => void
  /** Open een aanvraag of verhuur in zijn eigen tabblad (pop-up met de details). */
  onOpenRequest: (request: RentalRequest) => void
  onToast: (toast: ToastState) => void
}

const DAG_LETTERS = ['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo']

const STATUS_LABEL: Record<NightStatus, string> = {
  dicht: 'Dicht',
  vrij: 'Open (vrij)',
  in_optie: 'In optie',
  bezet: 'Bezet',
}

/** Weekdagknoppen in de reeks, maandag eerst. Waarde = weekdayOf (0 = zondag). */
const REEKS_DAGEN: { day: number; label: string }[] = [
  { day: 1, label: 'ma' },
  { day: 2, label: 'di' },
  { day: 3, label: 'wo' },
  { day: 4, label: 'do' },
  { day: 5, label: 'vr' },
  { day: 6, label: 'za' },
  { day: 0, label: 'zo' },
]

interface ReeksDraft {
  open: boolean
  from: string
  to: string
  weekdays: number[]
}

interface BoekingDraft {
  arrival: string
  departure: string
  group_name: string
  status: 'bevestigd' | 'goedgekeurd'
  note: string
}

const monthOf = (date: string) => date.slice(0, 7)

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export default function KalenderPanel({ openNights, requests, today, onOpenNights, onRequestCreated, onOpenRequest, onToast }: Props) {
  const [month, setMonth] = useState(monthOf(today))
  const [anchor, setAnchor] = useState<string | null>(null)
  const [focus, setFocus] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [reeks, setReeks] = useState<ReeksDraft | null>(null)
  const [boeking, setBoeking] = useState<BoekingDraft | null>(null)
  // Klik op één nacht met een verhuur: pop-upje met die verhuur.
  const [peek, setPeek] = useState<RentalRequest | null>(null)
  const dragging = useRef(false)
  const lastPointer = useRef<string>('mouse')

  // Slepen stopt overal waar je de muis loslaat, ook naast de kalender.
  useEffect(() => {
    const stop = () => { dragging.current = false }
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
    return () => {
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
    }
  }, [])

  // Klik naast de kalender (op een lege plek) wist de selectie. Knoppen, velden, de actiebalk
  // en pop-ups tellen niet mee: die gebruiken de selectie net.
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const t = e.target as Element | null
      if (!t || !t.closest) return
      if (t.closest('button, a, input, select, textarea, label, [role="dialog"], .p-modal-overlay, .vhk-cal, .vhk-bar')) return
      setAnchor(null)
      setFocus(null)
    }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [])

  const openSet = useMemo(() => new Set(openNights), [openNights])

  /** Welke lopende aanvraag houdt welke nacht vast. */
  const heldBy = useMemo(() => {
    const map = new Map<string, RentalRequest>()
    for (const r of requests) {
      if (!ACTIVE_REQUEST_STATUSES.includes(r.status)) continue
      for (const n of nightsOf(r.arrival, r.departure)) map.set(n, r)
    }
    return map
  }, [requests])

  function statusOf(night: string): NightStatus {
    const r = heldBy.get(night)
    if (r) return OPTION_REQUEST_STATUSES.includes(r.status) ? 'in_optie' : 'bezet'
    return openSet.has(night) ? 'vrij' : 'dicht'
  }

  const selection = useMemo(() => {
    if (!anchor || !focus) return [] as string[]
    const [a, b] = anchor <= focus ? [anchor, focus] : [focus, anchor]
    return nightsInRange(a, b)
  }, [anchor, focus])
  const selected = useMemo(() => new Set(selection), [selection])

  function clearSelection() {
    setAnchor(null)
    setFocus(null)
  }

  // ── Selecteren ──────────────────────────────────────────────────────────
  // Muis: klikken of slepen, shift-klik breidt uit (ook over maanden heen).
  // Aanraken en toetsenbord: tik een dag, tik een tweede dag voor alles daartussen.

  function onCellPointerDown(e: React.PointerEvent, day: string) {
    lastPointer.current = e.pointerType
    if (e.pointerType !== 'mouse' || e.button !== 0 || day < today) return
    e.preventDefault()
    if (e.shiftKey && anchor) {
      setFocus(day)
    } else {
      setAnchor(day)
      setFocus(day)
    }
    dragging.current = true
  }

  function onCellPointerEnter(day: string) {
    if (dragging.current && day >= today) setFocus(day)
  }

  /** Muisklik zonder slepen op één nacht met een verhuur: toon die verhuur. */
  function clickDay(e: React.MouseEvent, day: string) {
    if (lastPointer.current !== 'mouse') { tapDay(day); return }
    const held = heldBy.get(day)
    if (held && !e.shiftKey && anchor === day && focus === day) {
      clearSelection()
      setPeek(held)
    }
  }

  function tapDay(day: string) {
    if (day < today) return
    // Een nieuwe selectie die op een verhuur begint: toon die verhuur in plaats van te selecteren.
    const held = heldBy.get(day)
    if (held && !(anchor && anchor === focus)) {
      clearSelection()
      setPeek(held)
      return
    }
    if (anchor && anchor === focus && anchor !== day) {
      setFocus(day)
    } else if (anchor === day && focus === day) {
      clearSelection()
    } else {
      setAnchor(day)
      setFocus(day)
    }
  }

  // ── Opslaan ─────────────────────────────────────────────────────────────

  async function setNights(body: Record<string, unknown>, open: boolean): Promise<boolean> {
    setBusy(true)
    try {
      const res = await fetch('/api/admin/verhuur/nachten', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, open }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        onToast({ type: 'error', text: data.error || 'Bewaren mislukt.' })
        return false
      }
      // De server stuurt de open nachten vanaf gisteren; oudere houden we zoals ze waren.
      const fresh: string[] = Array.isArray(data.open_nights) ? data.open_nights : []
      const cut = addDays(today, -1)
      onOpenNights([...openNights.filter(n => n < cut), ...fresh])
      const changed = Number(data.changed) || 0
      const held: string[] = Array.isArray(data.held) ? data.held : []
      let text = changed === 0
        ? (open ? 'Die nachten stonden al open.' : 'Die nachten waren al dicht.')
        : `${nightsLabel(changed)} ${open ? 'opengezet' : 'gesloten'}.`
      if (held.length) text += ` ${nightsLabel(held.length)} bleven open: daar loopt een aanvraag of boeking.`
      onToast({ type: 'success', text })
      return true
    } catch {
      onToast({ type: 'error', text: 'Geen verbinding.' })
      return false
    } finally {
      setBusy(false)
    }
  }

  async function setSelection(open: boolean) {
    const nights = selection.filter(n => n >= today && (open ? statusOf(n) === 'dicht' : statusOf(n) === 'vrij'))
    if (nights.length === 0) return
    if (await setNights({ nights }, open)) clearSelection()
  }

  async function saveReeks() {
    if (!reeks) return
    if (await setNights({ from: reeks.from, to: reeks.to, weekdays: reeks.weekdays }, reeks.open)) setReeks(null)
  }

  async function saveBoeking() {
    if (!boeking) return
    setBusy(true)
    try {
      const res = await fetch('/api/admin/verhuur/aanvragen', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(boeking),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        onToast({ type: 'error', text: data.error || 'Bewaren mislukt.' })
        return
      }
      const request = data.request as RentalRequest
      onRequestCreated(request)
      onToast({ type: 'success', text: `Boeking ${request.reference} toegevoegd.` })
      setBoeking(null)
      clearSelection()
    } catch {
      onToast({ type: 'error', text: 'Geen verbinding.' })
    } finally {
      setBusy(false)
    }
  }

  function startReeks() {
    const from = anchor && selection.length > 1 ? selection[0] : today
    const to = anchor && selection.length > 1 ? selection[selection.length - 1] : addDays(today, 90)
    setReeks({ open: true, from, to, weekdays: [5, 6] })
  }

  function startBoeking() {
    const arrival = selection[0] ?? today
    const departure = selection.length ? addDays(selection[selection.length - 1], 1) : addDays(arrival, 1)
    setBoeking({ arrival, departure, group_name: '', status: 'bevestigd', note: '' })
  }

  // ── Weergave ────────────────────────────────────────────────────────────

  const months = [month, shiftMonth(month, 1)]

  function renderCell(day: string, inMonth: string) {
    // Dagen van de vorige/volgende maand blijven leeg: ze staan al in de andere maand.
    if (monthOf(day) !== inMonth) return <div key={day} className="vhk-cell is-out" aria-hidden="true" />
    const status = statusOf(day)
    const past = day < today
    const held = heldBy.get(day)
    // Naam van de groep op de eerste nacht van het verblijf en op elke maandag (nieuwe rij).
    const showName = held && (held.arrival === day || weekdayOf(day) === 1)
    const cls = [
      'vhk-cell',
      `is-${status}`,
      past && 'is-past',
      day === today && 'is-today',
      selected.has(day) && 'is-selected',
    ].filter(Boolean).join(' ')
    const label = `Nacht van ${formatDayShort(day)} op ${formatDayShort(addDays(day, 1), false)}: ${STATUS_LABEL[status]}${held ? ` (${held.group_name}, ${held.reference})` : ''}`
    return (
      <div
        key={day}
        className={cls}
        role="gridcell"
        aria-selected={selected.has(day)}
        aria-disabled={past || undefined}
        aria-label={label}
        title={label}
        tabIndex={past ? -1 : 0}
        onPointerDown={e => onCellPointerDown(e, day)}
        onPointerEnter={() => onCellPointerEnter(day)}
        onClick={e => clickDay(e, day)}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tapDay(day) } }}
      >
        <span className="vhk-daynum">{Number(day.slice(8))}</span>
        {held ? (
          showName && <span className="vhk-name">{held.group_name}</span>
        ) : (
          status === 'vrij' && !past && <span className="vhk-state">open</span>
        )}
      </div>
    )
  }

  function renderSelectionBar() {
    if (!selection.length) return null
    const counts = { dicht: 0, vrij: 0, in_optie: 0, bezet: 0 } as Record<NightStatus, number>
    for (const n of selection) counts[statusOf(n)]++
    const hasHeld = counts.in_optie + counts.bezet > 0
    const summary = `${formatPeriod(selection[0], addDays(selection[selection.length - 1], 1))}, ${nightsLabel(selection.length)}`
    return (
      <div className="p-card vhk-bar" role="region" aria-label={`Selectie: ${summary}`} title={summary}>
        <button type="button" className="p-btn p-btn--primary p-btn--sm" disabled={busy || counts.dicht === 0} onClick={() => setSelection(true)}>
          <i className="fa-solid fa-lock-open" /> Openzetten
        </button>
        <button type="button" className="p-btn p-btn--secondary p-btn--sm" disabled={busy || counts.vrij === 0} onClick={() => setSelection(false)}>
          <i className="fa-solid fa-lock" /> Sluiten
        </button>
        <button type="button" className="p-btn p-btn--ghost p-btn--sm" disabled={busy || hasHeld} onClick={startBoeking} title={hasHeld ? 'Er loopt al een verhuur in deze selectie.' : undefined}>
          <i className="fa-solid fa-calendar-plus" /> Boeking toevoegen
        </button>
        <button type="button" className="p-btn p-btn--ghost p-btn--icon p-btn--sm" aria-label="Selectie wissen" title="Selectie wissen" onClick={clearSelection}>
          <i className="fa-solid fa-xmark" />
        </button>
      </div>
    )
  }

  function renderPeek() {
    if (!peek) return null
    const r = peek
    const people = r.members + r.leaders
    return (
      <PortaalModal
        size="sm"
        title={r.group_name}
        onClose={() => setPeek(null)}
        footer={
          <>
            <span className="p-modal-foot-spacer" />
            <button type="button" className="p-btn p-btn--ghost" onClick={() => setPeek(null)}>Sluiten</button>
            <button type="button" className="p-btn p-btn--primary" onClick={() => { setPeek(null); onOpenRequest(r) }}>
              {r.status === 'nieuw' ? 'Open aanvraag' : 'Open verhuur'}
            </button>
          </>
        }
      >
        <dl className="vhk-peek">
          <div><dt>Verblijf</dt><dd>{formatPeriod(r.arrival, r.departure)} · {nightsLabel(nightsBetween(r.arrival, r.departure))}</dd></div>
          <div><dt>Status</dt><dd>{REQUEST_STATUS_LABEL[r.status]}{r.manual && ' (manueel)'}</dd></div>
          <div><dt>Nummer</dt><dd>{r.reference}</dd></div>
          {people > 0 && <div><dt>Groep</dt><dd>{r.members} leden + {r.leaders} leiding</dd></div>}
        </dl>
      </PortaalModal>
    )
  }

  function renderReeksModal() {
    if (!reeks) return null
    const set = (patch: Partial<ReeksDraft>) => setReeks(r => (r ? { ...r, ...patch } : r))
    const valid = isDateStr(reeks.from) && isDateStr(reeks.to) && reeks.from <= reeks.to && reeks.weekdays.length > 0
    const from = valid && reeks.from < today ? today : reeks.from
    const nights = valid ? nightsInRange(from, reeks.to, reeks.weekdays) : []
    const toChange = nights.filter(n => (reeks.open ? statusOf(n) === 'dicht' : statusOf(n) === 'vrij')).length
    const heldCount = reeks.open ? 0 : nights.filter(n => heldBy.has(n)).length
    const toggleDay = (day: number) =>
      set({ weekdays: reeks.weekdays.includes(day) ? reeks.weekdays.filter(d => d !== day) : [...reeks.weekdays, day] })
    const presets: { label: string; days: number[] }[] = [
      { label: 'Weekends (vr + za)', days: [5, 6] },
      { label: 'Enkel zaterdag', days: [6] },
      { label: 'Elke nacht', days: [0, 1, 2, 3, 4, 5, 6] },
    ]
    return (
      <PortaalModal
        title="Reeks nachten"
        onClose={() => setReeks(null)}
        footer={
          <>
            <span className="p-modal-foot-spacer" />
            <button type="button" className="p-btn p-btn--ghost" onClick={() => setReeks(null)}>Annuleren</button>
            <button type="button" className="p-btn p-btn--primary" disabled={busy || !valid || toChange === 0 || nights.length >= LIMITS.maxNightsBatch} onClick={saveReeks}>
              {busy ? 'Bezig…' : reeks.open ? 'Openzetten' : 'Sluiten'}
            </button>
          </>
        }
      >
        <div className="p-form">
          <div className="p-field">
            <span className="p-field-label">Wat wil je doen?</span>
            <div className="p-row">
              <label className="p-check">
                <input type="radio" name="reeks-open" checked={reeks.open} onChange={() => set({ open: true })} />
                <span>Openzetten</span>
              </label>
              <label className="p-check">
                <input type="radio" name="reeks-open" checked={!reeks.open} onChange={() => set({ open: false })} />
                <span>Sluiten</span>
              </label>
            </div>
          </div>
          <div className="p-form p-form--2">
            <label className="p-field">
              <span className="p-field-label">Eerste nacht</span>
              <input type="date" className="p-input" min={today} value={reeks.from} onChange={e => set({ from: e.target.value })} />
            </label>
            <label className="p-field">
              <span className="p-field-label">Laatste nacht</span>
              <input type="date" className="p-input" min={reeks.from || today} value={reeks.to} onChange={e => set({ to: e.target.value })} />
            </label>
          </div>
          <div className="p-field">
            <span className="p-field-label">Welke nachten?</span>
            <div className="vhk-days" role="group" aria-label="Nachten van de week">
              {REEKS_DAGEN.map(({ day, label }) => (
                <button
                  key={day}
                  type="button"
                  className={`p-chip${reeks.weekdays.includes(day) ? ' is-active' : ''}`}
                  aria-pressed={reeks.weekdays.includes(day)}
                  onClick={() => toggleDay(day)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="p-row vhk-presets">
              {presets.map(p => (
                <button key={p.label} type="button" className="p-btn p-btn--ghost p-btn--sm" onClick={() => set({ weekdays: p.days })}>
                  {p.label}
                </button>
              ))}
            </div>
            <span className="p-field-hint">Een nacht heet naar de dag waarop ze begint: za = de nacht van zaterdag op zondag.</span>
          </div>
          {valid && (
            <p className="p-section-sub">
              {nights.length === 0
                ? 'Er valt geen enkele nacht in deze keuze.'
                : nights.length >= LIMITS.maxNightsBatch
                  ? `Te veel nachten in één keer (hoogstens ${LIMITS.maxNightsBatch}). Kies een kortere periode.`
                  : `${nightsLabel(nights.length)} in deze reeks, waarvan ${toChange} ${reeks.open ? 'nog dicht' : 'nu open'}.`}
              {heldCount > 0 && ` ${nightsLabel(heldCount)} met een aanvraag of boeking blijven open.`}
            </p>
          )}
        </div>
      </PortaalModal>
    )
  }

  function renderBoekingModal() {
    if (!boeking) return null
    const set = (patch: Partial<BoekingDraft>) => setBoeking(b => (b ? { ...b, ...patch } : b))
    const datesOk = isDateStr(boeking.arrival) && isDateStr(boeking.departure) && boeking.departure > boeking.arrival
    const nights = datesOk ? nightsBetween(boeking.arrival, boeking.departure) : 0
    const clash = datesOk
      ? [...new Set(nightsOf(boeking.arrival, boeking.departure).map(n => heldBy.get(n)).filter((r): r is RentalRequest => !!r))]
      : []
    const error = !datesOk
      ? 'De vertrekdatum moet na de aankomstdatum liggen.'
      : nights > LIMITS.maxNights
        ? `Hoogstens ${nightsLabel(LIMITS.maxNights)}.`
        : clash.length
          ? `Botst met ${clash.map(r => `${r.reference} (${r.group_name})`).join(', ')}.`
          : ''
    return (
      <PortaalModal
        title="Boeking toevoegen"
        onClose={() => setBoeking(null)}
        footer={
          <>
            <span className="p-modal-foot-spacer" />
            <button type="button" className="p-btn p-btn--ghost" onClick={() => setBoeking(null)}>Annuleren</button>
            <button type="button" className="p-btn p-btn--primary" disabled={busy || !!error || !boeking.group_name.trim()} onClick={saveBoeking}>
              {busy ? 'Bezig…' : 'Toevoegen'}
            </button>
          </>
        }
      >
        <div className="p-form">
          <p className="p-section-sub">
            Voor een verhuur die al buiten de site geregeld is, bv. via Kampas of per mail. De nachten tellen meteen als
            bezet of in optie. Er gaat geen mail naar de groep.
          </p>
          <div className="p-form p-form--2">
            <label className="p-field">
              <span className="p-field-label">Aankomst</span>
              <input type="date" className="p-input" value={boeking.arrival} onChange={e => set({ arrival: e.target.value })} />
            </label>
            <label className="p-field">
              <span className="p-field-label">Vertrek</span>
              <input type="date" className="p-input" min={boeking.arrival} value={boeking.departure} onChange={e => set({ departure: e.target.value })} />
            </label>
          </div>
          {error ? (
            <div className="p-alert p-alert--danger" role="alert"><i className="fa-solid fa-triangle-exclamation" /><span>{error}</span></div>
          ) : (
            <p className="p-field-hint">{formatPeriod(boeking.arrival, boeking.departure)} · {nightsLabel(nights)}</p>
          )}
          <label className="p-field">
            <span className="p-field-label">Groep</span>
            <input className="p-input" maxLength={LIMITS.groupName} value={boeking.group_name} placeholder="bv. Chiro Sint-Jan" onChange={e => set({ group_name: e.target.value })} />
          </label>
          <div className="p-field">
            <span className="p-field-label">Status</span>
            <div className="p-row">
              <label className="p-check">
                <input type="radio" name="boeking-status" checked={boeking.status === 'bevestigd'} onChange={() => set({ status: 'bevestigd' })} />
                <span>Bevestigd (bezet)</span>
              </label>
              <label className="p-check">
                <input type="radio" name="boeking-status" checked={boeking.status === 'goedgekeurd'} onChange={() => set({ status: 'goedgekeurd' })} />
                <span>In optie</span>
              </label>
            </div>
          </div>
          <label className="p-field">
            <span className="p-field-label">Interne notitie</span>
            <textarea className="p-input" rows={2} maxLength={LIMITS.note} value={boeking.note} placeholder="bv. via Kampas, contact: …" onChange={e => set({ note: e.target.value })} />
          </label>
        </div>
      </PortaalModal>
    )
  }

  return (
    <>
      <TopbarActions>
        <button type="button" className="p-btn p-btn--secondary" onClick={startReeks}>
          <IconLabel icon="fa-solid fa-calendar-week" label="Reeks" />
        </button>
        <button type="button" className="p-btn p-btn--primary" onClick={startBoeking}>
          <IconLabel icon="fa-solid fa-plus" label="Boeking" />
        </button>
      </TopbarActions>

      <section className="p-card p-card--flush vhk-cal">
        <div className="p-cal-head">
          <div className="p-cal-head-nav">
            <h2 className="p-cal-head-title"><i className="fa-regular fa-calendar-days" aria-hidden="true" />Nachten</h2>
            <div className="p-row">
              <button type="button" className="p-btn p-btn--secondary p-btn--sm p-btn--icon" onClick={() => setMonth(m => shiftMonth(m, -1))} aria-label="Vorige maand">
                <i className="fa-solid fa-chevron-left" />
              </button>
              <button type="button" className="p-btn p-btn--secondary p-btn--sm" onClick={() => setMonth(monthOf(today))}>Vandaag</button>
              <button type="button" className="p-btn p-btn--secondary p-btn--sm p-btn--icon" onClick={() => setMonth(m => shiftMonth(m, 1))} aria-label="Volgende maand">
                <i className="fa-solid fa-chevron-right" />
              </button>
            </div>
          </div>
        </div>
        <div className="vhk-months">
          {months.map(m => (
            <div key={m} className="vhk-month">
              <h3 className="vhk-month-title">{capitalize(formatMonth(`${m}-01`))}</h3>
              <div className="p-cal-weekdays" aria-hidden="true">
                {DAG_LETTERS.map(d => <div key={d}>{d}</div>)}
              </div>
              <div className="vhk-grid" role="grid" aria-label={`Nachten in ${formatMonth(`${m}-01`)}`}>
                {monthGrid(m).map(day => renderCell(day, m))}
              </div>
            </div>
          ))}
        </div>
        <div className="vhk-foot">
          <ul className="vhk-legend" aria-label="Legende">
            {(Object.keys(STATUS_LABEL) as NightStatus[]).map(s => (
              <li key={s}><span className={`vhk-swatch is-${s}`} aria-hidden="true" />{STATUS_LABEL[s]}</li>
            ))}
          </ul>
        </div>
      </section>

      {renderSelectionBar()}
      {renderPeek()}
      {renderReeksModal()}
      {renderBoekingModal()}
    </>
  )
}
