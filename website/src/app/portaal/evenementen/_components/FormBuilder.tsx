'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import ConfirmDialog from '../../../_components/ConfirmDialog'
import PortaalToast, { type ToastState } from '../../../_components/PortaalToast'
import { EmptyState, IconLabel, PopoverMenu, PortaalModal, SaveBar, TopbarActions } from '../../../_components/ui'
import EventRegistrationForm from '@/components/evenementen/EventRegistrationForm'
import { FormStatusBadge } from '../../EvenementenClient'
import type { CalendarEvent } from '@/lib/types'
import {
  STATUS_LABEL,
  formProblems,
  formatDayLong,
  formatReference,
  newId,
  slugify,
  type EventForm,
  type EventFormField,
  type EventFormItem,
  type EventFormSection,
  type FormStatus,
} from '@/lib/evenementen'

interface Props {
  initialForm: EventForm
  event: CalendarEvent | null
  registrationCount: number
  siteUrl: string
}

const QUICK_FIELDS: { label: string; help: string; type: EventFormField['type'] }[] = [
  { label: 'Opmerkingen (allergieën, halal, vegan, …)', help: '', type: 'textarea' },
  { label: 'Bij welke familie wil je graag aan tafel?', help: 'We houden er bij de tafelschikking zoveel mogelijk rekening mee.', type: 'text' },
]

function move<T>(list: T[], index: number, delta: number): T[] {
  const target = index + delta
  if (target < 0 || target >= list.length) return list
  const next = [...list]
  ;[next[index], next[target]] = [next[target], next[index]]
  return next
}

export default function FormulierClient({ initialForm, event, registrationCount, siteUrl }: Props) {
  const router = useRouter()
  const [saved, setSaved] = useState(initialForm)
  const [form, setForm] = useState(initialForm)
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState<ToastState | null>(null)
  const [preview, setPreview] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const dirty = useMemo(() => JSON.stringify(form) !== JSON.stringify(saved), [form, saved])
  const problems = useMemo(() => formProblems(form), [form])
  const publicUrl = `${siteUrl}/evenementen/${form.slug}`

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
  function addField(preset?: (typeof QUICK_FIELDS)[number]) {
    setForm(f => ({
      ...f,
      fields: [...f.fields, { id: newId('vr'), label: preset?.label ?? '', help: preset?.help ?? '', type: preset?.type ?? 'text', required: false }],
    }))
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
    router.push('/portaal/evenementen')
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
  function renderStatus() {
    const options: { id: FormStatus; label: string; hint: string }[] = [
      { id: 'concept', label: STATUS_LABEL.concept, hint: 'Enkel zichtbaar in het portaal.' },
      { id: 'open', label: STATUS_LABEL.open, hint: 'Iedereen met de link kan inschrijven; knop bij het evenement op de kalender.' },
      { id: 'gesloten', label: STATUS_LABEL.gesloten, hint: 'De pagina blijft bestaan, maar inschrijven kan niet meer.' },
    ]
    return (
      <section className="p-card p-section">
        <div className="p-section-head">
          <h2 className="p-section-title"><i className="fa-solid fa-globe" /> Publicatie</h2>
          <FormStatusBadge form={saved} />
        </div>
        <div className="p-ev-status" role="radiogroup" aria-label="Status">
          {options.map(o => (
            <label key={o.id} className={`p-ev-status-opt${form.status === o.id ? ' is-active' : ''}`}>
              <input type="radio" name="status" checked={form.status === o.id} onChange={() => set('status', o.id)} />
              <strong>{o.label}</strong>
              <span>{o.hint}</span>
            </label>
          ))}
        </div>
        {form.status === 'open' && problems.length > 0 && (
          <div className="p-alert p-alert--warning" role="alert">
            <i className="fa-solid fa-triangle-exclamation" />
            <span>Nog niet klaar om te openen: {problems.join(' ')}</span>
          </div>
        )}
        <div className="p-form-row">
          <label className="p-field">
            <span className="p-field-label">Inschrijven kan tot en met</span>
            <input type="date" className="p-input" value={form.closes_on ?? ''} onChange={e => set('closes_on', e.target.value || null)} />
            <span className="p-field-hint">Leeg = geen deadline. Daarna kan je nog manueel inschrijvingen toevoegen.</span>
          </label>
          <div className="p-field">
            <span className="p-field-label">Link om door te sturen</span>
            <div className="p-input-group">
              <input className="p-input" value={publicUrl} readOnly onFocus={e => e.target.select()} aria-label="Publieke link" />
              <button type="button" className="p-btn p-btn--ghost p-btn--icon p-btn--sm" onClick={copyLink} title="Kopiëren" aria-label="Link kopiëren">
                <i className="fa-regular fa-copy" />
              </button>
            </div>
            <span className="p-field-hint">{saved.status === 'concept' ? 'Werkt pas als het formulier open of gesloten staat.' : 'Ook te vinden via de knop bij het evenement op de kalender.'}</span>
          </div>
        </div>
      </section>
    )
  }

  function renderGeneral() {
    return (
      <section className="p-card p-section">
        <h2 className="p-section-title"><i className="fa-solid fa-file-pen" /> Algemeen</h2>
        <div className="p-form">
          <label className="p-field">
            <span className="p-field-label">Titel van het formulier</span>
            <input className="p-input" value={form.title} maxLength={120} onChange={e => set('title', e.target.value)} placeholder="bv. Inschrijving BBQ 2027" />
            <span className="p-field-hint">Staat in de bevestigingsmail. Op de pagina zelf staat de naam van het evenement.</span>
          </label>
          <label className="p-field">
            <span className="p-field-label">Link (URL)</span>
            <div className="p-ev-slug">
              <span className="p-muted">kriko-m.be/evenementen/</span>
              <input className="p-input" value={form.slug} maxLength={60} onChange={e => set('slug', e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))} onBlur={() => set('slug', slugify(form.slug))} />
            </div>
          </label>
          <label className="p-field">
            <span className="p-field-label">Uitleg boven het formulier</span>
            <textarea className="p-input" rows={6} maxLength={4000} value={form.intro} onChange={e => set('intro', e.target.value)} placeholder="bv. het menu, de planning van de avond, het thema … Leeg = de omschrijving van het evenement." />
          </label>
          <label className="p-field">
            <span className="p-field-label">Extra tekst na het inschrijven</span>
            <textarea className="p-input" rows={3} maxLength={2000} value={form.confirmation_text} onChange={e => set('confirmation_text', e.target.value)} placeholder="bv. Speel je mee in het Kubb-toernooi? Schrijf je in via kriko-m.be/evenementen/kubb-2027" />
            <span className="p-field-hint">Op de bevestigingspagina en in de bevestigingsmail.</span>
          </label>
        </div>
      </section>
    )
  }

  function renderPayment() {
    return (
      <section className="p-card p-section">
        <h2 className="p-section-title"><i className="fa-solid fa-building-columns" /> Betaling</h2>
        <div className="p-form">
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
        </div>
      </section>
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
          <select className="p-input" value={section.type} onChange={e => setSection(si, { type: e.target.value === 'keuze' ? 'keuze' : 'aantal' })} aria-label="Soort rubriek">
            <option value="aantal">Per artikel een aantal kiezen</option>
            <option value="keuze">Eén optie kiezen (bv. sponsorpakket)</option>
          </select>
          <label className="p-check">
            <input type="checkbox" checked={section.required} onChange={e => setSection(si, { required: e.target.checked })} />
            Verplicht iets kiezen
          </label>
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
            <p className="p-section-sub">Bv. &quot;Basispakket&quot;, &quot;Vlees&quot;, &quot;Veggie &amp; vegan&quot;, &quot;Jetons&quot;, &quot;Sponsorpakket&quot;. Jetons tel je mee via de kolom jetons (bv. 10 bij &quot;10 jetons&quot;).</p>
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
          <h2 className="p-section-title"><i className="fa-solid fa-circle-question" /> Extra vragen</h2>
          <p className="p-section-sub">Voornaam, naam en e-mailadres worden altijd gevraagd.</p>
        </div>
        {form.fields.map((field, i) => (
          <div key={field.id} className="p-ev-field-row">
            <input className="p-input" value={field.label} maxLength={160} placeholder="Vraag" aria-label="Vraag" onChange={e => setField(i, { label: e.target.value })} />
            <input className="p-input" value={field.help} maxLength={200} placeholder="Uitleg (optioneel)" aria-label="Uitleg bij de vraag" onChange={e => setField(i, { help: e.target.value })} />
            <select className="p-input" value={field.type} onChange={e => setField(i, { type: e.target.value === 'textarea' ? 'textarea' : 'text' })} aria-label="Soort antwoord">
              <option value="text">Kort antwoord</option>
              <option value="textarea">Lang antwoord</option>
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
    <div className="p-page">
      <TopbarActions>
        <button type="button" className="p-btn p-btn--ghost" onClick={() => setPreview(true)}>
          <IconLabel icon="fa-solid fa-eye" label="Voorbeeld" />
        </button>
        <Link href={`/portaal/evenementen/inschrijvingen/${form.id}`} className="p-btn p-btn--secondary">
          <IconLabel icon="fa-solid fa-list-check" label={`Inschrijvingen (${registrationCount})`} />
        </Link>
        <PopoverMenu>
          {close => (
            <button
              type="button"
              role="menuitem"
              className="p-menu-item p-menu-item--danger"
              disabled={registrationCount > 0}
              title={registrationCount > 0 ? 'Er zijn al inschrijvingen: zet het formulier op Gesloten.' : undefined}
              onClick={() => { close(); setConfirmDelete(true) }}
            >
              <i className="fa-solid fa-trash-can" /> Formulier verwijderen
            </button>
          )}
        </PopoverMenu>
      </TopbarActions>

      <div className="p-toolbar">
        <Link href="/portaal/evenementen" className="p-btn p-btn--ghost p-btn--sm"><i className="fa-solid fa-arrow-left" /> Evenementen</Link>
        {event && <span className="p-muted">{event.title} &middot; {formatDayLong(event.date)}</span>}
      </div>

      {renderStatus()}
      {renderSections()}
      {renderFields()}
      {renderGeneral()}
      {renderPayment()}

      <SaveBar visible={dirty} saving={saving} onSave={() => save()} onCancel={() => setForm(saved)} />

      {preview && (
        <PortaalModal title="Voorbeeld van het formulier" size="lg" onClose={() => setPreview(false)}>
          <div className="p-ev-preview">
            {(form.intro.trim() === '' && event?.description) && <div className="ev-form"><div className="ev-card ev-intro">{event.description}</div></div>}
            <EventRegistrationForm form={form} isOpen preview />
          </div>
        </PortaalModal>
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
