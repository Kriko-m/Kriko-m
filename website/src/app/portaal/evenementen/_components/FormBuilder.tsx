'use client'

import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import ConfirmDialog from '../../_components/ConfirmDialog'
import PortaalToast, { type ToastState } from '../../_components/PortaalToast'
import { EmptyState, IconLabel, PopoverMenu, SaveBar } from '../../_components/ui'
import FormPreviewModal from './FormPreviewModal'
import FormStatusBadge from './FormStatusBadge'
import type { CalendarEvent } from '@/lib/types'
import {
  BLOCK_TYPES,
  BLOCK_TYPE_ICON,
  BLOCK_TYPE_LABEL,
  STATUS_LABEL,
  canCountPeople,
  formHasPrices,
  formProblems,
  formatReference,
  sameIban,
  isChoice,
  newBlock,
  newId,
  newOption,
  priceModesFor,
  slugify,
  type BlockOption,
  type BlockType,
  type EventForm,
  type FormBlock,
  type FormStatus,
  type PriceMode,
  VZW_IBAN,
} from '@/lib/evenementen'

interface Props {
  initialForm: EventForm
  event: CalendarEvent | null
  registrationCount: number
  siteUrl: string
  onDirtyChange: (dirty: boolean) => void
  onDeleted: () => void
}

/**
 * Soorten blokken zoals de bouwer ze toont. "Aantal per optie" is een eigen soort voor de gebruiker,
 * maar in de data een selectieblok met quantities aan (bv. Eten: 2x stoofvlees, 1x vegi).
 */
type UiType = BlockType | 'aantallen'
const UI_TYPES: UiType[] = BLOCK_TYPES.flatMap(t => (t === 'selectie' ? [t, 'aantallen' as const] : [t]))
const uiLabel = (t: UiType) => (t === 'aantallen' ? 'Aantal per optie' : BLOCK_TYPE_LABEL[t])
const uiIcon = (t: UiType) => (t === 'aantallen' ? 'fa-solid fa-list-ol' : BLOCK_TYPE_ICON[t])
const uiTypeOf = (b: FormBlock): UiType => (b.type === 'selectie' && b.quantities ? 'aantallen' : b.type)
function newUiBlock(t: UiType): FormBlock {
  return t === 'aantallen' ? { ...newBlock('selectie'), quantities: true, price_mode: 'per_optie' } : newBlock(t)
}

/** Veelgebruikte blokken met één klik (BBQ, Bidongfeesten, Kubb-toernooi). */
const PRESETS: { label: string; type: UiType; block: Partial<FormBlock> }[] = [
  { label: 'Eten (aantal per gerecht)', type: 'aantallen', block: { title: 'Eten', counts_people: true } },
  { label: 'Opmerkingen (allergieën, …)', type: 'lang', block: { title: 'Opmerkingen (allergieën, halal, vegan, …)' } },
  { label: 'Gsm-nummer', type: 'telefoon', block: { title: 'Gsm-nummer', required: true } },
  { label: 'Teamnaam', type: 'kort', block: { title: 'Teamnaam', required: true } },
  { label: 'Aan tafel bij', type: 'kort', block: { title: 'Bij welke familie wil je graag aan tafel?' } },
]

const STATUS_HINT: Record<FormStatus, string> = {
  concept: 'Enkel zichtbaar in het portaal',
  open: 'Iedereen met de link kan inschrijven',
  gesloten: 'Pagina blijft, inschrijven kan niet meer',
}

function priceModeLabel(type: BlockType, mode: PriceMode): string {
  if (mode === 'geen') return 'Geen prijs'
  if (mode === 'per_optie') return 'Prijs per optie'
  if (type === 'getal') return 'Prijs per stuk'
  if (type === 'tekst') return 'Vast bedrag'
  return 'Zelfde prijs voor elke optie'
}

function move<T>(list: T[], index: number, delta: number): T[] {
  const target = index + delta
  if (target < 0 || target >= list.length) return list
  const next = [...list]
  ;[next[index], next[target]] = [next[target], next[index]]
  return next
}

function num(value: string, whole = false): number {
  const n = Number(value.replace(',', '.'))
  if (!Number.isFinite(n) || n < 0) return 0
  return whole ? Math.floor(n) : n
}

export default function FormBuilder({ initialForm, event, registrationCount, siteUrl, onDirtyChange, onDeleted }: Props) {
  const router = useRouter()
  const [saved, setSaved] = useState(initialForm)
  const [form, setForm] = useState(initialForm)
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState<ToastState | null>(null)
  const [preview, setPreview] = useState(false)
  const [otherIban, setOtherIban] = useState(() => !sameIban(initialForm.bank_iban, VZW_IBAN))
  const [confirmDelete, setConfirmDelete] = useState(false)

  const dirty = useMemo(() => JSON.stringify(form) !== JSON.stringify(saved), [form, saved])
  const problems = useMemo(() => formProblems(form), [form])
  const priced = formHasPrices(form)
  const publicUrl = `${siteUrl}/evenementen/${form.slug}`
  useEffect(() => { onDirtyChange(dirty) }, [dirty, onDirtyChange])

  function set<K extends keyof EventForm>(key: K, value: EventForm[K]) {
    setForm(f => ({ ...f, [key]: value }))
  }

  /* ── Blokken ─────────────────────────────────────────────────────── */
  function setBlock(index: number, patch: Partial<FormBlock>) {
    setForm(f => ({ ...f, blocks: f.blocks.map((b, i) => (i === index ? { ...b, ...patch } : b)) }))
  }
  function addBlock(block: FormBlock) {
    setForm(f => ({ ...f, blocks: [...f.blocks, block] }))
  }
  function duplicateBlock(index: number) {
    const b = form.blocks[index]
    const copy: FormBlock = { ...b, id: newId('blok'), options: b.options.map(o => ({ ...o, id: newId('opt') })) }
    setForm(f => ({ ...f, blocks: [...f.blocks.slice(0, index + 1), copy, ...f.blocks.slice(index + 1)] }))
  }
  function setType(index: number, ui: UiType) {
    const b = form.blocks[index]
    const type: BlockType = ui === 'aantallen' ? 'selectie' : ui
    const keepOptions = isChoice(type) && b.options.length > 0
    setBlock(index, {
      type,
      options: isChoice(type) ? (keepOptions ? b.options : [newOption(), newOption()]) : [],
      price_mode: priceModesFor(type).includes(b.price_mode) ? b.price_mode : 'geen',
      quantities: ui === 'aantallen',
      counts_people: canCountPeople(type) ? b.counts_people : false,
      required: type === 'tekst' ? false : b.required,
    })
  }
  function setOption(bi: number, oi: number, patch: Partial<BlockOption>) {
    setBlock(bi, { options: form.blocks[bi].options.map((o, j) => (j === oi ? { ...o, ...patch } : o)) })
  }

  /* ── Opslaan ─────────────────────────────────────────────────────── */
  async function save(overrides?: Partial<EventForm>) {
    const payload = { ...form, ...overrides }
    setSaving(true)
    try {
      const res = await fetch(`/api/admin/evenementen/formulieren/${form.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: payload.title, slug: payload.slug, intro: payload.intro, confirmation_text: payload.confirmation_text,
          status: payload.status, closes_on: payload.closes_on, ref_prefix: payload.ref_prefix, bank_iban: payload.bank_iban,
          allow_pay_on_site: payload.allow_pay_on_site, blocks: payload.blocks,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setToast({ type: 'error', text: data.error || 'Opslaan mislukt.' })
        return false
      }
      setSaved(data as EventForm)
      setForm(data as EventForm)
      setToast({ type: 'success', text: overrides?.status ? `Formulier staat op ${STATUS_LABEL[overrides.status].toLowerCase()}.` : 'Formulier opgeslagen.' })
      router.refresh()
      return true
    } catch {
      setToast({ type: 'error', text: 'Netwerkfout bij het opslaan.' })
      return false
    } finally {
      setSaving(false)
    }
  }

  function changeStatus(status: FormStatus) {
    if (status === saved.status && !dirty) return
    if (status === 'open' && problems.length) {
      setToast({ type: 'error', text: `Nog niet klaar om te openen: ${problems.join(' ')}` })
      return
    }
    save({ status })
  }

  async function handleDelete() {
    setConfirmDelete(false)
    const res = await fetch(`/api/admin/evenementen/formulieren/${form.id}`, { method: 'DELETE' })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      setToast({ type: 'error', text: data.error || 'Verwijderen mislukt.' })
      return
    }
    onDeleted()
  }

  /* ── Balk bovenaan de pagina: status, voorbeeld, ⋮ ────────────── */
  function renderToolbar() {
    return (
      <div className="p-toolbar p-evd-pagebar">
        <PopoverMenu
          align="start"
          label="Status van het formulier"
          buttonClassName="p-btn p-btn--ghost p-evf-status"
          trigger={<><FormStatusBadge form={saved} /> <i className="fa-solid fa-chevron-down p-btn-caret" aria-hidden="true" /></>}
        >
          {close => (
            <>
              {(['concept', 'open', 'gesloten'] as FormStatus[]).map(s => (
                <button
                  key={s}
                  type="button"
                  role="menuitemradio"
                  aria-checked={saved.status === s}
                  className={`p-menu-item p-evf-status-item${saved.status === s ? ' is-active' : ''}`}
                  onClick={() => { close(); changeStatus(s) }}
                >
                  <span className={`p-evd-dot p-evd-dot--${s}`} aria-hidden="true" />
                  <span><strong>{STATUS_LABEL[s]}</strong><small>{STATUS_HINT[s]}</small></span>
                </button>
              ))}
            </>
          )}
        </PopoverMenu>
        <span className="p-toolbar-spacer" />
        <button type="button" className="p-btn p-btn--ghost" onClick={() => setPreview(true)}>
          <IconLabel icon="fa-solid fa-eye" label="Voorbeeld" />
        </button>
        <PopoverMenu label="Meer acties voor dit formulier" buttonClassName="p-btn p-btn--ghost p-btn--icon">
          {close => (
            <button
              type="button"
              role="menuitem"
              className="p-menu-item p-menu-item--danger"
              disabled={registrationCount > 0}
              title={registrationCount > 0 ? 'Kan niet: er zijn al inschrijvingen.' : undefined}
              onClick={() => { close(); setConfirmDelete(true) }}
            >
              <i className="fa-solid fa-trash-can" /> Formulier verwijderen
            </button>
          )}
        </PopoverMenu>
      </div>
    )
  }

  /* ── Kop van het formulier ───────────────────────────────────────── */
  function renderHead() {
    return (
      <section className="p-card p-evf-head">
        <input
          className="p-evf-title"
          value={form.title}
          maxLength={120}
          onChange={e => set('title', e.target.value)}
          placeholder="Titel van het formulier"
          aria-label="Titel van het formulier"
        />
        <textarea
          className="p-evf-intro"
          rows={Math.min(14, Math.max(2, form.intro.split('\n').length + 1))}
          maxLength={4000}
          value={form.intro}
          onChange={e => set('intro', e.target.value)}
          placeholder="Uitleg: menu, planning, thema …"
          aria-label="Uitleg bovenaan het formulier"
        />
      </section>
    )
  }

  /* ── Eén blok ────────────────────────────────────────────────────── */
  function renderOption(block: FormBlock, bi: number, option: BlockOption, oi: number) {
    const marker = block.type === 'meerkeuze' ? 'fa-regular fa-circle' : block.type === 'selectie' ? 'fa-regular fa-square' : null
    return (
      <div key={option.id} className="p-evf-opt">
        {block.quantities
          ? <span className="p-evf-opt-mark p-evf-opt-nr" aria-hidden="true">&times;</span>
          : marker ? <i className={`${marker} p-evf-opt-mark`} aria-hidden="true" /> : <span className="p-evf-opt-mark p-evf-opt-nr">{oi + 1}.</span>}
        <input className="p-input p-evf-opt-label" value={option.label} maxLength={80} placeholder={`Optie ${oi + 1}`} aria-label={`Optie ${oi + 1}`} onChange={e => setOption(bi, oi, { label: e.target.value })} />
        {block.price_mode === 'per_optie' && (
          <>
            <label className="p-ev-num p-evf-price" title="Prijs">
              <span>€</span>
              <input className="p-input" inputMode="decimal" value={option.price || ''} placeholder="0" aria-label={`Prijs van optie ${oi + 1}`} onChange={e => setOption(bi, oi, { price: num(e.target.value) })} />
            </label>
            <label className="p-ev-num p-evf-jetons" title="Jetons die deze optie meegeeft">
              <i className="fa-solid fa-coins" aria-hidden="true" />
              <input className="p-input" inputMode="numeric" value={option.jetons || ''} placeholder="0" aria-label={`Jetons bij optie ${oi + 1}`} onChange={e => setOption(bi, oi, { jetons: num(e.target.value, true) })} />
            </label>
          </>
        )}
        <button type="button" className="p-btn p-btn--ghost p-btn--icon p-btn--sm" onClick={() => setBlock(bi, { options: block.options.filter((_, j) => j !== oi) })} aria-label={`Optie ${oi + 1} weghalen`} title="Weghalen">
          <i className="fa-solid fa-xmark" />
        </button>
      </div>
    )
  }

  function renderBlockBody(block: FormBlock, bi: number) {
    if (isChoice(block.type)) {
      return (
        <div className="p-evf-opts">
          {block.options.map((o, oi) => renderOption(block, bi, o, oi))}
          <button type="button" className="p-btn p-btn--ghost p-btn--sm p-evf-add-opt" onClick={() => setBlock(bi, { options: [...block.options, newOption()] })} disabled={block.options.length >= 30}>
            <i className="fa-solid fa-plus" /> Optie
          </button>
        </div>
      )
    }
    if (block.type === 'tekst') return null
    const sample: Record<string, string> = {
      kort: 'Kort antwoord', lang: 'Lang antwoord', getal: 'Aantal (0, 1, 2 …)', telefoon: 'Telefoonnummer', email: 'E-mailadres', datum: 'dd/mm/jjjj',
    }
    return <div className="p-evf-sample">{sample[block.type]}</div>
  }

  function renderBlockFoot(block: FormBlock, bi: number) {
    const modes = priceModesFor(block.type)
    return (
      <div className="p-evf-foot">
        <div className="p-evf-foot-opts">
          {modes.length > 1 && (
            <select className="p-input p-input--sm p-evf-pricemode" value={block.price_mode} onChange={e => setBlock(bi, { price_mode: e.target.value as PriceMode })} aria-label="Prijs">
              {modes.map(m => <option key={m} value={m}>{priceModeLabel(block.type, m)}</option>)}
            </select>
          )}
          {block.price_mode === 'zelfde' && (
            <>
              <label className="p-ev-num p-evf-price" title="Prijs">
                <span>€</span>
                <input className="p-input p-input--sm" inputMode="decimal" value={block.price || ''} placeholder="0" aria-label="Prijs" onChange={e => setBlock(bi, { price: num(e.target.value) })} />
              </label>
              <label className="p-ev-num p-evf-jetons" title="Jetons">
                <i className="fa-solid fa-coins" aria-hidden="true" />
                <input className="p-input p-input--sm" inputMode="numeric" value={block.jetons || ''} placeholder="0" aria-label="Jetons" onChange={e => setBlock(bi, { jetons: num(e.target.value, true) })} />
              </label>
            </>
          )}
          {canCountPeople(block.type) && (
            <label className="p-check p-evf-check" title="De gekozen aantallen tellen mee als personen in het overzicht">
              <input type="checkbox" checked={block.counts_people} onChange={e => setBlock(bi, { counts_people: e.target.checked })} />
              Telt als personen
            </label>
          )}
        </div>
        <div className="p-evf-foot-actions">
          <button type="button" className="p-btn p-btn--ghost p-btn--icon p-btn--sm" onClick={() => set('blocks', move(form.blocks, bi, -1))} disabled={bi === 0} aria-label="Blok hoger" title="Hoger"><i className="fa-solid fa-arrow-up" /></button>
          <button type="button" className="p-btn p-btn--ghost p-btn--icon p-btn--sm" onClick={() => set('blocks', move(form.blocks, bi, 1))} disabled={bi === form.blocks.length - 1} aria-label="Blok lager" title="Lager"><i className="fa-solid fa-arrow-down" /></button>
          <button type="button" className="p-btn p-btn--ghost p-btn--icon p-btn--sm" onClick={() => duplicateBlock(bi)} aria-label="Blok dupliceren" title="Dupliceren"><i className="fa-regular fa-copy" /></button>
          <button type="button" className="p-btn p-btn--danger-ghost p-btn--icon p-btn--sm" onClick={() => set('blocks', form.blocks.filter((_, i) => i !== bi))} aria-label="Blok weghalen" title="Weghalen"><i className="fa-solid fa-trash-can" /></button>
          {block.type !== 'tekst' && (
            <>
              <span className="p-evf-sep" aria-hidden="true" />
              <span className="p-evf-required">
                Verplicht
                <button type="button" role="switch" aria-checked={block.required} className="p-switch p-switch--sm" onClick={() => setBlock(bi, { required: !block.required })} aria-label="Verplicht">
                  <span />
                </button>
              </span>
            </>
          )}
        </div>
      </div>
    )
  }

  function renderBlock(block: FormBlock, bi: number) {
    return (
      <section key={block.id} className="p-card p-evf-block">
        <div className="p-evf-block-head">
          <input
            className="p-input p-evf-block-title"
            value={block.title}
            maxLength={160}
            onChange={e => setBlock(bi, { title: e.target.value })}
            placeholder={block.type === 'tekst' ? 'Titel' : 'Vraag'}
            aria-label="Titel van het blok"
          />
          <div className="p-evf-type">
            <i className={uiIcon(uiTypeOf(block))} aria-hidden="true" />
            <select className="p-input" value={uiTypeOf(block)} onChange={e => setType(bi, e.target.value as UiType)} aria-label="Soort blok">
              {UI_TYPES.map(t => <option key={t} value={t}>{uiLabel(t)}</option>)}
            </select>
          </div>
        </div>
        <textarea
          className="p-input p-evf-block-desc"
          rows={block.type === 'tekst' ? Math.min(12, Math.max(2, block.description.split('\n').length + 1)) : 1}
          maxLength={2000}
          value={block.description}
          onChange={e => setBlock(bi, { description: e.target.value })}
          placeholder={block.type === 'tekst' ? 'Tekst' : 'Uitleg (optioneel)'}
          aria-label="Uitleg bij het blok"
        />
        {renderBlockBody(block, bi)}
        {renderBlockFoot(block, bi)}
      </section>
    )
  }

  function renderAddMenu() {
    return (
      <div className="p-evf-add">
        <PopoverMenu
          label="Blok toevoegen"
          align="start"
          buttonClassName="p-btn p-btn--secondary"
          trigger={<><i className="fa-solid fa-plus" /> Blok</>}
        >
          {close => (
            <>
              {UI_TYPES.map(t => (
                <button key={t} type="button" role="menuitem" className="p-menu-item" onClick={() => { close(); addBlock(newUiBlock(t)) }}>
                  <i className={uiIcon(t)} /> {uiLabel(t)}
                </button>
              ))}
              <div className="p-menu-sep" />
              <div className="p-menu-head"><small>Veelgebruikt</small></div>
              {PRESETS.map(p => (
                <button key={p.label} type="button" role="menuitem" className="p-menu-item" onClick={() => { close(); addBlock({ ...newUiBlock(p.type), ...p.block }) }}>
                  <i className={uiIcon(p.type)} /> {p.label}
                </button>
              ))}
            </>
          )}
        </PopoverMenu>
      </div>
    )
  }

  /* ── Instellingen (kaart naast de bouwer) ────────────────────────── */
  function renderIban() {
    if (!otherIban) {
      return (
        <div className="p-field">
          <span className="p-field-label">Rekeningnummer</span>
          <span className="p-evf-iban">{VZW_IBAN} <span className="p-muted">(vzw)</span></span>
          <button type="button" className="p-evf-iban-switch" onClick={() => setOtherIban(true)}>Ander rekeningnummer gebruiken</button>
        </div>
      )
    }
    return (
      <label className="p-field">
        <span className="p-field-label">Rekeningnummer</span>
        <input className="p-input" value={form.bank_iban} maxLength={40} onChange={e => set('bank_iban', e.target.value.toUpperCase())} placeholder="BE.. .... .... ...." />
        <button type="button" className="p-evf-iban-switch" onClick={() => { set('bank_iban', VZW_IBAN); setOtherIban(false) }}>
          Rekening van de vzw gebruiken
        </button>
      </label>
    )
  }

  function renderSettings() {
    return (
      <section className="p-card p-section p-evf-settings" aria-label="Instellingen van het formulier">
        <h2 className="p-section-title">Instellingen</h2>
        <div className="p-form">
          <label className="p-field">
            <span className="p-field-label">Link</span>
            <div className="p-ev-slug">
              <span className="p-muted">…/evenementen/</span>
              <input className="p-input" value={form.slug} maxLength={60} onChange={e => set('slug', e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))} onBlur={() => set('slug', slugify(form.slug))} />
            </div>
            {saved.status !== 'concept' && form.slug !== saved.slug && <span className="p-field-hint">Wie de oude link kreeg, komt op een foutpagina.</span>}
          </label>
          <label className="p-field">
            <span className="p-field-label">Inschrijven tot en met</span>
            <input type="date" className="p-input" value={form.closes_on ?? ''} onChange={e => set('closes_on', e.target.value || null)} />
            <span className="p-field-hint">Leeg = geen deadline</span>
          </label>
        </div>

        <h3 className="p-evf-settings-sub">Betaling</h3>
        {priced ? (
          <div className="p-form">
            {renderIban()}
            <label className="p-field">
              <span className="p-field-label">Begin van de mededeling</span>
              <input
                className="p-input"
                value={form.ref_prefix}
                maxLength={10}
                disabled={registrationCount > 0}
                onChange={e => set('ref_prefix', e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
              />
              <span className="p-field-hint">bv. {formatReference(form.ref_prefix || 'BBQ27', 1)}{registrationCount > 0 ? ' · ligt vast' : ''}</span>
            </label>
            <label className="p-check">
              <input type="checkbox" checked={form.allow_pay_on_site} onChange={e => set('allow_pay_on_site', e.target.checked)} />
              Ook betalen aan de kassa (cash of Payconiq)
            </label>
          </div>
        ) : (
          <p className="p-field-hint">Geen prijzen in dit formulier: er wordt niets over betalen gevraagd.</p>
        )}
      </section>
    )
  }

  /* ── Laatste kaart: wat mensen zien na het inschrijven ───────────── */
  function renderConfirmation() {
    return (
      <section className="p-card p-evf-block p-evf-confirm">
        <div className="p-evf-confirm-head">
          <i className="fa-solid fa-circle-check" aria-hidden="true" />
          <strong>Na het inschrijven</strong>
          <span className="p-muted">op het scherm en in de bevestigingsmail</span>
        </div>
        <textarea
          className="p-input"
          rows={3}
          maxLength={2000}
          value={form.confirmation_text}
          onChange={e => set('confirmation_text', e.target.value)}
          placeholder="Extra tekst, bv. 'Tot dan! Breng je jetons mee.'"
          aria-label="Tekst na het inschrijven"
        />
      </section>
    )
  }

  return (
    <div className="p-evf-wrap">
      {renderToolbar()}

      {saved.status === 'open' && problems.length > 0 && (
        <div className="p-alert p-alert--warning" role="alert">
          <i className="fa-solid fa-triangle-exclamation" />
          <span>{problems.join(' ')}</span>
        </div>
      )}

      <div className="p-evf-layout">
        <div className="p-evf">
          {renderHead()}
          {form.blocks.length === 0
            ? <EmptyState icon="fa-solid fa-list" title="Nog geen blokken" text="Voeg een blok toe: een keuze, een vraag of een stuk tekst." />
            : form.blocks.map(renderBlock)}
          {renderAddMenu()}
          {renderConfirmation()}
        </div>
        <aside className="p-evf-aside">{renderSettings()}</aside>
      </div>

      <SaveBar visible={dirty} saving={saving} onSave={() => save()} onCancel={() => setForm(saved)} />

      {preview && (
        <FormPreviewModal form={form} savedForm={saved} event={event} publicUrl={publicUrl} onClose={() => setPreview(false)} />
      )}

      {confirmDelete && (
        <ConfirmDialog
          title="Formulier verwijderen"
          message={`Wil je "${form.title}" verwijderen? Dit kan niet ongedaan gemaakt worden.`}
          confirmLabel="Verwijderen"
          danger
          onConfirm={handleDelete}
          onCancel={() => setConfirmDelete(false)}
        />
      )}

      <PortaalToast toast={toast} onClose={() => setToast(null)} />
    </div>
  )
}
