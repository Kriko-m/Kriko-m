// Kolommen van het inschrijvingenoverzicht. Eén bron voor de tabel in het
// portaal, de Excel-export en de live CSV voor Google Sheets.

import {
  PAID_VIA_LABEL,
  PAYMENT_CHOICE_LABEL,
  REGISTRATION_STATUS_LABEL,
  type EventForm,
  type EventRegistration,
} from './evenementen'

export interface ItemColumn {
  id: string
  name: string
  section: string
}

/**
 * Artikelen als kolommen: eerst in de volgorde van het formulier, daarna artikelen
 * die enkel nog in oude inschrijvingen voorkomen (verwijderd uit het formulier).
 */
export function itemColumns(form: Pick<EventForm, 'sections'>, regs: EventRegistration[]): ItemColumn[] {
  const cols: ItemColumn[] = []
  const seen = new Set<string>()
  for (const s of form.sections) {
    for (const it of s.items) {
      if (seen.has(it.id)) continue
      seen.add(it.id)
      cols.push({ id: it.id, name: it.name, section: s.title })
    }
  }
  for (const r of regs) {
    for (const l of r.lines) {
      if (seen.has(l.item_id)) continue
      seen.add(l.item_id)
      cols.push({ id: l.item_id, name: l.name, section: l.section })
    }
  }
  return cols
}

export interface FieldColumn {
  id: string
  label: string
}

export function fieldColumns(form: Pick<EventForm, 'fields'>, regs: EventRegistration[]): FieldColumn[] {
  const cols: FieldColumn[] = []
  const seen = new Set<string>()
  for (const f of form.fields) {
    seen.add(f.id)
    cols.push({ id: f.id, label: f.label })
  }
  for (const r of regs) {
    for (const a of r.answers) {
      if (seen.has(a.id) || !a.value) continue
      seen.add(a.id)
      cols.push({ id: a.id, label: a.label })
    }
  }
  return cols
}

export function qtyOf(reg: EventRegistration, itemId: string): number {
  return reg.lines.reduce((sum, l) => (l.item_id === itemId ? sum + l.quantity : sum), 0)
}

export function answerOf(reg: EventRegistration, fieldId: string): string {
  return reg.answers.find(a => a.id === fieldId)?.value ?? ''
}

function dateTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleString('nl-BE', {
    timeZone: 'Europe/Brussels',
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  })
}

export type Cell = string | number

/** Kopregel + rijen (getallen blijven getallen, zodat Excel/Sheets ermee kan rekenen). */
export function registrationSheet(form: Pick<EventForm, 'sections' | 'fields'>, regs: EventRegistration[]): { headers: string[]; rows: Cell[][] } {
  const items = itemColumns(form, regs)
  const fields = fieldColumns(form, regs)
  const headers = [
    'Mededeling', 'Naam', 'Voornaam', 'E-mail',
    ...items.map(i => i.name),
    'Jetons', 'Totaal (EUR)', 'Betaalkeuze', 'Status', 'Betaald via',
    ...fields.map(f => f.label),
    'Notitie', 'Ingeschreven op', 'Bron',
  ]
  const rows = regs.map((r): Cell[] => [
    r.reference, r.naam, r.voornaam, r.email,
    ...items.map(i => qtyOf(r, i.id)),
    r.jetons, r.total,
    PAYMENT_CHOICE_LABEL[r.payment_choice] ?? r.payment_choice,
    REGISTRATION_STATUS_LABEL[r.status] ?? r.status,
    r.paid_via ? (PAID_VIA_LABEL[r.paid_via] ?? r.paid_via) : '',
    ...fields.map(f => answerOf(r, f.id)),
    r.note, dateTime(r.created_at), r.source === 'manueel' ? 'Manueel' : 'Online',
  ])
  return { headers, rows }
}

/** Sorteren op familienaam, dan voornaam (zoals de kassalijst). */
export function byName(a: EventRegistration, b: EventRegistration): number {
  return a.naam.localeCompare(b.naam, 'nl', { sensitivity: 'base' })
    || a.voornaam.localeCompare(b.voornaam, 'nl', { sensitivity: 'base' })
    || a.number - b.number
}
