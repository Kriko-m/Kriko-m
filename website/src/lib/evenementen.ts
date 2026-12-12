// Inschrijvingen voor groepsevenementen (BBQ, Bidongfeesten, Kubb-toernooi).
// Gedeeld door server (API) en client (formulierbouwer, publiek formulier):
// alleen types en pure functies, geen databasetoegang.
//
// Een formulier bestaat uit rubrieken met artikelen (prijs + eventueel jetons)
// en extra vragen. Het totaal en de geldigheid worden ALTIJD op de server
// opnieuw berekend uit het formulier in de database (zie buildRegistration).

export type FormStatus = 'concept' | 'open' | 'gesloten'
export type SectionType = 'aantal' | 'keuze' | 'vast'
export type FieldType = 'text' | 'textarea' | 'keuze' | 'telefoon'
export type PaymentChoice = 'overschrijving' | 'ter_plaatse'
export type RegistrationStatus = 'open' | 'betaald' | 'geannuleerd'
export type PaidVia = 'overschrijving' | 'cash' | 'payconiq'

export interface EventFormItem {
  id: string
  name: string
  description: string
  price: number
  /** Aantal jetons (drankbonnen) dat dit artikel meegeeft, bv. 10 of 20. */
  jetons: number
}

export interface EventFormSection {
  id: string
  title: string
  description: string
  /**
   * 'aantal': per artikel een aantal kiezen. 'keuze': hooguit één artikel (bv. sponsorpakket).
   * 'vast': elk artikel zit altijd 1× in de inschrijving (bv. inschrijfgeld per team).
   */
  type: SectionType
  /** Minstens één artikel uit deze rubriek is verplicht. */
  required: boolean
  items: EventFormItem[]
}

export interface EventFormField {
  id: string
  label: string
  help: string
  type: FieldType
  required: boolean
  /** Enkel voor type 'keuze': de opties (bv. 2, 3, 4). */
  options?: string[]
}

/** Een formulier zoals het publiek en in het portaal gebruikt wordt (zonder geheime velden). */
export interface EventForm {
  id: string
  calendar_id: string
  slug: string
  title: string
  intro: string
  confirmation_text: string
  status: FormStatus
  closes_on: string | null
  ref_prefix: string
  bank_iban: string
  allow_pay_on_site: boolean
  sections: EventFormSection[]
  fields: EventFormField[]
  created_at?: string
  updated_at?: string
}

export interface RegistrationLine {
  item_id: string
  section_id: string
  section: string
  name: string
  price: number
  quantity: number
  jetons: number
}

/** Cijfers van één formulier (zonder geannuleerde inschrijvingen). */
export interface FormStats {
  count: number
  total: number
  paid: number
  unpaid: number
  jetons: number
}

export interface RegistrationAnswer {
  id: string
  label: string
  value: string
}

export interface EventRegistration {
  id: string
  form_id: string
  number: number
  reference: string
  voornaam: string
  naam: string
  email: string
  lines: RegistrationLine[]
  answers: RegistrationAnswer[]
  total: number
  jetons: number
  payment_choice: PaymentChoice
  status: RegistrationStatus
  paid_via: PaidVia | null
  note: string
  source: 'online' | 'manueel'
  created_at: string
  updated_at: string
}

/** Kolommen die naar de client mogen (sheet_token en next_number niet). */
export const EVENT_FORM_PUBLIC_COLUMNS =
  'id, calendar_id, slug, title, intro, confirmation_text, status, closes_on, ref_prefix, bank_iban, allow_pay_on_site, sections, fields, created_at, updated_at'

export const MAX_QTY = 30
export const LIMITS = {
  title: 120,
  intro: 4000,
  confirmation: 2000,
  sectionTitle: 80,
  sectionDescription: 300,
  itemName: 80,
  itemDescription: 200,
  fieldLabel: 160,
  fieldHelp: 200,
  answer: 1000,
  name: 80,
  email: 160,
  note: 1000,
  sections: 20,
  itemsPerSection: 30,
  fields: 15,
  options: 20,
  option: 60,
  maxPrice: 10000,
  maxJetons: 1000,
} as const

export const STATUS_LABEL: Record<FormStatus, string> = {
  concept: 'Concept',
  open: 'Open',
  gesloten: 'Gesloten',
}

export const PAYMENT_CHOICE_LABEL: Record<PaymentChoice, string> = {
  overschrijving: 'Overschrijving',
  ter_plaatse: 'Aan de kassa',
}

export const REGISTRATION_STATUS_LABEL: Record<RegistrationStatus, string> = {
  open: 'Niet betaald',
  betaald: 'Betaald',
  geannuleerd: 'Geannuleerd',
}

export const SECTION_TYPE_LABEL: Record<SectionType, string> = {
  aantal: 'Per artikel een aantal kiezen',
  keuze: 'Eén optie kiezen (bv. sponsorpakket)',
  vast: 'Vast bedrag (altijd inbegrepen, bv. inschrijfgeld)',
}

export const FIELD_TYPE_LABEL: Record<FieldType, string> = {
  text: 'Kort antwoord',
  textarea: 'Lang antwoord',
  keuze: 'Keuze uit een lijst',
  telefoon: 'Telefoonnummer',
}

export const PAID_VIA_LABEL: Record<PaidVia, string> = {
  overschrijving: 'Overschrijving',
  cash: 'Cash',
  payconiq: 'Payconiq',
}

/* ─── Kleine hulpjes ─────────────────────────────────────────────────── */

/** Korte willekeurige id voor rubrieken, artikelen en vragen. */
export function newId(prefix: string): string {
  const rnd = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID().replace(/-/g, '').slice(0, 10)
    : Math.random().toString(36).slice(2, 12)
  return `${prefix}_${rnd}`
}

/** "BBQ 2027" → "bbq-2027" (enkel a-z, 0-9 en streepjes). */
export function slugify(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '')
}

export const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/
export const PREFIX_RE = /^[A-Z0-9]{2,10}$/

/** "Bidongfeesten 2027" → "BIDONG27": eerste woord (max 6 tekens) + laatste 2 cijfers van het jaar. */
export function suggestPrefix(title: string, year: string): string {
  const word = title.normalize('NFD').replace(/[^A-Za-z]/g, ' ').trim().split(/\s+/)[0] || 'EV'
  const base = word.toUpperCase().slice(0, 6)
  return `${base}${year.slice(-2)}`.slice(0, 10)
}

export function formatReference(prefix: string, number: number): string {
  return `${prefix}-${String(number).padStart(3, '0')}`
}

/** Vandaag als YYYY-MM-DD in Belgische tijd (de deadline is een kalenderdag). */
export function todayInBrussels(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

/** Kan er nu online ingeschreven worden? */
export function isFormOpen(form: Pick<EventForm, 'status' | 'closes_on'>, today = todayInBrussels()): boolean {
  if (form.status !== 'open') return false
  return !form.closes_on || today <= form.closes_on
}

export function roundCents(n: number): number {
  return Math.round(n * 100) / 100
}

function str(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function cleanId(value: unknown, prefix: string): string {
  const s = typeof value === 'string' ? value.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) : ''
  return s || newId(prefix)
}

function money(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(String(value ?? '').replace(',', '.'))
  if (!Number.isFinite(n) || n < 0) return 0
  return Math.min(roundCents(n), LIMITS.maxPrice)
}

function wholeNumber(value: unknown, max: number): number {
  const n = Math.floor(Number(value))
  if (!Number.isFinite(n) || n < 0) return 0
  return Math.min(n, max)
}

/* ─── Formulier opschonen (portaal → database) ──────────────────────── */

/** Maakt van wat de formulierbouwer stuurt een geldige, begrensde lijst rubrieken. */
export function sanitizeSections(raw: unknown): EventFormSection[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const uniqueId = (value: unknown, prefix: string) => {
    let id = cleanId(value, prefix)
    while (seen.has(id)) id = newId(prefix)
    seen.add(id)
    return id
  }
  return raw.slice(0, LIMITS.sections).map((s): EventFormSection => {
    const sec = (s ?? {}) as Record<string, unknown>
    const items = Array.isArray(sec.items) ? sec.items : []
    return {
      id: uniqueId(sec.id, 'sec'),
      title: str(sec.title, LIMITS.sectionTitle),
      description: str(sec.description, LIMITS.sectionDescription),
      type: sec.type === 'keuze' || sec.type === 'vast' ? sec.type : 'aantal',
      required: sec.type !== 'vast' && sec.required === true,
      items: items.slice(0, LIMITS.itemsPerSection).map((i): EventFormItem => {
        const it = (i ?? {}) as Record<string, unknown>
        return {
          id: uniqueId(it.id, 'art'),
          name: str(it.name, LIMITS.itemName),
          description: str(it.description, LIMITS.itemDescription),
          price: money(it.price),
          jetons: wholeNumber(it.jetons, LIMITS.maxJetons),
        }
      }),
    }
  })
}

export function sanitizeFields(raw: unknown): EventFormField[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  return raw.slice(0, LIMITS.fields).map((f): EventFormField => {
    const fld = (f ?? {}) as Record<string, unknown>
    let id = cleanId(fld.id, 'vr')
    while (seen.has(id)) id = newId('vr')
    seen.add(id)
    const type: FieldType = fld.type === 'textarea' || fld.type === 'keuze' || fld.type === 'telefoon' ? fld.type : 'text'
    const field: EventFormField = {
      id,
      label: str(fld.label, LIMITS.fieldLabel),
      help: str(fld.help, LIMITS.fieldHelp),
      type,
      required: fld.required === true,
    }
    if (type === 'keuze') {
      const opts = Array.isArray(fld.options) ? fld.options : []
      field.options = [...new Set(opts.map(o => str(o, LIMITS.option)).filter(Boolean))].slice(0, LIMITS.options)
    }
    return field
  })
}

/** Kost er iets in dit formulier? Zonder prijzen vallen IBAN en betaalkeuze weg. */
export function formHasPrices(form: Pick<EventForm, 'sections'>): boolean {
  return form.sections.some(s => s.items.some(it => it.price > 0))
}

/** Problemen die publiceren tegenhouden (lege namen, geen artikelen, …). Leeg = in orde. */
export function formProblems(form: Pick<EventForm, 'title' | 'sections' | 'fields' | 'bank_iban' | 'slug' | 'ref_prefix'>): string[] {
  const problems: string[] = []
  if (!form.title.trim()) problems.push('Het formulier heeft geen titel.')
  if (!SLUG_RE.test(form.slug)) problems.push('De link (URL) mag enkel kleine letters, cijfers en streepjes bevatten.')
  if (!PREFIX_RE.test(form.ref_prefix)) problems.push('Het begin van de mededeling moet 2 tot 10 hoofdletters of cijfers zijn.')
  if (formHasPrices(form) && !form.bank_iban.trim()) problems.push('Vul het rekeningnummer in.')
  if (form.sections.length === 0) problems.push('Voeg minstens één rubriek met artikelen toe.')
  form.sections.forEach((s, i) => {
    const label = s.title.trim() || `Rubriek ${i + 1}`
    if (!s.title.trim()) problems.push(`Rubriek ${i + 1} heeft geen titel.`)
    if (s.items.length === 0) problems.push(`"${label}" heeft geen artikelen.`)
    if (s.items.some(it => !it.name.trim())) problems.push(`"${label}" heeft een artikel zonder naam.`)
  })
  if (form.fields.some(f => !f.label.trim())) problems.push('Een vraag heeft geen tekst.')
  form.fields.forEach(f => {
    if (f.type === 'keuze' && (f.options ?? []).length < 2) problems.push(`De keuzevraag "${f.label.trim() || 'zonder tekst'}" heeft minstens twee opties nodig.`)
  })
  return problems
}

/* ─── Inschrijving berekenen (server is de baas) ─────────────────────── */

export type Quantities = Record<string, number>

export interface BuiltRegistration {
  lines: RegistrationLine[]
  answers: RegistrationAnswer[]
  total: number
  jetons: number
}

/**
 * Rekent een inschrijving uit tegen het formulier: onbekende artikelen worden genegeerd,
 * aantallen begrensd, prijzen en namen komen uit het formulier (nooit van de client).
 * `strict` (publieke inschrijving): verplichte rubrieken en vragen moeten ingevuld zijn.
 */
export function buildRegistration(
  form: Pick<EventForm, 'sections' | 'fields'>,
  rawQuantities: unknown,
  rawAnswers: unknown,
  strict: boolean,
): { ok: true; value: BuiltRegistration } | { ok: false; error: string } {
  const quantities = (rawQuantities && typeof rawQuantities === 'object' && !Array.isArray(rawQuantities))
    ? rawQuantities as Record<string, unknown>
    : {}
  const answersIn = (rawAnswers && typeof rawAnswers === 'object' && !Array.isArray(rawAnswers))
    ? rawAnswers as Record<string, unknown>
    : {}

  const lines: RegistrationLine[] = []
  for (const section of form.sections) {
    const chosen: RegistrationLine[] = []
    for (const item of section.items) {
      let qty = wholeNumber(quantities[item.id], MAX_QTY)
      if (section.type === 'keuze') qty = Math.min(qty, 1)
      if (section.type === 'vast') qty = 1
      if (qty > 0) {
        chosen.push({
          item_id: item.id,
          section_id: section.id,
          section: section.title,
          name: item.name,
          price: item.price,
          quantity: qty,
          jetons: item.jetons,
        })
      }
    }
    if (section.type === 'keuze' && chosen.length > 1) {
      return { ok: false, error: `Kies bij "${section.title}" maar één optie.` }
    }
    if (strict && section.required && chosen.length === 0) {
      return { ok: false, error: `Kies minstens iets bij "${section.title}".` }
    }
    lines.push(...chosen)
  }

  if (strict && lines.length === 0) {
    return { ok: false, error: 'Je hebt nog niets gekozen.' }
  }

  const answers: RegistrationAnswer[] = []
  for (const field of form.fields) {
    const value = str(answersIn[field.id], LIMITS.answer)
    if (strict && field.required && !value) {
      return { ok: false, error: field.type === 'keuze' ? `Kies een antwoord bij "${field.label}".` : `Vul "${field.label}" in.` }
    }
    if (strict && value && field.type === 'keuze' && !(field.options ?? []).includes(value)) {
      return { ok: false, error: `Kies een geldig antwoord bij "${field.label}".` }
    }
    if (strict && value && field.type === 'telefoon' && !isValidPhone(value)) {
      return { ok: false, error: `Vul bij "${field.label}" een geldig telefoonnummer in.` }
    }
    answers.push({ id: field.id, label: field.label, value })
  }

  const total = roundCents(lines.reduce((sum, l) => sum + l.price * l.quantity, 0))
  const jetons = lines.reduce((sum, l) => sum + l.jetons * l.quantity, 0)
  return { ok: true, value: { lines, answers, total, jetons } }
}

/** Aantallen per artikel-id uit de regels van een bestaande inschrijving. */
export function quantitiesOf(lines: RegistrationLine[]): Quantities {
  const q: Quantities = {}
  for (const l of lines) q[l.item_id] = (q[l.item_id] ?? 0) + l.quantity
  return q
}

/** Antwoorden per vraag-id uit een bestaande inschrijving. */
export function answersOf(answers: RegistrationAnswer[]): Record<string, string> {
  const a: Record<string, string> = {}
  for (const ans of answers) a[ans.id] = ans.value
  return a
}

/** Ruwe controle: cijfers, spaties, punten, streepjes, haakjes en een + vooraan; 8 tot 15 cijfers. */
export function isValidPhone(phone: string): boolean {
  if (!/^\+?[0-9 ./()-]+$/.test(phone)) return false
  const digits = phone.replace(/\D/g, '').length
  return digits >= 8 && digits <= 15
}

export function isValidEmail(email: string): boolean {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)
}

/** Datum als "zaterdag 14 maart 2027" (YYYY-MM-DD, lokale dag). */
export function formatDayLong(dateStr: string | null | undefined): string {
  if (!dateStr) return ''
  const [y, m, d] = dateStr.split('-').map(Number)
  if (!y || !m || !d) return dateStr
  return new Date(y, m - 1, d).toLocaleDateString('nl-BE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
}

const MONTHS = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december']

/** Datum als "19 september 2026", of "19 – 20 september 2026" over meerdere dagen (YYYY-MM-DD, lokale dag). */
export function formatDateShort(dateStr: string | null | undefined, untilStr?: string | null): string {
  if (!dateStr) return ''
  const [y, m, d] = dateStr.split('-').map(Number)
  if (!y || !m || !d) return dateStr
  const [y2, m2, d2] = (untilStr ?? '').split('-').map(Number)
  if (!y2 || !m2 || !d2 || untilStr === dateStr) return `${d} ${MONTHS[m - 1]} ${y}`
  if (y2 === y && m2 === m) return `${d} – ${d2} ${MONTHS[m - 1]} ${y}`
  if (y2 === y) return `${d} ${MONTHS[m - 1]} – ${d2} ${MONTHS[m2 - 1]} ${y}`
  return `${d} ${MONTHS[m - 1]} ${y} – ${d2} ${MONTHS[m2 - 1]} ${y2}`
}
