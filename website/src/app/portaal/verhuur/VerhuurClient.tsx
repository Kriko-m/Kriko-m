'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import PortaalToast, { type ToastState } from '../_components/PortaalToast'
import ConfirmDialog from '../_components/ConfirmDialog'
import { EmptyState, IconLabel, PopoverMenu, PortaalModal, SaveBar, Tabs, TopbarActions } from '../_components/ui'
import { toLocalDateStr } from '../_components/calendarDates'
import AanvragenPanel from './AanvragenPanel'
import {
  ACTIVE_REQUEST_STATUSES,
  FORFAIT_PER_LABEL,
  LIMITS,
  PERIOD_STATUSES,
  PERIOD_STATUS_LABEL,
  REQUEST_STATUS_LABEL,
  WEEKDAY_NAMES,
  addDays,
  estimatePrice,
  formatEuro,
  formatMonth,
  formatPeriod,
  newId,
  nightsBetween,
  nightsLabel,
  seriesPeriods,
  type EgwRate,
  type ForfaitPer,
  type PeriodStatus,
  type RentalForfait,
  type RentalEditableSettings,
  type RentalPeriod,
  type RentalRequest,
  type RentalSettings,
} from '@/lib/verhuur'

export type VerhuurTab = 'aanvragen' | 'periodes' | 'tarieven'

interface Props {
  initialPeriods: RentalPeriod[]
  initialRequests: RentalRequest[]
  initialSettings: RentalSettings
  initialTab: VerhuurTab
  siteUrl: string
  setupError: string
}

type PeriodDraft = Omit<RentalPeriod, 'id'> & { id?: string }

interface SeriesDraft {
  from: string
  to: string
  weekday: number
  nights: number
  status: 'te_huur' | 'concept'
}

const STATUS_BADGE: Record<PeriodStatus, string> = {
  concept: 'p-badge--neutral',
  te_huur: 'p-badge--success',
  in_optie: 'p-badge--warning',
  bezet: 'p-badge--info',
}

const STATUS_HINT: Record<PeriodStatus, string> = {
  concept: 'Niet zichtbaar op de website.',
  te_huur: 'Op de website als vrij.',
  in_optie: 'Er loopt een aanvraag of het contract is verstuurd. Bezoekers kunnen zich laten verwittigen als ze vrijkomt.',
  bezet: 'Het getekende contract is terug.',
}

const DEFAULT_EGW: EgwRate[] = [
  { id: 'egw_elek', label: 'Elektriciteit', unit: 'kWh', price: 0 },
  { id: 'egw_gas', label: 'Gas', unit: 'm³', price: 0 },
  { id: 'egw_water', label: 'Water', unit: 'm³', price: 0 },
]

function editablePart(s: RentalSettings): RentalEditableSettings {
  const { ics_token: _token, ...rest } = s
  void _token
  return rest
}

function overlaps(a: { arrival: string; departure: string }, b: { arrival: string; departure: string }): boolean {
  return a.arrival < b.departure && b.arrival < a.departure
}

export default function VerhuurClient({ initialPeriods, initialRequests, initialSettings, initialTab, siteUrl, setupError }: Props) {
  const router = useRouter()
  const [tab, setTab] = useState<VerhuurTab>(initialTab)
  const [periods, setPeriods] = useState<RentalPeriod[]>(initialPeriods)
  const [requests, setRequests] = useState<RentalRequest[]>(initialRequests)

  // Na router.refresh() komen er verse lijsten van de server (een aanvraag kan een
  // periode splitsen of samenvoegen): neem ze over. Patroon "state uit props".
  const [prevPeriods, setPrevPeriods] = useState(initialPeriods)
  if (initialPeriods !== prevPeriods) {
    setPrevPeriods(initialPeriods)
    setPeriods(initialPeriods)
  }
  const [prevRequests, setPrevRequests] = useState(initialRequests)
  if (initialRequests !== prevRequests) {
    setPrevRequests(initialRequests)
    setRequests(initialRequests)
  }
  const [toast, setToast] = useState<ToastState | null>(null)

  const [editing, setEditing] = useState<PeriodDraft | null>(null)
  const [series, setSeries] = useState<SeriesDraft | null>(null)
  const [deleting, setDeleting] = useState<RentalPeriod | null>(null)
  const [busy, setBusy] = useState(false)

  const [saved, setSaved] = useState<RentalSettings>(initialSettings)
  const [draft, setDraft] = useState<RentalEditableSettings>(editablePart(initialSettings))
  const [savingSettings, setSavingSettings] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [confirmNewToken, setConfirmNewToken] = useState(false)

  const today = toLocalDateStr(new Date())
  const settingsDirty = JSON.stringify(draft) !== JSON.stringify(editablePart(saved))

  // Periode → lopende aanvraag (die periode volgt de aanvraag).
  const requestByPeriod = useMemo(() => {
    const map = new Map<string, RentalRequest>()
    for (const r of requests) if (r.period_id && ACTIVE_REQUEST_STATUSES.includes(r.status)) map.set(r.period_id, r)
    return map
  }, [requests])
  // Teller op het tabblad: op te volgen + af te rekenen.
  const openRequests = requests.filter(r =>
    ['nieuw', 'goedgekeurd', 'contract_verstuurd'].includes(r.status) || (r.status === 'bevestigd' && r.departure <= today)
  ).length

  function onRequestChange(updated: RentalRequest | null, removedId?: string) {
    if (removedId) setRequests(list => list.filter(r => r.id !== removedId))
    if (updated) {
      setRequests(list => list.map(r => (r.id === updated.id ? updated : r)))
      router.refresh()
    }
  }

  const sorted = useMemo(() => [...periods].sort((a, b) => a.arrival.localeCompare(b.arrival)), [periods])
  const upcoming = sorted.filter(p => p.departure > today)
  const past = sorted.filter(p => p.departure <= today).reverse()

  const upcomingByMonth = useMemo(() => {
    const groups: { key: string; label: string; items: RentalPeriod[] }[] = []
    for (const p of upcoming) {
      const key = p.arrival.slice(0, 7)
      let g = groups[groups.length - 1]
      if (!g || g.key !== key) {
        g = { key, label: formatMonth(p.arrival), items: [] }
        groups.push(g)
      }
      g.items.push(p)
    }
    return groups
  }, [upcoming])

  const counts = useMemo(() => {
    const c: Record<PeriodStatus, number> = { concept: 0, te_huur: 0, in_optie: 0, bezet: 0 }
    for (const p of upcoming) c[p.status]++
    return c
  }, [upcoming])

  // ── Periodes ────────────────────────────────────────────────────────────

  function openNew() {
    const last = upcoming[upcoming.length - 1]
    const arrival = last ? last.departure : today
    setEditing({ arrival, departure: addDays(arrival, 2), whole_only: true, min_nights: 1, status: 'te_huur', group_name: '', note: '' })
  }

  function openSeries() {
    setSeries({ from: today, to: addDays(today, 90), weekday: 5, nights: 2, status: 'te_huur' })
  }

  async function savePeriod() {
    if (!editing) return
    setBusy(true)
    try {
      const isNew = !editing.id
      const res = await fetch(isNew ? '/api/admin/verhuur/periodes' : `/api/admin/verhuur/periodes/${editing.id}`, {
        method: isNew ? 'POST' : 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editing),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setToast({ type: 'error', text: data.error || 'Bewaren mislukt.' })
        return
      }
      if (isNew) {
        setPeriods(list => [...list, ...(data.created as RentalPeriod[])])
      } else {
        setPeriods(list => list.map(p => (p.id === data.id ? (data as RentalPeriod) : p)))
      }
      setEditing(null)
      setToast({ type: 'success', text: isNew ? 'Periode toegevoegd.' : 'Periode bewaard.' })
      router.refresh()
    } finally {
      setBusy(false)
    }
  }

  async function saveSeries() {
    if (!series) return
    setBusy(true)
    try {
      const res = await fetch('/api/admin/verhuur/periodes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ series: { from: series.from, to: series.to, weekday: series.weekday, nights: series.nights }, status: series.status }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setToast({ type: 'error', text: data.error || 'Reeks aanmaken mislukt.' })
        return
      }
      const created = data.created as RentalPeriod[]
      setPeriods(list => [...list, ...created])
      setSeries(null)
      const skippedText = data.skipped ? ` ${data.skipped} overgeslagen omdat er al een periode stond.` : ''
      setToast({ type: 'success', text: `${created.length} periodes toegevoegd.${skippedText}` })
      router.refresh()
    } finally {
      setBusy(false)
    }
  }

  async function quickStatus(p: RentalPeriod, status: PeriodStatus) {
    const res = await fetch(`/api/admin/verhuur/periodes/${p.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      setToast({ type: 'error', text: data.error || 'Status wijzigen mislukt.' })
      return
    }
    setPeriods(list => list.map(x => (x.id === p.id ? (data as RentalPeriod) : x)))
    setToast({ type: 'success', text: `Status: ${PERIOD_STATUS_LABEL[status]}.` })
  }

  async function deletePeriod() {
    if (!deleting) return
    const target = deleting
    setDeleting(null)
    const res = await fetch(`/api/admin/verhuur/periodes/${target.id}`, { method: 'DELETE' })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      setToast({ type: 'error', text: data.error || 'Verwijderen mislukt.' })
      return
    }
    setPeriods(list => list.filter(p => p.id !== target.id))
    setToast({ type: 'success', text: 'Periode verwijderd.' })
  }

  // ── Tarieven en instellingen ───────────────────────────────────────────

  function setField<K extends keyof RentalEditableSettings>(key: K, value: RentalEditableSettings[K]) {
    setDraft(d => ({ ...d, [key]: value }))
  }

  function updateForfait(id: string, patch: Partial<RentalForfait>) {
    setDraft(d => ({ ...d, forfaits: d.forfaits.map(f => (f.id === id ? { ...f, ...patch } : f)) }))
  }

  function updateEgw(id: string, patch: Partial<EgwRate>) {
    setDraft(d => ({ ...d, egw_rates: d.egw_rates.map(r => (r.id === id ? { ...r, ...patch } : r)) }))
  }

  async function saveSettings(extra: Record<string, unknown> = {}) {
    setSavingSettings(true)
    try {
      const res = await fetch('/api/admin/verhuur/instellingen', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...draft, ...extra }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setToast({ type: 'error', text: data.error || 'Bewaren mislukt.' })
        return
      }
      const next = data as RentalSettings
      setSaved(next)
      setDraft(editablePart(next))
      setToast({ type: 'success', text: extra.regenerate_ics_token ? 'Nieuwe agendalink gemaakt.' : 'Instellingen bewaard.' })
    } finally {
      setSavingSettings(false)
    }
  }

  async function uploadReglement(file: File) {
    setUploading(true)
    try {
      const form = new FormData()
      form.append('file', file)
      form.append('type', 'verhuur-reglement')
      const res = await fetch('/api/admin/upload', { method: 'POST', body: form })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.url) {
        setToast({ type: 'error', text: data.error || 'Uploaden mislukt.' })
        return
      }
      setField('reglement_url', data.url as string)
      setToast({ type: 'success', text: 'Reglement geüpload. Vergeet niet te bewaren.' })
    } finally {
      setUploading(false)
    }
  }

  const icsUrl = saved.ics_token ? `${siteUrl}/api/verhuur/ics/${saved.ics_token}` : ''

  async function copy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text)
      setToast({ type: 'success', text: `${label} gekopieerd.` })
    } catch {
      setToast({ type: 'error', text: 'Kopiëren lukte niet.' })
    }
  }

  // ── Weergave ────────────────────────────────────────────────────────────

  function renderPeriod(p: RentalPeriod) {
    const nights = nightsBetween(p.arrival, p.departure)
    const request = requestByPeriod.get(p.id)
    return (
      <li key={p.id} className="p-card vhp-period">
        <div className="vhp-period-main">
          <strong className="vhp-period-dates">{formatPeriod(p.arrival, p.departure)}</strong>
          <span className="p-muted vhp-period-meta">
            {nightsLabel(nights)}
            {!p.whole_only && ` · vrij te kiezen, min. ${nightsLabel(p.min_nights)}`}
          </span>
          {request && (
            <button type="button" className="vhp-period-req" onClick={() => setTab('aanvragen')}>
              <i className="fa-solid fa-inbox" aria-hidden="true" /> Aanvraag {request.reference}: {REQUEST_STATUS_LABEL[request.status].toLowerCase()}
            </button>
          )}
          {(p.group_name || p.note) && (
            <span className="vhp-period-extra">
              {p.group_name && <span><i className="fa-solid fa-people-group" aria-hidden="true" /> {p.group_name}</span>}
              {p.note && <span className="p-muted"><i className="fa-regular fa-note-sticky" aria-hidden="true" /> {p.note}</span>}
            </span>
          )}
        </div>
        <div className="vhp-period-side">
          {request ? (
            <span className={`p-badge ${STATUS_BADGE[p.status]}`} title="Volgt de aanvraag">{PERIOD_STATUS_LABEL[p.status]}</span>
          ) : (
          <PopoverMenu
            label="Status wijzigen"
            buttonClassName={`p-badge ${STATUS_BADGE[p.status]} p-badge--btn`}
            trigger={<>{PERIOD_STATUS_LABEL[p.status]} <i className="fa-solid fa-chevron-down" aria-hidden="true" /></>}
          >
            {close => (
              <>
                {PERIOD_STATUSES.map(s => (
                  <button key={s} type="button" role="menuitem" className="p-menu-item" disabled={s === p.status} onClick={() => { close(); quickStatus(p, s) }}>
                    {PERIOD_STATUS_LABEL[s]}
                  </button>
                ))}
              </>
            )}
          </PopoverMenu>
          )}
          <PopoverMenu>
            {close => (
              <>
                <button type="button" role="menuitem" className="p-menu-item" onClick={() => { close(); setEditing({ ...p }) }}>
                  <i className="fa-solid fa-pen" /> {request ? 'Notitie bewerken' : 'Bewerken'}
                </button>
                {!request && (
                  <button type="button" role="menuitem" className="p-menu-item p-menu-item--danger" onClick={() => { close(); setDeleting(p) }}>
                    <i className="fa-solid fa-trash" /> Verwijderen
                  </button>
                )}
              </>
            )}
          </PopoverMenu>
        </div>
      </li>
    )
  }

  function renderPeriodModal() {
    if (!editing) return null
    const nights = nightsBetween(editing.arrival, editing.departure)
    const clash = periods.find(p => p.id !== editing.id && overlaps(p, editing))
    const locked = Boolean(editing.id && requestByPeriod.has(editing.id))
    const set = (patch: Partial<PeriodDraft>) => setEditing(e => (e ? { ...e, ...patch } : e))
    return (
      <PortaalModal
        title={editing.id ? 'Periode bewerken' : 'Periode toevoegen'}
        onClose={() => setEditing(null)}
        footer={
          <>
            <span className="p-modal-foot-spacer" />
            <button type="button" className="p-btn p-btn--ghost" onClick={() => setEditing(null)}>Annuleren</button>
            <button type="button" className="p-btn p-btn--primary" onClick={savePeriod} disabled={busy || nights < 1 || Boolean(clash)}>
              {busy ? 'Bezig…' : 'Bewaren'}
            </button>
          </>
        }
      >
        <div className="p-form">
          {locked && (
            <div className="p-alert p-alert--warning">
              <i className="fa-solid fa-lock" />
              <span>Deze periode hoort bij een lopende aanvraag. Data en status volgen de aanvraag; je kan hier enkel de notitie aanpassen.</span>
            </div>
          )}
          <div className="p-form-row">
            <label className="p-field">
              <span className="p-field-label">Aankomst</span>
              <input type="date" className="p-input" disabled={locked} value={editing.arrival} onChange={e => set({ arrival: e.target.value })} />
            </label>
            <label className="p-field">
              <span className="p-field-label">Vertrek</span>
              <input type="date" className="p-input" disabled={locked} value={editing.departure} min={editing.arrival ? addDays(editing.arrival, 1) : undefined} onChange={e => set({ departure: e.target.value })} />
            </label>
          </div>
          {nights >= 1
            ? <p className="p-field-hint">{nightsLabel(nights)}: van {formatPeriod(editing.arrival, editing.departure)}.</p>
            : <p className="p-field-hint" role="alert">De vertrekdatum moet na de aankomstdatum liggen.</p>}
          {clash && (
            <div className="p-alert p-alert--warning" role="alert">
              <i className="fa-solid fa-triangle-exclamation" />
              <span>Overlapt met {formatPeriod(clash.arrival, clash.departure)}. Pas de data aan.</span>
            </div>
          )}

          <label className="p-field">
            <span className="p-field-label">Status</span>
            <select className="p-input" disabled={locked} value={editing.status} onChange={e => set({ status: e.target.value as PeriodStatus })}>
              {PERIOD_STATUSES.map(s => <option key={s} value={s}>{PERIOD_STATUS_LABEL[s]}</option>)}
            </select>
            <span className="p-field-hint">{STATUS_HINT[editing.status]}</span>
          </label>

          <label className="p-check">
            <input type="checkbox" disabled={locked} checked={!editing.whole_only} onChange={e => set({ whole_only: !e.target.checked })} />
            <span>
              Huurder kiest zelf data binnen deze periode
              <small>Handig voor een lange zomerperiode. Anders is de periode enkel als geheel te huur.</small>
            </span>
          </label>
          {!editing.whole_only && (
            <label className="p-field">
              <span className="p-field-label">Minimum aantal nachten</span>
              <input type="number" className="p-input" disabled={locked} min={1} max={LIMITS.maxNights} value={editing.min_nights} onChange={e => set({ min_nights: Math.max(1, Number(e.target.value) || 1) })} />
            </label>
          )}

          {!locked && (editing.status === 'in_optie' || editing.status === 'bezet') && (
            <label className="p-field">
              <span className="p-field-label">Groep (intern)</span>
              <input className="p-input" value={editing.group_name} maxLength={LIMITS.groupName} placeholder="bv. Chiro Sint-Jan Gent" onChange={e => set({ group_name: e.target.value })} />
              <span className="p-field-hint">Niet zichtbaar op de website.</span>
            </label>
          )}
          <label className="p-field">
            <span className="p-field-label">Notitie (intern)</span>
            <textarea className="p-input" rows={2} value={editing.note} maxLength={LIMITS.note} placeholder="bv. geboekt via Kampas, contract verstuurd op 3/1" onChange={e => set({ note: e.target.value })} />
          </label>
        </div>
      </PortaalModal>
    )
  }

  function renderSeriesModal() {
    if (!series) return null
    const candidates = seriesPeriods(series.from, series.to, series.weekday, series.nights)
    const free = candidates.filter(c => !periods.some(p => overlaps(p, c)))
    const set = (patch: Partial<SeriesDraft>) => setSeries(s => (s ? { ...s, ...patch } : s))
    const endDay = WEEKDAY_NAMES[(series.weekday + series.nights) % 7]
    return (
      <PortaalModal
        title="Reeks periodes toevoegen"
        onClose={() => setSeries(null)}
        footer={
          <>
            <span className="p-modal-foot-spacer" />
            <button type="button" className="p-btn p-btn--ghost" onClick={() => setSeries(null)}>Annuleren</button>
            <button type="button" className="p-btn p-btn--primary" onClick={saveSeries} disabled={busy || free.length === 0}>
              {busy ? 'Bezig…' : `${free.length} periodes toevoegen`}
            </button>
          </>
        }
      >
        <div className="p-form">
          <p className="p-section-sub">Bijvoorbeeld elk weekend van vrijdag tot zondag. Daarna verwijder je de weekends die niet kunnen.</p>
          <div className="p-form-row">
            <label className="p-field">
              <span className="p-field-label">Van</span>
              <input type="date" className="p-input" value={series.from} onChange={e => set({ from: e.target.value })} />
            </label>
            <label className="p-field">
              <span className="p-field-label">Tot en met</span>
              <input type="date" className="p-input" value={series.to} onChange={e => set({ to: e.target.value })} />
            </label>
          </div>
          <div className="p-form-row">
            <label className="p-field">
              <span className="p-field-label">Aankomst op</span>
              <select className="p-input" value={series.weekday} onChange={e => set({ weekday: Number(e.target.value) })}>
                {[5, 6, 0, 1, 2, 3, 4].map(d => <option key={d} value={d}>{WEEKDAY_NAMES[d]}</option>)}
              </select>
            </label>
            <label className="p-field">
              <span className="p-field-label">Aantal nachten</span>
              <input type="number" className="p-input" min={1} max={14} value={series.nights} onChange={e => set({ nights: Math.min(14, Math.max(1, Number(e.target.value) || 1)) })} />
            </label>
          </div>
          <p className="p-field-hint">Van {WEEKDAY_NAMES[series.weekday]} tot {endDay}.</p>
          <label className="p-field">
            <span className="p-field-label">Status</span>
            <select className="p-input" value={series.status} onChange={e => set({ status: e.target.value as SeriesDraft['status'] })}>
              <option value="te_huur">Vrij (meteen zichtbaar op de website)</option>
              <option value="concept">Concept (nog verborgen)</option>
            </select>
          </label>
          <div className={`p-alert ${free.length ? 'p-alert--success' : 'p-alert--warning'}`}>
            <i className={`fa-solid ${free.length ? 'fa-circle-check' : 'fa-triangle-exclamation'}`} />
            <span>
              {candidates.length === 0
                ? 'In deze periode valt geen enkele startdag.'
                : `${free.length} nieuwe periodes${candidates.length > free.length ? `, ${candidates.length - free.length} overgeslagen omdat er al een periode staat` : ''}.`}
              {candidates.length >= LIMITS.maxSeries && ` Maximaal ${LIMITS.maxSeries} per keer.`}
            </span>
          </div>
        </div>
      </PortaalModal>
    )
  }

  function renderPeriodes() {
    return (
      <>
        <TopbarActions>
          <button type="button" className="p-btn p-btn--secondary" onClick={openSeries} disabled={Boolean(setupError)}>
            <IconLabel icon="fa-solid fa-layer-group" label="Reeks toevoegen" />
          </button>
          <button type="button" className="p-btn p-btn--primary" onClick={openNew} disabled={Boolean(setupError)}>
            <IconLabel icon="fa-solid fa-plus" label="Periode toevoegen" />
          </button>
        </TopbarActions>

        <section className="p-section">
          <div className="p-section-head">
            <div>
              <h2 className="p-section-title">Komende periodes</h2>
              <p className="p-section-sub">
                Enkel periodes die je hier toevoegt, staan op de website. <strong>Vrij</strong> = te huur,{' '}
                <strong>in optie</strong> = aanvraag loopt of contract verstuurd, <strong>bezet</strong> = contract getekend terug.
              </p>
            </div>
          </div>
          {upcoming.length > 0 && (
            <div className="p-chips vhp-counts" aria-label="Aantallen">
              {(['te_huur', 'in_optie', 'bezet', 'concept'] as PeriodStatus[]).map(s => (
                <span key={s} className={`p-badge ${STATUS_BADGE[s]}`}>{PERIOD_STATUS_LABEL[s]}: {counts[s]}</span>
              ))}
            </div>
          )}
          {upcoming.length === 0 ? (
            <EmptyState
              icon="fa-solid fa-house-flag"
              title="Nog geen periodes te huur"
              text="Voeg een periode toe, of maak in één keer een reeks weekends aan."
              action={!setupError && (
                <button type="button" className="p-btn p-btn--primary" onClick={openSeries}>
                  <i className="fa-solid fa-layer-group" /> Reeks toevoegen
                </button>
              )}
            />
          ) : (
            upcomingByMonth.map(g => (
              <div key={g.key} className="vhp-month">
                <h3 className="vhp-month-title">{g.label}</h3>
                <ul className="vhp-list">{g.items.map(renderPeriod)}</ul>
              </div>
            ))
          )}
        </section>

        {past.length > 0 && (
          <details className="p-details vhp-past">
            <summary>Voorbij <span className="p-section-count">{past.length}</span></summary>
            <ul className="vhp-list">{past.map(renderPeriod)}</ul>
          </details>
        )}
      </>
    )
  }

  function renderTarieven() {
    const example = estimatePrice(draft, Math.max(draft.min_persons, 40), 2)
    return (
      <div className="p-set">
        <section className="p-card p-set-card">
          <div className="p-set-card-head">
            <h2 className="p-section-title"><i className="fa-solid fa-euro-sign" aria-hidden="true" /> Huurprijs</h2>
          </div>
          <div className="p-form p-form--2">
            <label className="p-field">
              <span className="p-field-label">Prijs per persoon per nacht (€)</span>
              <input type="number" className="p-input" min={0} step="0.01" inputMode="decimal" value={draft.price_pp_night} onChange={e => setField('price_pp_night', Number(e.target.value) || 0)} />
            </label>
            <label className="p-field">
              <span className="p-field-label">Minimum aantal personen per nacht</span>
              <input type="number" className="p-input" min={0} value={draft.min_persons} onChange={e => setField('min_persons', Math.max(0, Math.floor(Number(e.target.value) || 0)))} />
              <span className="p-field-hint">Met minder personen betaal je toch dit aantal.</span>
            </label>
            <label className="p-field">
              <span className="p-field-label">Maximum aantal personen</span>
              <input type="number" className="p-input" min={1} value={draft.max_persons} onChange={e => setField('max_persons', Math.max(1, Math.floor(Number(e.target.value) || 1)))} />
            </label>
            <label className="p-field">
              <span className="p-field-label">Waarborg (€)</span>
              <input type="number" className="p-input" min={0} step="0.01" inputMode="decimal" value={draft.deposit} onChange={e => setField('deposit', Number(e.target.value) || 0)} />
              <span className="p-field-hint">EGW en eventuele schade worden na het verblijf van de waarborg afgetrokken.</span>
            </label>
          </div>
        </section>

        <section className="p-card p-set-card">
          <div className="p-set-card-head">
            <h2 className="p-section-title"><i className="fa-solid fa-receipt" aria-hidden="true" /> Forfaits</h2>
            <button
              type="button"
              className="p-btn p-btn--secondary p-btn--sm"
              disabled={draft.forfaits.length >= LIMITS.maxItems}
              onClick={() => setField('forfaits', [...draft.forfaits, { id: newId('ff'), label: '', amount: 0, per: 'verblijf' }])}
            >
              <i className="fa-solid fa-plus" /> Forfait
            </button>
          </div>
          <p className="p-section-sub">Bv. afval en gebruikskosten. Ze komen bovenop de huurprijs.</p>
          {draft.forfaits.length === 0 ? (
            <p className="p-muted">Nog geen forfaits.</p>
          ) : (
            <div className="vhp-rows">
              {draft.forfaits.map(f => (
                <div key={f.id} className="vhp-row">
                  <input className="p-input" aria-label="Omschrijving" placeholder="bv. Afval" value={f.label} maxLength={LIMITS.label} onChange={e => updateForfait(f.id, { label: e.target.value })} />
                  <input type="number" className="p-input vhp-num" aria-label="Bedrag in euro" min={0} step="0.01" inputMode="decimal" value={f.amount} onChange={e => updateForfait(f.id, { amount: Number(e.target.value) || 0 })} />
                  <select className="p-input vhp-per" aria-label="Per" value={f.per} onChange={e => updateForfait(f.id, { per: e.target.value as ForfaitPer })}>
                    {(Object.keys(FORFAIT_PER_LABEL) as ForfaitPer[]).map(k => <option key={k} value={k}>{FORFAIT_PER_LABEL[k]}</option>)}
                  </select>
                  <button type="button" className="p-btn p-btn--ghost p-btn--icon p-btn--sm" aria-label="Forfait verwijderen" title="Verwijderen" onClick={() => setField('forfaits', draft.forfaits.filter(x => x.id !== f.id))}>
                    <i className="fa-solid fa-xmark" />
                  </button>
                </div>
              ))}
            </div>
          )}
          {draft.price_pp_night > 0 && (
            <p className="p-field-hint">
              Voorbeeld: {example.persons} personen, 2 nachten = {formatEuro(example.total)} huur en forfaits, plus {formatEuro(example.deposit)} waarborg.
            </p>
          )}
        </section>

        <section className="p-card p-set-card">
          <div className="p-set-card-head">
            <h2 className="p-section-title"><i className="fa-solid fa-bolt" aria-hidden="true" /> EGW-tarieven</h2>
            <div className="p-row">
              {draft.egw_rates.length === 0 && (
                <button type="button" className="p-btn p-btn--ghost p-btn--sm" onClick={() => setField('egw_rates', DEFAULT_EGW.map(r => ({ ...r })))}>
                  Elektriciteit, gas en water
                </button>
              )}
              <button
                type="button"
                className="p-btn p-btn--secondary p-btn--sm"
                disabled={draft.egw_rates.length >= LIMITS.maxItems}
                onClick={() => setField('egw_rates', [...draft.egw_rates, { id: newId('egw'), label: '', unit: '', price: 0 }])}
              >
                <i className="fa-solid fa-plus" /> Tarief
              </button>
            </div>
          </div>
          <p className="p-section-sub">Prijs per eenheid. Na het verblijf rekent de site het verbruik uit met de meterstanden (komt in een volgende fase).</p>
          {draft.egw_rates.length === 0 ? (
            <p className="p-muted">Nog geen tarieven.</p>
          ) : (
            <div className="vhp-rows">
              {draft.egw_rates.map(r => (
                <div key={r.id} className="vhp-row">
                  <input className="p-input" aria-label="Omschrijving" placeholder="bv. Elektriciteit" value={r.label} maxLength={LIMITS.label} onChange={e => updateEgw(r.id, { label: e.target.value })} />
                  <input type="number" className="p-input vhp-num" aria-label="Prijs per eenheid in euro" min={0} step="0.0001" inputMode="decimal" value={r.price} onChange={e => updateEgw(r.id, { price: Number(e.target.value) || 0 })} />
                  <input className="p-input vhp-per" aria-label="Eenheid" placeholder="kWh" value={r.unit} maxLength={LIMITS.unit} onChange={e => updateEgw(r.id, { unit: e.target.value })} />
                  <button type="button" className="p-btn p-btn--ghost p-btn--icon p-btn--sm" aria-label="Tarief verwijderen" title="Verwijderen" onClick={() => setField('egw_rates', draft.egw_rates.filter(x => x.id !== r.id))}>
                    <i className="fa-solid fa-xmark" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="p-card p-set-card">
          <div className="p-set-card-head">
            <h2 className="p-section-title"><i className="fa-solid fa-circle-info" aria-hidden="true" /> Betaling en info</h2>
          </div>
          <div className="p-form p-form--2">
            <label className="p-field">
              <span className="p-field-label">Rekeningnummer (vzw)</span>
              <input className="p-input" value={draft.bank_iban} maxLength={LIMITS.iban} onChange={e => setField('bank_iban', e.target.value)} />
            </label>
            <div className="p-field">
              <span className="p-field-label">Huishoudelijk reglement (PDF)</span>
              <div className="p-row">
                <label className={`p-btn p-btn--secondary p-btn--sm${uploading ? ' is-disabled' : ''}`}>
                  <i className="fa-solid fa-upload" /> {uploading ? 'Uploaden…' : draft.reglement_url ? 'Vervangen' : 'Uploaden'}
                  <input type="file" accept="application/pdf" hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) uploadReglement(f) }} />
                </label>
                {draft.reglement_url && (
                  <>
                    <a className="p-btn p-btn--ghost p-btn--sm" href={draft.reglement_url} target="_blank" rel="noopener noreferrer">
                      <i className="fa-solid fa-file-pdf" /> Bekijken
                    </a>
                    <button type="button" className="p-btn p-btn--ghost p-btn--sm" onClick={() => setField('reglement_url', '')}>Weghalen</button>
                  </>
                )}
              </div>
            </div>
            <label className="p-field">
              <span className="p-field-label">Meldingen van aanvragen naar</span>
              <input type="email" className="p-input" value={draft.notify_email} maxLength={LIMITS.email} placeholder="verhuur@kriko-m.be" onChange={e => setField('notify_email', e.target.value)} />
              <span className="p-field-hint">Leeg = het verhuuradres uit de site-instellingen. Groepen die antwoorden op hun bevestiging, mailen ook naar dit adres.</span>
            </label>
            <label className="p-field">
              <span className="p-field-label">Getekend contract terug binnen (dagen)</span>
              <input type="number" className="p-input" min={1} max={365} value={draft.contract_days} onChange={e => setField('contract_days', Math.max(1, Math.floor(Number(e.target.value) || 1)))} />
              <span className="p-field-hint">Daarna wordt de aanvraag gemarkeerd. Ze vervalt niet vanzelf.</span>
            </label>
            <label className="p-field p-field--wide">
              <span className="p-field-label">Melding op de verhuurpagina</span>
              <textarea className="p-input" rows={2} maxLength={LIMITS.publicNote} value={draft.public_note} placeholder="bv. Nieuwe periodes voor najaar 2027 verschijnen half januari." onChange={e => setField('public_note', e.target.value)} />
              <span className="p-field-hint">Staat boven de beschikbaarheid. Leeg = geen melding.</span>
            </label>
          </div>
        </section>

        <section className="p-card p-set-card">
          <div className="p-set-card-head">
            <h2 className="p-section-title"><i className="fa-solid fa-calendar-plus" aria-hidden="true" /> Agenda-abonnement</h2>
          </div>
          <p className="p-section-sub">Voeg deze link toe in Google Agenda of je telefoon om alle verhuurperiodes in je eigen agenda te zien. Hou de link geheim: hij toont ook de namen van de groepen.</p>
          {icsUrl ? (
            <div className="p-field">
              <div className="p-input-group">
                <input className="p-input" readOnly value={icsUrl} onFocus={e => e.target.select()} aria-label="Agendalink" />
                <button type="button" className="p-btn p-btn--ghost p-btn--icon p-btn--sm" aria-label="Link kopiëren" title="Kopiëren" onClick={() => copy(icsUrl, 'Agendalink')}>
                  <i className="fa-regular fa-copy" />
                </button>
              </div>
              <div className="p-row">
                <button type="button" className="p-btn p-btn--ghost p-btn--sm" onClick={() => setConfirmNewToken(true)} disabled={savingSettings || settingsDirty}>
                  <i className="fa-solid fa-rotate" /> Nieuwe link maken
                </button>
                {settingsDirty && <span className="p-muted">Bewaar eerst je wijzigingen.</span>}
              </div>
            </div>
          ) : (
            <p className="p-muted">Nog geen link (draai eerst de migratie).</p>
          )}
        </section>
      </div>
    )
  }

  return (
    <div className="p-page">
      {setupError && (
        <div className="p-alert p-alert--warning" role="alert">
          <i className="fa-solid fa-triangle-exclamation" />
          <span>{setupError}</span>
        </div>
      )}

      <Tabs
        label="Verhuur"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'aanvragen', label: 'Aanvragen', icon: 'fa-solid fa-inbox', count: openRequests },
          { id: 'periodes', label: 'Periodes', icon: 'fa-solid fa-calendar-days', count: upcoming.length },
          { id: 'tarieven', label: 'Tarieven en info', icon: 'fa-solid fa-sliders' },
        ]}
      />

      {tab === 'aanvragen' && (
        <AanvragenPanel
          requests={requests}
          egwRates={saved.egw_rates}
          bankIban={saved.bank_iban}
          contractDays={saved.contract_days}
          siteUrl={siteUrl}
          today={today}
          onChange={onRequestChange}
          onToast={setToast}
        />
      )}
      {tab === 'periodes' && renderPeriodes()}
      {tab === 'tarieven' && renderTarieven()}

      {renderPeriodModal()}
      {renderSeriesModal()}

      {deleting && (
        <ConfirmDialog
          title="Periode verwijderen"
          message={`${formatPeriod(deleting.arrival, deleting.departure)} verdwijnt uit het portaal en van de website.`}
          danger
          onConfirm={deletePeriod}
          onCancel={() => setDeleting(null)}
        />
      )}

      {confirmNewToken && (
        <ConfirmDialog
          title="Nieuwe agendalink"
          message="De huidige link werkt daarna niet meer. Wie hem gebruikt, moet de nieuwe link opnieuw toevoegen."
          confirmLabel="Nieuwe link maken"
          onConfirm={() => { setConfirmNewToken(false); saveSettings({ regenerate_ics_token: true }) }}
          onCancel={() => setConfirmNewToken(false)}
        />
      )}

      <SaveBar
        visible={tab === 'tarieven' && settingsDirty}
        saving={savingSettings}
        onSave={() => saveSettings()}
        onCancel={() => setDraft(editablePart(saved))}
      />

      <PortaalToast toast={toast} onClose={() => setToast(null)} />
    </div>
  )
}
