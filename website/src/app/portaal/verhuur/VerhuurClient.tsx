'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import PortaalToast, { type ToastState } from '../_components/PortaalToast'
import ConfirmDialog from '../_components/ConfirmDialog'
import { SaveBar, Tabs } from '../_components/ui'
import { toLocalDateStr } from '../_components/calendarDates'
import AanvragenPanel from './AanvragenPanel'
import KalenderPanel from './KalenderPanel'
import {
  FORFAIT_PER_LABEL,
  LIMITS,
  estimatePrice,
  formatEuro,
  newId,
  type EgwRate,
  type ForfaitPer,
  type RentalForfait,
  type RentalEditableSettings,
  type RentalRequest,
  type RentalSettings,
} from '@/lib/verhuur'

export type VerhuurTab = 'aanvragen' | 'verhuringen' | 'kalender' | 'tarieven'

interface Props {
  initialRequests: RentalRequest[]
  initialOpenNights: string[]
  initialSettings: RentalSettings
  initialTab: VerhuurTab
  siteUrl: string
  setupError: string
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

export default function VerhuurClient({ initialRequests, initialOpenNights, initialSettings, initialTab, siteUrl, setupError }: Props) {
  const router = useRouter()
  const [tab, setTab] = useState<VerhuurTab>(initialTab)
  // Vanuit de kalender: welke aanvraag meteen open moet in Aanvragen of Verhuringen.
  const [openRequestId, setOpenRequestId] = useState<string | null>(null)
  const [requests, setRequests] = useState<RentalRequest[]>(initialRequests)

  // Na router.refresh() komt er een verse lijst van de server: neem ze over. Patroon "state uit props".
  const [prevRequests, setPrevRequests] = useState(initialRequests)
  if (initialRequests !== prevRequests) {
    setPrevRequests(initialRequests)
    setRequests(initialRequests)
  }
  const [openNights, setOpenNights] = useState<string[]>(initialOpenNights)
  const [prevNights, setPrevNights] = useState(initialOpenNights)
  if (initialOpenNights !== prevNights) {
    setPrevNights(initialOpenNights)
    setOpenNights(initialOpenNights)
  }
  const [toast, setToast] = useState<ToastState | null>(null)

  const [saved, setSaved] = useState<RentalSettings>(initialSettings)
  const [draft, setDraft] = useState<RentalEditableSettings>(editablePart(initialSettings))
  const [savingSettings, setSavingSettings] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [confirmNewToken, setConfirmNewToken] = useState(false)

  const today = toLocalDateStr(new Date())
  const settingsDirty = JSON.stringify(draft) !== JSON.stringify(editablePart(saved))

  // Tellers op de tabbladen: nieuwe aanvragen, en verhuringen waar iets voor te doen is
  // (contract nog te sturen of verblijf voorbij en nog niet afgehandeld).
  const newRequests = requests.filter(r => r.status === 'nieuw').length
  const rentalTodo = requests.filter(r =>
    r.status === 'goedgekeurd' || (['contract_verstuurd', 'bevestigd'].includes(r.status) && r.departure <= today)
  ).length

  function onRequestChange(updated: RentalRequest | null, removedId?: string) {
    if (removedId) setRequests(list => list.filter(r => r.id !== removedId))
    if (updated) {
      setRequests(list => list.map(r => (r.id === updated.id ? updated : r)))
      router.refresh()
    }
  }

  function onRequestCreated(request: RentalRequest) {
    setRequests(list => [request, ...list])
    router.refresh()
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
              <span className="p-field-label">Minimum aantal nachten</span>
              <input type="number" className="p-input" min={1} max={LIMITS.maxNights} value={draft.min_nights} onChange={e => setField('min_nights', Math.max(1, Math.floor(Number(e.target.value) || 1)))} />
              <span className="p-field-hint">Korter kan je niet aanvragen op de website.</span>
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
              <textarea className="p-input" rows={2} maxLength={LIMITS.publicNote} value={draft.public_note} placeholder="bv. De data voor najaar 2027 gaan half januari open." onChange={e => setField('public_note', e.target.value)} />
              <span className="p-field-hint">Staat boven de beschikbaarheid. Leeg = geen melding.</span>
            </label>
          </div>
        </section>

        <section className="p-card p-set-card">
          <div className="p-set-card-head">
            <h2 className="p-section-title"><i className="fa-solid fa-calendar-plus" aria-hidden="true" /> Agenda-abonnement</h2>
          </div>
          <p className="p-section-sub">Voeg deze link toe in Google Agenda of je telefoon om alle aanvragen en verhuringen in je eigen agenda te zien. Hou de link geheim: hij toont ook de namen van de groepen.</p>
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
        onChange={t => { setOpenRequestId(null); setTab(t) }}
        tabs={[
          { id: 'aanvragen', label: 'Aanvragen', icon: 'fa-solid fa-inbox', count: newRequests || undefined },
          { id: 'verhuringen', label: 'Verhuringen', icon: 'fa-solid fa-house-flag', count: rentalTodo || undefined },
          { id: 'kalender', label: 'Kalender', icon: 'fa-regular fa-calendar-days' },
          { id: 'tarieven', label: 'Tarieven en info', icon: 'fa-solid fa-sliders' },
        ]}
      />

      {(tab === 'aanvragen' || tab === 'verhuringen') && (
        <AanvragenPanel
          key={tab}
          view={tab}
          initialOpenId={openRequestId}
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
      {tab === 'kalender' && (
        <KalenderPanel
          openNights={openNights}
          requests={requests}
          today={today}
          onOpenNights={setOpenNights}
          onRequestCreated={onRequestCreated}
          onOpenRequest={r => { setOpenRequestId(r.id); setTab(r.status === 'nieuw' ? 'aanvragen' : 'verhuringen') }}
          onToast={setToast}
        />
      )}
      {tab === 'tarieven' && renderTarieven()}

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
