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
  BUILDER_BLOCK_TYPES,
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
 * Soorten blokken zoals de bouwer ze toont: enkel wat de formulieren echt gebruiken.
 * "Aantal per optie" is voor de gebruiker een eigen soort, maar in de data een selectieblok
 * met quantities aan (bv. Eten: 2x stoofvlees, 1x vegi). Oude soorten (telefoon, datum, …)
 * blijven werken en verschijnen enkel in de keuzelijst van een blok dat er al zo een is.
 */
type UiType = BlockType | 'aantallen'
const UI_TYPES: UiType[] = ['aantallen', ...BUILDER_BLOCK_TYPES]
const uiLabel = (t: UiType) => (t === 'aantallen' ? 'Aantal per optie' : BLOCK_TYPE_LABEL[t])
const uiIcon = (t: UiType) => (t === 'aantallen' ? 'fa-solid fa-list-ol' : BLOCK_TYPE_ICON[t])
const uiTypeOf = (b: FormBlock): UiType => (b.type === 'selectie' && b.quantities ? 'aantallen' : b.type)
function newUiBlock(t: UiType): FormBlock {
  return t === 'aantallen' ? { ...newBlock('selectie'), quantities: true, price_mode: 'per_optie' } : newBlock(t)
}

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
  return 'Vaste prijs'
}

function num(value: string): number {
  const n = Number(value.replace(',', '.'))
  return Number.isFinite(n) && n >= 0 ? n : 0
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

  /* ── Blokken (op id; schuiven blijft binnen het eigen deel: formulier of "Na het inschrijven") ── */
  function setBlock(id: string, patch: Partial<FormBlock>) {
    setForm(f => ({ ...f, blocks: f.blocks.map(b => (b.id === id ? { ...b, ...patch } : b)) }))
  }
  /** Nieuw blok achteraan het formulier (vóór "Na het inschrijven") of achteraan "Na het inschrijven". */
  function addBlock(block: FormBlock) {
    setForm(f => ({
      ...f,
      blocks: block.after ? [...f.blocks, block] : [...f.blocks.filter(b => !b.after), block, ...f.blocks.filter(b => b.after)],
    }))
  }
  function removeBlock(id: string) {
    setForm(f => ({ ...f, blocks: f.blocks.filter(b => b.id !== id) }))
  }
  function moveBlock(id: string, delta: number) {
    setForm(f => {
      const i = f.blocks.findIndex(b => b.id === id)
      const t = i + delta
      if (i < 0 || t < 0 || t >= f.blocks.length || f.blocks[t].after !== f.blocks[i].after) return f
      const next = [...f.blocks]
      ;[next[i], next[t]] = [next[t], next[i]]
      return { ...f, blocks: next }
    })
  }
  function duplicateBlock(id: string) {
    setForm(f => {
      const i = f.blocks.findIndex(b => b.id === id)
      if (i < 0) return f
      const b = f.blocks[i]
      const copy: FormBlock = { ...b, id: newId('blok'), options: b.options.map(o => ({ ...o, id: newId('opt') })) }
      return { ...f, blocks: [...f.blocks.slice(0, i + 1), copy, ...f.blocks.slice(i + 1)] }
    })
  }
  function setType(block: FormBlock, ui: UiType) {
    const type: BlockType = ui === 'aantallen' ? 'selectie' : ui
    const keepOptions = isChoice(type) && block.options.length > 0
    setBlock(block.id, {
      type,
      options: isChoice(type) ? (keepOptions ? block.options : [newOption(), newOption()]) : [],
      price_mode: priceModesFor(type).includes(block.price_mode) ? block.price_mode : (ui === 'aantallen' ? 'per_optie' : 'geen'),
      quantities: ui === 'aantallen',
      counts_people: canCountPeople(type) ? block.counts_people : false,
      required: type === 'tekst' ? false : block.required,
    })
  }
  function setOption(block: FormBlock, oi: number, patch: Partial<BlockOption>) {
    setBlock(block.id, { options: block.options.map((o, j) => (j === oi ? { ...o, ...patch } : o)) })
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
          title: payload.title, slug: payload.slug, intro: payload.intro,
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
  function renderOption(block: FormBlock, option: BlockOption, oi: number) {
    const marker = block.type === 'meerkeuze' ? 'fa-regular fa-circle' : block.type === 'selectie' ? 'fa-regular fa-square' : null
    return (
      <div key={option.id} className="p-evf-opt">
        {block.quantities
          ? <span className="p-evf-opt-mark p-evf-opt-nr" aria-hidden="true">&times;</span>
          : marker ? <i className={`${marker} p-evf-opt-mark`} aria-hidden="true" /> : <span className="p-evf-opt-mark p-evf-opt-nr">{oi + 1}.</span>}
        <input className="p-input p-evf-opt-label" value={option.label} maxLength={80} placeholder={`Optie ${oi + 1}`} aria-label={`Optie ${oi + 1}`} onChange={e => setOption(block, oi, { label: e.target.value })} />
        {block.price_mode === 'per_optie' && (
          <label className="p-ev-num p-evf-price" title="Prijs">
            <span>€</span>
            <input className="p-input" inputMode="decimal" value={option.price || ''} placeholder="0" aria-label={`Prijs van optie ${oi + 1}`} onChange={e => setOption(block, oi, { price: num(e.target.value) })} />
          </label>
        )}
        <button type="button" className="p-btn p-btn--ghost p-btn--icon p-btn--sm" onClick={() => setBlock(block.id, { options: block.options.filter((_, j) => j !== oi) })} aria-label={`Optie ${oi + 1} weghalen`} title="Weghalen">
          <i className="fa-solid fa-xmark" />
        </button>
      </div>
    )
  }

  function renderBlockBody(block: FormBlock) {
    if (isChoice(block.type)) {
      return (
        <div className="p-evf-opts">
          {block.options.map((o, oi) => renderOption(block, o, oi))}
          <button type="button" className="p-btn p-btn--ghost p-btn--sm p-evf-add-opt" onClick={() => setBlock(block.id, { options: [...block.options, newOption()] })} disabled={block.options.length >= 30}>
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

  /** Pijltjes (binnen het eigen deel), dupliceren en weghalen. */
  function renderBlockActions(block: FormBlock, list: FormBlock[], opts: { duplicate: boolean; remove: boolean }) {
    const i = list.findIndex(b => b.id === block.id)
    return (
      <>
        <button type="button" className="p-btn p-btn--ghost p-btn--icon p-btn--sm" onClick={() => moveBlock(block.id, -1)} disabled={i === 0} aria-label="Blok hoger" title="Hoger"><i className="fa-solid fa-arrow-up" /></button>
        <button type="button" className="p-btn p-btn--ghost p-btn--icon p-btn--sm" onClick={() => moveBlock(block.id, 1)} disabled={i === list.length - 1} aria-label="Blok lager" title="Lager"><i className="fa-solid fa-arrow-down" /></button>
        {opts.duplicate && <button type="button" className="p-btn p-btn--ghost p-btn--icon p-btn--sm" onClick={() => duplicateBlock(block.id)} aria-label="Blok dupliceren" title="Dupliceren"><i className="fa-regular fa-copy" /></button>}
        {opts.remove && <button type="button" className="p-btn p-btn--danger-ghost p-btn--icon p-btn--sm" onClick={() => removeBlock(block.id)} aria-label="Blok weghalen" title="Weghalen"><i className="fa-solid fa-trash-can" /></button>}
      </>
    )
  }

  function renderBlockFoot(block: FormBlock, list: FormBlock[]) {
    const modes = priceModesFor(block.type)
    return (
      <div className="p-evf-foot">
        <div className="p-evf-foot-opts">
          {modes.length > 1 && (
            <select className="p-input p-input--sm p-evf-pricemode" value={block.price_mode} onChange={e => setBlock(block.id, { price_mode: e.target.value as PriceMode })} aria-label="Prijs">
              {modes.map(m => <option key={m} value={m}>{priceModeLabel(block.type, m)}</option>)}
            </select>
          )}
          {block.price_mode === 'zelfde' && (
            <label className="p-ev-num p-evf-price" title="Prijs">
              <span>€</span>
              <input className="p-input p-input--sm" inputMode="decimal" value={block.price || ''} placeholder="0" aria-label="Prijs" onChange={e => setBlock(block.id, { price: num(e.target.value) })} />
            </label>
          )}
          {canCountPeople(block.type) && (
            <label className="p-check p-evf-check" title="De gekozen aantallen tellen mee als personen in het overzicht">
              <input type="checkbox" checked={block.counts_people} onChange={e => setBlock(block.id, { counts_people: e.target.checked })} />
              Telt als personen
            </label>
          )}
        </div>
        <div className="p-evf-foot-actions">
          {renderBlockActions(block, list, { duplicate: true, remove: true })}
          {block.type !== 'tekst' && (
            <>
              <span className="p-evf-sep" aria-hidden="true" />
              <span className="p-evf-required">
                Verplicht
                <button type="button" role="switch" aria-checked={block.required} className="p-switch p-switch--sm" onClick={() => setBlock(block.id, { required: !block.required })} aria-label="Verplicht">
                  <span />
                </button>
              </span>
            </>
          )}
        </div>
      </div>
    )
  }

  /** Het vaste blok "Jouw gegevens": niet te bewerken of weg te halen, wel te verschuiven. */
  function renderGegevens(block: FormBlock, list: FormBlock[]) {
    return (
      <section key={block.id} className="p-card p-evf-block p-evf-gegevens">
        <div className="p-evf-gegevens-head">
          <i className={BLOCK_TYPE_ICON.gegevens} aria-hidden="true" />
          <strong>Jouw gegevens</strong>
          <span className="p-muted">vast blok in elk formulier</span>
        </div>
        <div className="p-evf-gegevens-fields">
          <span className="p-evf-sample">Voornaam *</span>
          <span className="p-evf-sample">Naam *</span>
          <span className="p-evf-sample">E-mailadres *</span>
        </div>
        <div className="p-evf-foot">
          <span className="p-field-hint">Iedereen vult dit in; de bevestigingsmail gaat naar dit e-mailadres.</span>
          <div className="p-evf-foot-actions">{renderBlockActions(block, list, { duplicate: false, remove: false })}</div>
        </div>
      </section>
    )
  }

  function renderBlock(block: FormBlock, list: FormBlock[]) {
    if (block.type === 'gegevens') return renderGegevens(block, list)
    const types = UI_TYPES.includes(uiTypeOf(block)) ? UI_TYPES : [...UI_TYPES, uiTypeOf(block)]
    return (
      <section key={block.id} className="p-card p-evf-block">
        <div className="p-evf-block-head">
          <input
            className="p-input p-evf-block-title"
            value={block.title}
            maxLength={160}
            onChange={e => setBlock(block.id, { title: e.target.value })}
            placeholder={block.type === 'tekst' ? 'Titel' : 'Vraag'}
            aria-label="Titel van het blok"
          />
          <div className="p-evf-type">
            <i className={uiIcon(uiTypeOf(block))} aria-hidden="true" />
            <select className="p-input" value={uiTypeOf(block)} onChange={e => setType(block, e.target.value as UiType)} aria-label="Soort blok">
              {types.map(t => <option key={t} value={t}>{uiLabel(t)}</option>)}
            </select>
          </div>
        </div>
        <textarea
          className="p-input p-evf-block-desc"
          rows={block.type === 'tekst' ? Math.min(12, Math.max(2, block.description.split('\n').length + 1)) : 1}
          maxLength={2000}
          value={block.description}
          onChange={e => setBlock(block.id, { description: e.target.value })}
          placeholder={block.type === 'tekst' ? 'Tekst' : 'Uitleg (optioneel)'}
          aria-label="Uitleg bij het blok"
        />
        {renderBlockBody(block)}
        {renderBlockFoot(block, list)}
      </section>
    )
  }

  /** Tekstblok onder "Na het inschrijven": titel en tekst, verder niets. */
  function renderAfterBlock(block: FormBlock, list: FormBlock[]) {
    return (
      <section key={block.id} className="p-card p-evf-block">
        <input
          className="p-input p-evf-block-title"
          value={block.title}
          maxLength={160}
          onChange={e => setBlock(block.id, { title: e.target.value })}
          placeholder="Titel (optioneel)"
          aria-label="Titel van het tekstblok"
        />
        <textarea
          className="p-input p-evf-block-desc"
          rows={Math.min(12, Math.max(2, block.description.split('\n').length + 1))}
          maxLength={2000}
          value={block.description}
          onChange={e => setBlock(block.id, { description: e.target.value })}
          placeholder="Tekst, bv. 'Tot dan! Breng je inschrijvingsnummer mee.'"
          aria-label="Tekst"
        />
        <div className="p-evf-foot p-evf-foot--end">
          <div className="p-evf-foot-actions">{renderBlockActions(block, list, { duplicate: false, remove: true })}</div>
        </div>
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
          {close => UI_TYPES.map(t => (
            <button key={t} type="button" role="menuitem" className="p-menu-item" onClick={() => { close(); addBlock(newUiBlock(t)) }}>
              <i className={uiIcon(t)} /> {uiLabel(t)}
            </button>
          ))}
        </PopoverMenu>
      </div>
    )
  }

  /** Tweede deel: wat mensen zien na het inschrijven (scherm en bevestigingsmail). */
  function renderAfter() {
    const list = form.blocks.filter(b => b.after)
    return (
      <>
        <div className="p-evf-part">
          <i className="fa-solid fa-circle-check" aria-hidden="true" />
          <h2>Na het inschrijven</h2>
          <span className="p-muted">op het scherm en in de bevestigingsmail</span>
        </div>
        {list.map(b => renderAfterBlock(b, list))}
        <div className="p-evf-add">
          <button type="button" className="p-btn p-btn--secondary" onClick={() => addBlock({ ...newBlock('tekst'), after: true })}>
            <i className="fa-solid fa-plus" /> Tekstblok
          </button>
        </div>
      </>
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

  const beforeList = form.blocks.filter(b => !b.after)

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
          {beforeList.map(b => renderBlock(b, beforeList))}
          {beforeList.length <= 1 && (
            <EmptyState icon="fa-solid fa-list" title="Nog geen vragen" text="Voeg een blok toe: een keuze, een vraag of een stuk tekst." />
          )}
          {renderAddMenu()}
          {renderAfter()}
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
