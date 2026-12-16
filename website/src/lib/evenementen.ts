// Inschrijvingen voor groepsevenementen (BBQ, Bidongfeesten, Kubb-toernooi).
// Gedeeld door server (API) en client (formulierbouwer, publiek formulier):
// alleen types en pure functies, geen databasetoegang.
//
// Een formulier is een lijst blokken (zoals Google Forms): tekst, korte en lange
// antwoorden, keuzes (met of zonder prijs) en één vast blok "Jouw gegevens".
// Blokken met `after` staan onder "Na het inschrijven": enkel tekst, getoond op
// het bevestigingsscherm en in de mail. Jetons koop je met geld: een optie als
// "10 jetons" heeft gewoon een prijs, het aantal staat in de naam.
// Het totaal en de geldigheid worden ALTIJD op de server opnieuw berekend uit
// het formulier in de database (zie buildRegistration).

export type FormStatus = 'concept' | 'open' | 'gesloten'
export type BlockType = 'gegevens' | 'tekst' | 'kort' | 'lang' | 'meerkeuze' | 'selectie' | 'keuzelijst' | 'getal' | 'telefoon' | 'email' | 'datum'
/** 'per_optie': elke optie een eigen prijs. 'zelfde': één prijs voor elke optie (of voor het blok). */
export type PriceMode = 'geen' | 'per_optie' | 'zelfde'
export type PaymentChoice = 'overschrijving' | 'ter_plaatse'
export type RegistrationStatus = 'open' | 'betaald' | 'geannuleerd'
export type PaidVia = 'overschrijving' | 'cash' | 'payconiq'

export interface BlockOption {
  id: string
  label: string
  price: number
}

export interface FormBlock {
  id: string
  type: BlockType
  title: string
  description: string
  required: boolean
  /** Enkel voor keuzeblokken (meerkeuze, selectie, keuzelijst). */
  options: BlockOption[]
  price_mode: PriceMode
  /** Prijs bij price_mode 'zelfde': per optie, per eenheid (getal) of vast (tekst). */
  price: number
  /** Selectievakjes: per optie een aantal kiezen (bv. 2x stoofvlees). */
  quantities: boolean
  /** De gekozen aantallen tellen als personen in het overzicht. */
  counts_people: boolean
  /** Staat onder "Na het inschrijven" (enkel tekstblokken). */
  after: boolean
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
  blocks: FormBlock[]
  created_at?: string
  updated_at?: string
}

/** Vaste kopie van een gekozen optie (of een blok met prijs) in een inschrijving. */
export interface RegistrationLine {
  /** Id van de optie, of van het blok zelf (getal of vast bedrag). */
  item_id: string
  /** Id van het blok. */
  section_id: string
  /** Titel van het blok. */
  section: string
  name: string
  price: number
  quantity: number
}

/** Cijfers van één formulier (zonder geannuleerde inschrijvingen). */
export interface FormStats {
  count: number
  total: number
  paid: number
  unpaid: number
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
  /** Aantal personen (som van de blokken die als personen tellen). */
  people: number
  payment_choice: PaymentChoice
  status: RegistrationStatus
  paid_via: PaidVia | null
  note: string
  source: 'online' | 'manueel'
  created_at: string
  updated_at: string
}

/**
 * Kolommen die naar de client mogen (sheet_token en next_number niet).
 * sections en fields zijn het oude model: enkel nog gelezen om oude formulieren om te zetten.
 */
export const EVENT_FORM_PUBLIC_COLUMNS =
  'id, calendar_id, slug, title, intro, confirmation_text, status, closes_on, ref_prefix, bank_iban, allow_pay_on_site, blocks, sections, fields, created_at, updated_at'

export const MAX_QTY = 30
export const LIMITS = {
  title: 120,
  intro: 4000,
  confirmation: 2000,
  blocks: 40,
  blockTitle: 160,
  blockDescription: 2000,
  options: 30,
  option: 80,
  answer: 1000,
  name: 80,
  email: 160,
  note: 1000,
  maxPrice: 10000,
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

export const BLOCK_TYPES: BlockType[] = ['gegevens', 'meerkeuze', 'selectie', 'keuzelijst', 'getal', 'kort', 'lang', 'telefoon', 'email', 'datum', 'tekst']

/** Bloksoorten die de formulierbouwer aanbiedt (de andere blijven werken in oude formulieren). */
export const BUILDER_BLOCK_TYPES: BlockType[] = ['meerkeuze', 'keuzelijst', 'kort', 'lang', 'tekst']

export const BLOCK_TYPE_LABEL: Record<BlockType, string> = {
  gegevens: 'Jouw gegevens',
  tekst: 'Tekst',
  kort: 'Kort antwoord',
  lang: 'Alinea',
  meerkeuze: 'Meerkeuze',
  selectie: 'Selectievakjes',
  keuzelijst: 'Keuzelijst',
  getal: 'Aantal',
  telefoon: 'Telefoon',
  email: 'E-mail',
  datum: 'Datum',
}

export const BLOCK_TYPE_ICON: Record<BlockType, string> = {
  gegevens: 'fa-regular fa-id-card',
  tekst: 'fa-solid fa-heading',
  kort: 'fa-solid fa-grip-lines',
  lang: 'fa-solid fa-align-left',
  meerkeuze: 'fa-regular fa-circle-dot',
  selectie: 'fa-regular fa-square-check',
  keuzelijst: 'fa-regular fa-square-caret-down',
  getal: 'fa-solid fa-hashtag',
  telefoon: 'fa-solid fa-phone',
  email: 'fa-regular fa-envelope',
  datum: 'fa-regular fa-calendar',
}

export const PAID_VIA_LABEL: Record<PaidVia, string> = {
  overschrijving: 'Overschrijving',
  cash: 'Cash',
  payconiq: 'Payconiq',
}

/** Keuzeblokken: hebben opties. */
export function isChoice(type: BlockType): boolean {
  return type === 'meerkeuze' || type === 'selectie' || type === 'keuzelijst'
}

/** Welke prijsmanieren een bloksoort kent ('geen' kan altijd). */
export function priceModesFor(type: BlockType): PriceMode[] {
  if (isChoice(type)) return ['geen', 'per_optie', 'zelfde']
  if (type === 'getal' || type === 'tekst') return ['geen', 'zelfde']
  return ['geen']
}

/** Kan dit blok als personen tellen? */
export function canCountPeople(type: BlockType): boolean {
  return isChoice(type) || type === 'getal'
}

/** Prijs van een optie volgens de prijsmanier van het blok. */
export function optionPrice(block: FormBlock, option: BlockOption): number {
  if (block.price_mode === 'per_optie') return option.price
  if (block.price_mode === 'zelfde') return block.price
  return 0
}

/** Blokken die mensen invullen vóór ze inschrijven (zonder "Na het inschrijven"). */
export function formBlocks(blocks: FormBlock[]): FormBlock[] {
  return blocks.filter(b => !b.after)
}

/** Tekstblokken onder "Na het inschrijven". */
export function afterBlocks(blocks: FormBlock[]): FormBlock[] {
  return blocks.filter(b => b.after)
}

/** Leeg blok van een soort (met twee lege opties voor keuzeblokken). */
export function newBlock(type: BlockType): FormBlock {
  return {
    id: newId('blok'),
    type,
    title: '',
    description: '',
    required: false,
    options: isChoice(type) ? [newOption(), newOption()] : [],
    price_mode: 'geen',
    price: 0,
    quantities: false,
    counts_people: false,
    after: false,
  }
}

export function newOption(label = ''): BlockOption {
  return { id: newId('opt'), label, price: 0 }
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

/**
 * Wat de publieke pagina van een formulier toont: het formulier, "nog niet open" of "te laat".
 * Een concept is nog niet open, tenzij het evenement al voorbij is; gesloten of na de deadline is te laat.
 */
export type FormAvailability = 'open' | 'nog_niet_open' | 'te_laat'

export function formAvailability(
  form: Pick<EventForm, 'status' | 'closes_on'>,
  eventEnd: string | null | undefined,
  today = todayInBrussels(),
): FormAvailability {
  if (isFormOpen(form, today)) return 'open'
  if (form.status === 'concept') return eventEnd && eventEnd < today ? 'te_laat' : 'nog_niet_open'
  return 'te_laat'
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

const BLOCK_TYPE_SET = new Set<string>(BLOCK_TYPES)

/** Vaste id van het blok "Jouw gegevens" (er is er altijd precies één). */
export const GEGEVENS_ID = 'blok_gegevens'

/**
 * Maakt van wat de formulierbouwer stuurt een geldige, begrensde lijst blokken:
 * eerst het formulier (met precies één blok "Jouw gegevens", standaard onderaan),
 * dan de tekstblokken van "Na het inschrijven". Een oude bevestigingstekst
 * (`confirmationText`) wordt het eerste blok onder "Na het inschrijven" als dat nog leeg is.
 */
export function sanitizeBlocks(raw: unknown, confirmationText = ''): FormBlock[] {
  const list = Array.isArray(raw) ? raw : []
  const seen = new Set<string>([GEGEVENS_ID])
  const uniqueId = (value: unknown, prefix: string) => {
    let id = cleanId(value, prefix)
    while (seen.has(id)) id = newId(prefix)
    seen.add(id)
    return id
  }
  const before: FormBlock[] = []
  const after: FormBlock[] = []
  let gegevens = false
  for (const b of list.slice(0, LIMITS.blocks)) {
    const blk = (b ?? {}) as Record<string, unknown>
    const isAfter = blk.after === true
    let type = (typeof blk.type === 'string' && BLOCK_TYPE_SET.has(blk.type) ? blk.type : 'kort') as BlockType
    if (isAfter) type = 'tekst'
    if (type === 'gegevens') {
      if (gegevens) continue
      gegevens = true
      before.push({ ...newBlock('gegevens'), id: GEGEVENS_ID, required: true })
      continue
    }
    const modes = isAfter ? ['geen' as PriceMode] : priceModesFor(type)
    const price_mode = (modes as string[]).includes(blk.price_mode as string) ? blk.price_mode as PriceMode : 'geen'
    const options = isChoice(type) && Array.isArray(blk.options)
      ? blk.options.slice(0, LIMITS.options).map((o): BlockOption => {
          const opt = (o ?? {}) as Record<string, unknown>
          return {
            id: uniqueId(opt.id, 'opt'),
            label: str(opt.label, LIMITS.option),
            price: price_mode === 'per_optie' ? money(opt.price) : 0,
          }
        })
      : []
    const block: FormBlock = {
      id: uniqueId(blk.id, 'blok'),
      type,
      title: str(blk.title, LIMITS.blockTitle),
      description: str(blk.description, LIMITS.blockDescription),
      required: type !== 'tekst' && blk.required === true,
      options,
      price_mode,
      price: price_mode === 'zelfde' ? money(blk.price) : 0,
      quantities: type === 'selectie' && blk.quantities === true,
      counts_people: canCountPeople(type) && blk.counts_people === true,
      after: isAfter,
    }
    ;(isAfter ? after : before).push(block)
  }
  if (!gegevens) before.push({ ...newBlock('gegevens'), id: GEGEVENS_ID, required: true })
  const confirmation = confirmationText.trim().slice(0, LIMITS.blockDescription)
  if (after.length === 0 && confirmation) {
    after.push({ ...newBlock('tekst'), id: uniqueId('blok_na_inschrijven', 'blok'), description: confirmation, after: true })
  }
  return [...before, ...after]
}

/**
 * Zet een formulier uit het oude model (rubrieken met artikelen + vragen) om naar blokken.
 * De ids blijven gelijk, zodat oude inschrijvingen hun keuzes terugvinden.
 */
export function legacyToBlocks(rawSections: unknown, rawFields: unknown): FormBlock[] {
  const blocks: FormBlock[] = []
  const sections = Array.isArray(rawSections) ? rawSections as Record<string, unknown>[] : []
  const fields = Array.isArray(rawFields) ? rawFields as Record<string, unknown>[] : []
  for (const sec of sections) {
    const items = (Array.isArray(sec?.items) ? sec.items : []) as Record<string, unknown>[]
    if (sec?.type === 'vast') {
      for (const it of items) {
        blocks.push({ ...newBlock('tekst'), id: String(it.id ?? ''), title: String(it.name ?? ''), description: String(it.description ?? ''), price_mode: 'zelfde', price: money(it.price) })
      }
      continue
    }
    blocks.push({
      ...newBlock(sec?.type === 'keuze' ? 'meerkeuze' : 'selectie'),
      id: String(sec?.id ?? ''),
      title: String(sec?.title ?? ''),
      description: String(sec?.description ?? ''),
      required: sec?.required === true,
      options: items.map(it => ({ id: String(it.id ?? ''), label: String(it.name ?? ''), price: money(it.price) })),
      price_mode: 'per_optie',
      quantities: sec?.type !== 'keuze',
    })
  }
  for (const f of fields) {
    const type: BlockType = f?.type === 'textarea' ? 'lang' : f?.type === 'keuze' ? 'meerkeuze' : f?.type === 'telefoon' ? 'telefoon' : 'kort'
    const opts = (Array.isArray(f?.options) ? f.options : []) as unknown[]
    blocks.push({
      ...newBlock(type),
      id: String(f?.id ?? ''),
      title: String(f?.label ?? ''),
      description: String(f?.help ?? ''),
      required: f?.required === true,
      options: type === 'meerkeuze' ? opts.map(o => newOption(String(o))) : [],
    })
  }
  return sanitizeBlocks(blocks)
}

/** Rekening van de vzw: standaard voor elk nieuw formulier (in het formulier aan te passen). */
export const VZW_IBAN = 'BE28 7370 2296 7320'

/** Zelfde rekeningnummer, los van spaties en hoofdletters? */
export function sameIban(a: string, b: string): boolean {
  return a.replace(/\s/g, '').toUpperCase() === b.replace(/\s/g, '').toUpperCase()
}

/** Kost er iets in dit formulier? Zonder prijzen vallen IBAN en betaalkeuze weg. */
export function formHasPrices(form: Pick<EventForm, 'blocks'>): boolean {
  return form.blocks.some(b =>
    (b.price_mode === 'zelfde' && b.price > 0) || (b.price_mode === 'per_optie' && b.options.some(o => o.price > 0)))
}

/** Problemen die publiceren tegenhouden (lege titels, keuzes zonder opties, …). Leeg = in orde. */
export function formProblems(form: Pick<EventForm, 'title' | 'blocks' | 'bank_iban' | 'slug' | 'ref_prefix'>): string[] {
  const problems: string[] = []
  if (!form.title.trim()) problems.push('Het formulier heeft geen titel.')
  if (!SLUG_RE.test(form.slug)) problems.push('De link (URL) mag enkel kleine letters, cijfers en streepjes bevatten.')
  if (!PREFIX_RE.test(form.ref_prefix)) problems.push('Het begin van de mededeling moet 2 tot 10 hoofdletters of cijfers zijn.')
  if (formHasPrices(form) && !form.bank_iban.trim()) problems.push('Vul het rekeningnummer in (Instellingen, Betaling).')
  if (!form.blocks.some(b => !b.after && b.type !== 'gegevens')) problems.push('Voeg minstens één blok toe.')
  form.blocks.forEach((b, i) => {
    if (b.type === 'gegevens') return
    const label = b.title.trim() || `Blok ${i + 1}`
    if (!b.title.trim() && b.type !== 'tekst') problems.push(`Blok ${i + 1} heeft geen titel.`)
    if (b.type === 'tekst' && !b.title.trim() && !b.description.trim()) problems.push(`Blok ${i + 1} is leeg.`)
    if (isChoice(b.type)) {
      if (b.options.length === 0) problems.push(`"${label}" heeft geen opties.`)
      if (b.options.some(o => !o.label.trim())) problems.push(`"${label}" heeft een optie zonder naam.`)
    }
  })
  return problems
}

/* ─── Inschrijving berekenen (server is de baas) ─────────────────────── */

/**
 * Antwoorden per blok-id: tekst voor korte/lange antwoorden, telefoon, e-mail en datum;
 * een optie-id voor meerkeuze en keuzelijst; een lijst optie-ids voor selectievakjes;
 * { optie-id: aantal } voor selectievakjes met aantallen; een getal voor Aantal.
 */
export type FormValues = Record<string, unknown>

export interface BuiltRegistration {
  lines: RegistrationLine[]
  answers: RegistrationAnswer[]
  total: number
  people: number
}

function asObject(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {}
}

/** Gekozen aantal per optie-id van een keuzeblok, uit wat de client stuurt. */
function chosenOptions(block: FormBlock, raw: unknown): Map<string, number> {
  const chosen = new Map<string, number>()
  const known = new Set(block.options.map(o => o.id))
  if (block.type === 'selectie' && block.quantities) {
    for (const [id, qty] of Object.entries(asObject(raw))) {
      const n = wholeNumber(qty, MAX_QTY)
      if (known.has(id) && n > 0) chosen.set(id, n)
    }
  } else if (block.type === 'selectie') {
    const ids = Array.isArray(raw) ? raw : Object.entries(asObject(raw)).filter(([, v]) => Number(v) > 0).map(([k]) => k)
    for (const id of ids) if (typeof id === 'string' && known.has(id)) chosen.set(id, 1)
  } else if (typeof raw === 'string' && known.has(raw)) {
    chosen.set(raw, 1)
  }
  return chosen
}

/**
 * Rekent een inschrijving uit tegen het formulier: onbekende opties worden genegeerd,
 * aantallen begrensd, prijzen en namen komen uit het formulier (nooit van de client).
 * `strict` (publieke inschrijving): verplichte blokken moeten ingevuld zijn en
 * telefoon, e-mail en datum moeten geldig zijn.
 */
export function buildRegistration(
  form: Pick<EventForm, 'blocks'>,
  rawValues: unknown,
  strict: boolean,
): { ok: true; value: BuiltRegistration } | { ok: false; error: string } {
  const values = asObject(rawValues)
  const lines: RegistrationLine[] = []
  const answers: RegistrationAnswer[] = []
  let people = 0
  let anyChoice = false

  for (const block of form.blocks) {
    const raw = values[block.id]
    const name = block.title || BLOCK_TYPE_LABEL[block.type]

    if (block.type === 'gegevens' || block.after) continue
    if (block.type === 'tekst') {
      if (block.price_mode === 'zelfde' && block.price > 0) {
        lines.push({ item_id: block.id, section_id: block.id, section: block.title, name: block.title || 'Vast bedrag', price: block.price, quantity: 1 })
      }
      continue
    }

    if (isChoice(block.type)) {
      if (strict && block.type !== 'selectie' && typeof raw === 'string' && raw && !block.options.some(o => o.id === raw)) {
        return { ok: false, error: `Kies een geldig antwoord bij "${name}".` }
      }
      const chosen = chosenOptions(block, raw)
      if (strict && block.required && chosen.size === 0) {
        return { ok: false, error: `Kies iets bij "${name}".` }
      }
      for (const option of block.options) {
        const qty = chosen.get(option.id)
        if (!qty) continue
        lines.push({ item_id: option.id, section_id: block.id, section: block.title, name: option.label, price: optionPrice(block, option), quantity: qty })
        if (block.counts_people) people += qty
        anyChoice = true
      }
      continue
    }

    if (block.type === 'getal') {
      const n = wholeNumber(raw, MAX_QTY)
      if (strict && block.required && n === 0) return { ok: false, error: `Vul "${name}" in.` }
      if (n > 0) {
        anyChoice = true
        if (block.counts_people) people += n
        if (block.price_mode === 'zelfde' && block.price > 0) {
          lines.push({ item_id: block.id, section_id: block.id, section: block.title, name: block.title || 'Aantal', price: block.price, quantity: n })
        }
      }
      answers.push({ id: block.id, label: block.title, value: n > 0 ? String(n) : '' })
      continue
    }

    const value = str(raw, block.type === 'lang' ? LIMITS.answer : 200)
    if (strict && block.required && !value) return { ok: false, error: `Vul "${name}" in.` }
    if (strict && value && block.type === 'telefoon' && !isValidPhone(value)) {
      return { ok: false, error: `Vul bij "${name}" een geldig telefoonnummer in.` }
    }
    if (strict && value && block.type === 'email' && !isValidEmail(value)) {
      return { ok: false, error: `Vul bij "${name}" een geldig e-mailadres in.` }
    }
    if (strict && value && block.type === 'datum' && !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return { ok: false, error: `Kies bij "${name}" een geldige datum.` }
    }
    answers.push({ id: block.id, label: block.title, value })
  }

  if (strict && !anyChoice && form.blocks.some(b => isChoice(b.type) || b.type === 'getal')) {
    return { ok: false, error: 'Je hebt nog niets gekozen.' }
  }

  const total = roundCents(lines.reduce((sum, l) => sum + l.price * l.quantity, 0))
  return { ok: true, value: { lines, answers, total, people } }
}

/** De antwoorden van een bestaande inschrijving terug als FormValues (om te bewerken). */
export function valuesOf(form: Pick<EventForm, 'blocks'>, reg: Pick<EventRegistration, 'lines' | 'answers'>): FormValues {
  const values: FormValues = {}
  for (const block of form.blocks) {
    if (block.type === 'tekst' || block.type === 'gegevens') continue
    if (isChoice(block.type)) {
      const own = reg.lines.filter(l => l.section_id === block.id)
      if (block.type === 'selectie' && block.quantities) values[block.id] = Object.fromEntries(own.map(l => [l.item_id, l.quantity]))
      else if (block.type === 'selectie') values[block.id] = own.map(l => l.item_id)
      else values[block.id] = own[0]?.item_id ?? ''
      continue
    }
    const answer = reg.answers.find(a => a.id === block.id)?.value ?? ''
    values[block.id] = block.type === 'getal' ? (Number(answer) || 0) : answer
  }
  return values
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
