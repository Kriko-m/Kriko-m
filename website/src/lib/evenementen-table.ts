// Kolommen van het inschrijvingenoverzicht. Eén bron voor de tabel in het
// portaal, de Excel-export en de live CSV voor Google Sheets.

import {
  PAID_VIA_LABEL,
  PAYMENT_CHOICE_LABEL,
  REGISTRATION_STATUS_LABEL,
  isChoice,
  type EventForm,
  type EventRegistration,
} from './evenementen'

/**
 * Een kolom met antwoorden. 'qty': aantal van één optie (selectievakjes),
 * 'choice': de gekozen optie(s) van een blok (meerkeuze, keuzelijst), 'answer': een antwoord.
 */
export interface AnswerColumn {
  key: string
  label: string
  kind: 'qty' | 'choice' | 'answer'
  /** Optie-id (qty), blok-id (choice en answer). */
  id: string
  /** Getallen (aantallen) staan rechts uitgelijnd en blijven getallen in Excel. */
  numeric: boolean
  /** Blok waartoe een aantalkolom hoort: de tabel toont het als kopregel boven de opties. */
  group: { id: string; title: string } | null
  /** Korte kop onder de kopregel van het blok (enkel de naam van de optie). */
  short: string
}

/**
 * Antwoordkolommen in de volgorde van het formulier: per selectievakje-optie het aantal,
 * per meerkeuze of keuzelijst de gekozen optie, per vraag het antwoord. Daarna opties
 * die enkel nog in oude inschrijvingen voorkomen (uit het formulier gehaald).
 */
export function answerColumns(form: Pick<EventForm, 'blocks'>, regs: EventRegistration[]): AnswerColumn[] {
  const cols: AnswerColumn[] = []
  const seenLines = new Set<string>()
  const seenAnswers = new Set<string>()
  const optionLabels = form.blocks.flatMap(b => (b.type === 'selectie' ? b.options.map(o => o.label.trim().toLowerCase()) : []))
  const duplicate = (label: string) => optionLabels.filter(l => l === label.trim().toLowerCase()).length > 1

  for (const b of form.blocks) {
    if (b.type === 'tekst' || b.type === 'gegevens' || b.after) continue
    if (b.type === 'selectie') {
      for (const o of b.options) {
        seenLines.add(o.id)
        cols.push({
          key: `q:${o.id}`, label: duplicate(o.label) && b.title ? `${b.title}: ${o.label}` : o.label, kind: 'qty', id: o.id, numeric: true,
          group: { id: b.id, title: b.title }, short: o.label,
        })
      }
    } else if (isChoice(b.type)) {
      for (const o of b.options) seenLines.add(o.id)
      cols.push({ key: `c:${b.id}`, label: b.title, kind: 'choice', id: b.id, numeric: false, group: null, short: b.title })
    } else {
      seenAnswers.add(b.id)
      if (b.type === 'getal' && b.price_mode === 'zelfde') seenLines.add(b.id)
      cols.push({ key: `a:${b.id}`, label: b.title, kind: 'answer', id: b.id, numeric: b.type === 'getal', group: null, short: b.title })
    }
  }
  for (const r of regs) {
    for (const l of r.lines) {
      if (seenLines.has(l.item_id) || form.blocks.some(b => b.id === l.item_id && b.type === 'tekst')) continue
      seenLines.add(l.item_id)
      cols.push({ key: `q:${l.item_id}`, label: l.name, kind: 'qty', id: l.item_id, numeric: true, group: null, short: l.name })
    }
    for (const a of r.answers) {
      if (seenAnswers.has(a.id) || !a.value) continue
      seenAnswers.add(a.id)
      cols.push({ key: `a:${a.id}`, label: a.label, kind: 'answer', id: a.id, numeric: false, group: null, short: a.label })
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

/** De waarde van een antwoordkolom voor één inschrijving (aantallen als getal). */
export function cellOf(reg: EventRegistration, col: AnswerColumn): Cell {
  if (col.kind === 'qty') return qtyOf(reg, col.id)
  if (col.kind === 'choice') {
    return reg.lines
      .filter(l => l.section_id === col.id)
      .map(l => (l.quantity > 1 ? `${l.quantity}x ${l.name}` : l.name))
      .join(', ')
  }
  const value = answerOf(reg, col.id)
  return col.numeric && value ? Number(value) || 0 : value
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
export function registrationSheet(form: Pick<EventForm, 'blocks'>, regs: EventRegistration[]): { headers: string[]; rows: Cell[][] } {
  const cols = answerColumns(form, regs)
  const withPeople = form.blocks.some(b => b.counts_people) || regs.some(r => r.people > 0)
  const headers = [
    'Mededeling', 'Naam', 'Voornaam', 'E-mail',
    ...(withPeople ? ['Personen'] : []),
    ...cols.map(c => c.label),
    'Totaal (EUR)', 'Betaalkeuze', 'Status', 'Betaald via',
    'Notitie', 'Ingeschreven op', 'Bron',
  ]
  const rows = regs.map((r): Cell[] => [
    r.reference, r.naam, r.voornaam, r.email,
    ...(withPeople ? [r.people] : []),
    ...cols.map(c => cellOf(r, c)),
    r.total,
    PAYMENT_CHOICE_LABEL[r.payment_choice] ?? r.payment_choice,
    REGISTRATION_STATUS_LABEL[r.status] ?? r.status,
    r.paid_via ? (PAID_VIA_LABEL[r.paid_via] ?? r.paid_via) : '',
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
