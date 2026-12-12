'use client'

import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import ConfirmDialog from '../../_components/ConfirmDialog'
import PortaalToast, { type ToastState } from '../../_components/PortaalToast'
import { EmptyState, SaveBar } from '../../_components/ui'
import FormPreviewModal from './FormPreviewModal'
import FormStatusBadge from './FormStatusBadge'
import type { CalendarEvent } from '@/lib/types'
import {
  FIELD_TYPE_LABEL,
  SECTION_TYPE_LABEL,
  STATUS_LABEL,
  formHasPrices,
  formProblems,
  formatReference,
  newId,
  slugify,
  type EventForm,
  type EventFormField,
  type EventFormItem,
  type EventFormSection,
  type FieldType,
  type FormStatus,
  type SectionType,
} from '@/lib/evenementen'

interface Props {
  initialForm: EventForm
  event: CalendarEvent | null
  registrationCount: number
  siteUrl: string
  onDirtyChange: (dirty: boolean) => void
  onDeleted: () => void
}

type QuickField = Pick<EventFormField, 'label' | 'help' | 'type' | 'required' | 'options'>

/** Veelgebruikte vragen met één klik (BBQ, Bidongfeesten, Kubb-toernooi). */
const QUICK_FIELDS: QuickField[] = [
  { label: 'Opmerkingen (allergieën, halal, vegan, …)', help: '', type: 'textarea', required: false },
  { label: 'Bij welke familie wil je graag aan tafel?', help: 'We houden er bij de tafelschikking zoveel mogelijk rekening mee.', type: 'text', required: false },
  { label: 'Teamnaam', help: '', type: 'text', required: true },
  { label: 'Aantal spelers', help: '', type: 'keuze', required: true, options: ['2', '3', '4'] },
  { label: 'Gsm-nummer', help: 'Zo kunnen we je bereiken op de dag zelf.', type: 'telefoon', required: true },
]

const SECTION_TYPES: SectionType[] = ['aantal', 'keuze', 'vast']
const FIELD_TYPES: FieldType[] = ['text', 'textarea', 'keuze', 'telefoon']

function move<T>(list: T[], index: number, delta: number): T[] {
  const target = index + delta
  if (target < 0 || target >= list.length) return list
  const next = [...list]
  ;[next[index], next[target]] = [next[target], next[index]]
  return next
}

export default function FormBuilder({ initialForm, event, registrationCount, siteUrl, onDirtyChange, onDeleted }: Props) {
  const router = useRouter()
  const [saved, setSaved] = useState(initialForm)
  const [form, setForm] = useState(initialForm)
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState<ToastState | null>(null)
  const [preview, setPreview] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const dirty = useMemo(() => JSON.stringify(form) !== JSON.stringify(saved), [form, saved])
  const problems = useMemo(() => formProblems(form), [form])
  const priced = formHasPrices(form)
  const publicUrl = `${siteUrl}/evenementen/${form.slug}`
  useEffect(() => { onDirtyChange(dirty) }, [dirty, onDirtyChange])

  function set<K extends keyof EventForm>(key: K, value: EventForm[K]) {
    setForm(f => ({ ...f, [key]: value }))
  }

  /* ── Rubrieken en artikelen ──────────────────────────────────────── */
  function setSection(index: number, patch: Partial<EventFormSection>) {
    setForm(f => ({ ...f, sections: f.sections.map((s, i) => (i === index ? { ...s, ...patch } : s)) }))
  }
  function addSection() {
    setForm(f => ({
      ...f,
      sections: [...f.sections, { id: newId('sec'), title: '', description: '', type: 'aantal', required: false, items: [{ id: newId('art'), name: '', description: '', price: 0, jetons: 0 }] }],
    }))
  }
  function setItem(si: number, ii: number, patch: Partial<EventFormItem>) {
    setForm(f => ({
      ...f,
      sections: f.sections.map((s, i) => (i === si ? { ...s, items: s.items.map((it, j) => (j === ii ? { ...it, ...patch } : it)) } : s)),
    }))
  }
  function addItem(si: number) {
    setSection(si, { items: [...form.sections[si].items, { id: newId('art'), name: '', description: '', price: 0, jetons: 0 }] })
  }

  /* ── Extra vragen ────────────────────────────────────────────────── */
  function setField(index: number, patch: Partial<EventFormField>) {
    setForm(f => ({ ...f, fields: f.fields.map((fl, i) => (i === index ? { ...fl, ...patch } : fl)) }))
  }
  function addField(preset?: QuickField) {
    const field: EventFormField = { id: newId('vr'), label: preset?.label ?? '', help: preset?.help ?? '', type: preset?.type ?? 'text', required: preset?.required ?? false }
    if (preset?.options) field.options = [...preset.options]
    setForm(f => ({ ...f, fields: [...f.fields, field] }))
  }
  function setFieldType(index: number, type: FieldType) {
    const current = form.fields[index]
    setField(index, { type, options: type === 'keuze' ? (current.options?.length ? current.options : ['', '']) : undefined })
  }
  function setOption(fi: number, oi: number, value: string) {
    const opts = [...(form.fields[fi].options ?? [])]
    opts[oi] = value
    setField(fi, { options: opts })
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
          allow_pay_on_site: payload.allow_pay_on_site, sections: payload.sections, fields: payload.fields,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setToast({ type: 'error', text: data.error || 'Opslaan mislukt.' })
        return false
      }
      setSaved(data as EventForm)
      setForm(data as EventForm)
      setToast({ type: 'success', text: 'Formulier opgeslagen.' })
      router.refresh()
      return true
    } catch {
      setToast({ type: 'error', text: 'Netwerkfout bij het opslaan.' })
      return false
    } finally {
      setSaving(false)
    }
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

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(publicUrl)
      setToast({ type: 'success', text: 'Link gekopieerd.' })
    } catch {
      setToast({ type: 'error', text: 'Kopiëren lukte niet.' })
    }
  }

  /* ── Weergave ────────────────────────────────────────────────────── */
  /** Smalle balk bovenaan: status, deadline, link en voorbeeld. */
  function renderStatusBar() {
    const options: { id: FormStatus; hint: string }[] = [
      { id: 'concept', hint: 'Enkel zichtbaar in het portaal' },
      { id: 'open', hint: 'Iedereen met de link kan inschrijven' },
      { id: 'gesloten', hint: 'Pagina blijft, inschrijven kan niet meer' },
    ]
    return (
      <section className="p-card p-evf-bar">
        <div className="p-evf-bar-item">
          <span className="p-field-label">Status</span>
          <div className="p-seg" role="radiogroup" aria-label="Status">
            {options.map(o => (
              <button
                key={o.id}
                type="button"
                role="radio"
                aria-checked={form.status === o.id}
                aria-label={`${STATUS_LABEL[o.id]}: ${o.hint.toLowerCase()}`}
                title={o.hint}
                className={`p-seg-btn${form.status === o.id ? ' is-active' : ''}`}
                onClick={() => set('status', o.id)}
              >
                {STATUS_LABEL[o.id]}
              </button>
            ))}
          </div>
        </div>
        <label className="p-evf-bar-item">
          <span className="p-field-label">Inschrijven tot en met</span>
          <input type="date" className="p-input p-input--sm" value={form.closes_on ?? ''} onChange={e => set('closes_on', e.target.value || null)} title="Leeg = geen deadline" />
        </label>
        <div className="p-evf-bar-item p-evf-bar-link">
          <span className="p-field-label">Link</span>
          <div className="p-input-group">
            <input className="p-input p-input--sm" value={publicUrl} readOnly onFocus={e => e.target.select()} aria-label="Publieke link" />
            <button type="button" className="p-btn p-btn--ghost p-btn--icon p-btn--sm" onClick={copyLink} title="Kopiëren" aria-label="Link kopiëren">
              <i className="fa-regular fa-copy" />
            </button>
          </div>
        </div>
        <div className="p-evf-bar-end">
          {saved.status === 'open' && <FormStatusBadge form={saved} />}
          <button type="button" className="p-btn p-btn--secondary" onClick={() => setPreview(true)}>
            <i className="fa-solid fa-eye" /> Voorbeeld
          </button>
        </div>
        {form.status === 'open' && problems.length > 0 && (
          <div className="p-alert p-alert--warning p-evf-bar-alert" role="alert">
            <i className="fa-solid fa-triangle-exclamation" />
            <span>Nog niet klaar om te openen: {problems.join(' ')}</span>
          </div>
        )}
        {saved.status === 'concept' && form.status === 'concept' && (
          <p className="p-field-hint p-evf-bar-alert">Concept: de link werkt pas als het formulier open staat. Zet het open hier of in het Overzicht.</p>
        )}
      </section>
    )
  }

  function renderIntro() {
    return (
      <section className="p-card p-section">
        <div>
          <h2 className="p-section-title"><i className="fa-solid fa-align-left" /> Uitleg op de inschrijfpagina</h2>
          <p className="p-section-sub">
            De lange tekst bovenaan het formulier: het menu, de planning van de avond, het thema, de prijzen van de pakketten …
            Het korte stukje voor de kalender staat bij <strong>Info</strong>.
          </p>
        </div>
        <textarea
          className="p-input"
          rows={8}
          maxLength={4000}
          value={form.intro}
          onChange={e => set('intro', e.target.value)}
          placeholder={event?.description ? `Leeg = de korte tekst van de kalender:\n${event.description}` : 'bv.\n17u: Kubb-toernooi\n18u – 20u: BBQ\n22u30 – 3u: DJ\'s'}
        />
      </section>
    )
  }

  function renderAfter() {
    return (
      <section className="p-card p-section">
        <div>
          <h2 className="p-section-title"><i className="fa-solid fa-envelope-circle-check" /> Na het inschrijven</h2>
          <p className="p-section-sub">
            Extra tekst op de bevestigingspagina en in de bevestigingsmail. Andere open formulieren van dit evenement
            (bv. het Kubb-toernooi) krijgen daar vanzelf een knop: daar hoef je hier geen link voor te zetten.
          </p>
        </div>
        <textarea className="p-input" rows={3} maxLength={2000} value={form.confirmation_text} onChange={e => set('confirmation_text', e.target.value)} placeholder="bv. Je bonnetjes liggen klaar aan de kassa op je naam. Tot dan!" />
      </section>
    )
  }

  function renderSettings() {
    return (
      <details className="p-details p-card">
        <summary>Instellingen <span className="p-muted">titel, link, rekeningnummer, mededeling, kassa</span></summary>
        <div className="p-form">
          <div className="p-form-row">
            <label className="p-field">
              <span className="p-field-label">Titel van het formulier</span>
              <input className="p-input" value={form.title} maxLength={120} onChange={e => set('title', e.target.value)} placeholder="bv. Inschrijving BBQ 2027" />
              <span className="p-field-hint">In de bevestigingsmail en het portaal. Op de pagina zelf staat de naam van het evenement.</span>
            </label>
            <label className="p-field">
              <span className="p-field-label">Link (URL)</span>
              <div className="p-ev-slug">
                <span className="p-muted">kriko-m.be/evenementen/</span>
                <input className="p-input" value={form.slug} maxLength={60} onChange={e => set('slug', e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))} onBlur={() => set('slug', slugify(form.slug))} />
              </div>
              {saved.status !== 'concept' && <span className="p-field-hint">Let op: wie de oude link al kreeg, komt dan op een foutpagina.</span>}
            </label>
          </div>

          {priced ? (
            <>
              <div className="p-form-row">
                <label className="p-field">
                  <span className="p-field-label">Rekeningnummer (IBAN)</span>
                  <input className="p-input" value={form.bank_iban} maxLength={40} onChange={e => set('bank_iban', e.target.value.toUpperCase())} placeholder="BE.. .... .... ...." />
                </label>
                <label className="p-field">
                  <span className="p-field-label">Begin van de mededeling</span>
                  <input
                    className="p-input"
                    value={form.ref_prefix}
                    maxLength={10}
                    disabled={registrationCount > 0}
                    onChange={e => set('ref_prefix', e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                  />
                  <span className="p-field-hint">
                    Elke inschrijving krijgt een eigen mededeling, bv. <strong>{formatReference(form.ref_prefix || 'BBQ27', 1)}</strong>.
                    {registrationCount > 0 && ' Ligt vast zodra er inschrijvingen zijn.'}
                  </span>
                </label>
              </div>
              <label className="p-check">
                <input type="checkbox" checked={form.allow_pay_on_site} onChange={e => set('allow_pay_on_site', e.target.checked)} />
                Mensen mogen ook kiezen om aan de kassa te betalen (cash of Payconiq)
              </label>
            </>
          ) : (
            <p className="p-field-hint">Dit formulier heeft geen prijzen: er wordt niets over betalen gevraagd of gemaild. Het inschrijvingsnummer begint met <strong>{form.ref_prefix}</strong>.</p>
          )}

          <div className="p-evf-danger">
            <div>
              <strong>Formulier verwijderen</strong>
              <span className="p-muted">{registrationCount > 0 ? 'Kan niet: er zijn al inschrijvingen. Zet het formulier op Gesloten.' : 'Het formulier en zijn link verdwijnen.'}</span>
            </div>
            <button type="button" className="p-btn p-btn--danger-ghost p-btn--sm" disabled={registrationCount > 0} onClick={() => setConfirmDelete(true)}>
              <i className="fa-solid fa-trash-can" /> Verwijderen
            </button>
          </div>
        </div>
      </details>
    )
  }

  function renderItemRow(section: EventFormSection, si: number, item: EventFormItem, ii: number) {
    return (
      <div key={item.id} className="p-ev-item-row">
        <input className="p-input" value={item.name} maxLength={80} placeholder="Naam, bv. Stoofvlees" aria-label="Naam van het artikel" onChange={e => setItem(si, ii, { name: e.target.value })} />
        <input className="p-input" value={item.description} maxLength={200} placeholder="Uitleg (optioneel)" aria-label="Uitleg bij het artikel" onChange={e => setItem(si, ii, { description: e.target.value })} />
        <label className="p-ev-num">
          <span>€</span>
          <input className="p-input" type="number" min={0} step={0.5} value={item.price} aria-label="Prijs" onChange={e => setItem(si, ii, { price: Math.max(0, Number(e.target.value) || 0) })} />
        </label>
        <label className="p-ev-num" title="Jetons die dit artikel meegeeft (bv. 10 bij een pakket van 10 jetons)">
          <i className="fa-solid fa-coins" aria-hidden="true" />
          <input className="p-input" type="number" min={0} step={1} value={item.jetons} aria-label="Jetons" onChange={e => setItem(si, ii, { jetons: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} />
        </label>
        <div className="p-ev-row-actions">
          <button type="button" className="p-btn p-btn--ghost p-btn--icon p-btn--sm" onClick={() => setSection(si, { items: move(section.items, ii, -1) })} disabled={ii === 0} aria-label="Hoger"><i className="fa-solid fa-arrow-up" /></button>
          <button type="button" className="p-btn p-btn--ghost p-btn--icon p-btn--sm" onClick={() => setSection(si, { items: move(section.items, ii, 1) })} disabled={ii === section.items.length - 1} aria-label="Lager"><i className="fa-solid fa-arrow-down" /></button>
          <button type="button" className="p-btn p-btn--danger-ghost p-btn--icon p-btn--sm" onClick={() => setSection(si, { items: section.items.filter((_, j) => j !== ii) })} aria-label="Artikel weghalen"><i className="fa-solid fa-trash-can" /></button>
        </div>
      </div>
    )
  }

  function renderSection(section: EventFormSection, si: number) {
    return (
      <div key={section.id} className="p-ev-sec">
        <div className="p-ev-sec-head">
          <input className="p-input p-ev-sec-title" value={section.title} maxLength={80} placeholder="Titel van de rubriek, bv. Volwassen menu (€21)" aria-label="Titel van de rubriek" onChange={e => setSection(si, { title: e.target.value })} />
          <div className="p-ev-row-actions">
            <button type="button" className="p-btn p-btn--ghost p-btn--icon p-btn--sm" onClick={() => set('sections', move(form.sections, si, -1))} disabled={si === 0} aria-label="Rubriek hoger"><i className="fa-solid fa-arrow-up" /></button>
            <button type="button" className="p-btn p-btn--ghost p-btn--icon p-btn--sm" onClick={() => set('sections', move(form.sections, si, 1))} disabled={si === form.sections.length - 1} aria-label="Rubriek lager"><i className="fa-solid fa-arrow-down" /></button>
            <button type="button" className="p-btn p-btn--danger-ghost p-btn--icon p-btn--sm" onClick={() => set('sections', form.sections.filter((_, i) => i !== si))} aria-label="Rubriek weghalen"><i className="fa-solid fa-trash-can" /></button>
          </div>
        </div>
        <input className="p-input" value={section.description} maxLength={300} placeholder="Korte uitleg (optioneel), bv. Inbegrepen: groenten, salades, sauzen en brood" aria-label="Uitleg bij de rubriek" onChange={e => setSection(si, { description: e.target.value })} />
        <div className="p-row p-ev-sec-opts">
          <select className="p-input" value={section.type} onChange={e => setSection(si, { type: e.target.value as SectionType, required: e.target.value === 'vast' ? false : section.required })} aria-label="Soort rubriek">
            {SECTION_TYPES.map(t => <option key={t} value={t}>{SECTION_TYPE_LABEL[t]}</option>)}
          </select>
          {section.type === 'vast' ? (
            <span className="p-field-hint">Elk artikel zit altijd 1× in de inschrijving; mensen kiezen hier niets.</span>
          ) : (
            <label className="p-check">
              <input type="checkbox" checked={section.required} onChange={e => setSection(si, { required: e.target.checked })} />
              Verplicht iets kiezen
            </label>
          )}
        </div>

        <div className="p-ev-items">
          <div className="p-ev-item-row p-ev-item-head" aria-hidden="true">
            <span>Artikel</span><span>Uitleg</span><span>Prijs</span><span>Jetons</span><span />
          </div>
          {section.items.map((item, ii) => renderItemRow(section, si, item, ii))}
        </div>
        <button type="button" className="p-btn p-btn--ghost p-btn--sm p-ev-add" onClick={() => addItem(si)}>
          <i className="fa-solid fa-plus" /> Artikel
        </button>
      </div>
    )
  }

  function renderSections() {
    return (
      <section className="p-card p-section">
        <div className="p-section-head">
          <div>
            <h2 className="p-section-title"><i className="fa-solid fa-utensils" /> Rubrieken en artikelen</h2>
            <p className="p-section-sub">Bv. &quot;Basispakket&quot;, &quot;Vlees&quot;, &quot;Veggie &amp; vegan&quot;, &quot;Jetons&quot;, &quot;Sponsorpakket&quot;, of bij een toernooi een vast &quot;Inschrijfgeld per team&quot;. Jetons tel je mee via de kolom jetons (bv. 10 bij &quot;10 jetons&quot;).</p>
          </div>
        </div>
        {form.sections.length === 0 ? (
          <EmptyState icon="fa-solid fa-list" title="Nog geen rubrieken" text="Voeg een rubriek toe met de artikelen die mensen kunnen kiezen." />
        ) : (
          <div className="p-ev-secs">{form.sections.map(renderSection)}</div>
        )}
        <div>
          <button type="button" className="p-btn p-btn--secondary" onClick={addSection}><i className="fa-solid fa-plus" /> Rubriek</button>
        </div>
      </section>
    )
  }

  function renderFields() {
    const unused = QUICK_FIELDS.filter(q => !form.fields.some(f => f.label === q.label))
    return (
      <section className="p-card p-section">
        <div>
          <h2 className="p-section-title"><i className="fa-solid fa-circle-question" /> Vragen</h2>
          <p className="p-section-sub">Voornaam, naam en e-mailadres worden altijd gevraagd (bij een toernooi: van de contactpersoon).</p>
        </div>
        {form.fields.map((field, i) => (
          <div key={field.id} className="p-ev-field">
          <div className="p-ev-field-row">
            <input className="p-input" value={field.label} maxLength={160} placeholder="Vraag" aria-label="Vraag" onChange={e => setField(i, { label: e.target.value })} />
            <input className="p-input" value={field.help} maxLength={200} placeholder="Uitleg (optioneel)" aria-label="Uitleg bij de vraag" onChange={e => setField(i, { help: e.target.value })} />
            <select className="p-input" value={field.type} onChange={e => setFieldType(i, e.target.value as FieldType)} aria-label="Soort antwoord">
              {FIELD_TYPES.map(t => <option key={t} value={t}>{FIELD_TYPE_LABEL[t]}</option>)}
            </select>
            <label className="p-check">
              <input type="checkbox" checked={field.required} onChange={e => setField(i, { required: e.target.checked })} />
              Verplicht
            </label>
            <div className="p-ev-row-actions">
              <button type="button" className="p-btn p-btn--ghost p-btn--icon p-btn--sm" onClick={() => set('fields', move(form.fields, i, -1))} disabled={i === 0} aria-label="Hoger"><i className="fa-solid fa-arrow-up" /></button>
              <button type="button" className="p-btn p-btn--ghost p-btn--icon p-btn--sm" onClick={() => set('fields', move(form.fields, i, 1))} disabled={i === form.fields.length - 1} aria-label="Lager"><i className="fa-solid fa-arrow-down" /></button>
              <button type="button" className="p-btn p-btn--danger-ghost p-btn--icon p-btn--sm" onClick={() => set('fields', form.fields.filter((_, j) => j !== i))} aria-label="Vraag weghalen"><i className="fa-solid fa-trash-can" /></button>
            </div>
          </div>
          {field.type === 'keuze' && (
            <div className="p-ev-options">
              <span className="p-field-label">Opties</span>
              {(field.options ?? []).map((opt, oi) => (
                <span key={oi} className="p-ev-option">
                  <input className="p-input p-input--sm" value={opt} maxLength={60} placeholder={`Optie ${oi + 1}`} aria-label={`Optie ${oi + 1}`} onChange={e => setOption(i, oi, e.target.value)} />
                  <button type="button" className="p-btn p-btn--ghost p-btn--icon p-btn--sm" onClick={() => setField(i, { options: (field.options ?? []).filter((_, k) => k !== oi) })} aria-label="Optie weghalen"><i className="fa-solid fa-xmark" /></button>
                </span>
              ))}
              <button type="button" className="p-btn p-btn--ghost p-btn--sm" onClick={() => setField(i, { options: [...(field.options ?? []), ''] })} disabled={(field.options ?? []).length >= 20}>
                <i className="fa-solid fa-plus" /> Optie
              </button>
            </div>
          )}
          </div>
        ))}
        <div className="p-row" style={{ flexWrap: 'wrap' }}>
          <button type="button" className="p-btn p-btn--secondary p-btn--sm" onClick={() => addField()}><i className="fa-solid fa-plus" /> Vraag</button>
          {unused.map(q => (
            <button key={q.label} type="button" className="p-btn p-btn--ghost p-btn--sm" onClick={() => addField(q)}>
              <i className="fa-solid fa-plus" /> {q.label}
            </button>
          ))}
        </div>
      </section>
    )
  }

  return (
    <>
      {renderStatusBar()}
      {renderIntro()}
      {renderSections()}
      {renderFields()}
      {renderAfter()}
      {renderSettings()}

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
    </>
  )
}
