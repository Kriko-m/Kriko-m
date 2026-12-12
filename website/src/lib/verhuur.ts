// Verhuur van het lokaal: types en rekenhulpjes. Veilig voor client én server
// (geen databanktoegang hier; zie lib/verhuur-db.ts).
//
// Een periode loopt van aankomst (eerste nacht) tot vertrek (dag van vertrek,
// geen nacht meer). Datums zijn lokale kalenderdagen 'YYYY-MM-DD'.

export type PeriodStatus = 'concept' | 'te_huur' | 'in_optie' | 'bezet'

export const PERIOD_STATUSES: PeriodStatus[] = ['concept', 'te_huur', 'in_optie', 'bezet']

/** Label in het portaal. */
export const PERIOD_STATUS_LABEL: Record<PeriodStatus, string> = {
  concept: 'Concept (verborgen)',
  te_huur: 'Vrij',
  in_optie: 'In optie',
  bezet: 'Bezet',
}

/** Label op de publieke site (concept komt daar nooit). */
export const PUBLIC_STATUS_LABEL: Record<Exclude<PeriodStatus, 'concept'>, string> = {
  te_huur: 'Vrij',
  in_optie: 'In optie',
  bezet: 'Bezet',
}

export interface RentalPeriod {
  id: string
  arrival: string
  departure: string
  whole_only: boolean
  min_nights: number
  status: PeriodStatus
  group_name: string
  note: string
}

/** Wat de publieke site van een periode te zien krijgt: geen groepsnaam, geen notitie. */
export type PublicRentalPeriod = Pick<RentalPeriod, 'id' | 'arrival' | 'departure' | 'whole_only' | 'min_nights'> & {
  status: Exclude<PeriodStatus, 'concept'>
}

export type ForfaitPer = 'verblijf' | 'nacht'

export interface RentalForfait {
  id: string
  label: string
  amount: number
  per: ForfaitPer
}

export interface EgwRate {
  id: string
  label: string
  unit: string
  price: number
}

/** Publieke tarieven en info (zonder het geheime ICS-token). */
export interface RentalPublicSettings {
  price_pp_night: number
  min_persons: number
  max_persons: number
  forfaits: RentalForfait[]
  deposit: number
  egw_rates: EgwRate[]
  bank_iban: string
  reglement_url: string
  public_note: string
}

export interface RentalSettings extends RentalPublicSettings {
  ics_token: string
}

export const RENTAL_PUBLIC_SETTINGS_COLUMNS =
  'price_pp_night, min_persons, max_persons, forfaits, deposit, egw_rates, bank_iban, reglement_url, public_note'

export const RENTAL_PERIOD_COLUMNS = 'id, arrival, departure, whole_only, min_nights, status, group_name, note'

export const FORFAIT_PER_LABEL: Record<ForfaitPer, string> = {
  verblijf: 'per verblijf',
  nacht: 'per nacht',
}

export const LIMITS = {
  label: 80,
  unit: 20,
  groupName: 120,
  note: 1000,
  publicNote: 600,
  url: 500,
  iban: 50,
  maxItems: 12,
  maxAmount: 100000,
  maxPersons: 1000,
  /** Een reeks maakt hoogstens zoveel periodes in één keer. */
  maxSeries: 120,
  /** Een periode duurt hoogstens zoveel nachten (vangnet tegen tikfouten). */
  maxNights: 120,
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export function isDateStr(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

/** Rekenen met kalenderdagen gebeurt in UTC, zodat de klokwissel geen dag verschuift. */
function utcDay(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number)
  return Date.UTC(y, m - 1, d)
}

function fromUtcDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}

export function addDays(dateStr: string, days: number): string {
  return fromUtcDay(utcDay(dateStr) + days * 86400000)
}

/** Aantal nachten tussen aankomst en vertrek. */
export function nightsBetween(arrival: string, departure: string): number {
  return Math.round((utcDay(departure) - utcDay(arrival)) / 86400000)
}

/** Weekdag van een datum: 0 = zondag … 6 = zaterdag. */
export function weekdayOf(dateStr: string): number {
  return new Date(utcDay(dateStr)).getUTCDay()
}

export const WEEKDAY_NAMES = ['zondag', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag']

/**
 * Reeks periodes: elke `startWeekday` tussen `from` en `to` (inclusief) een
 * periode van `nights` nachten. Bv. vrijdag + 2 nachten = elk weekend.
 */
export function seriesPeriods(from: string, to: string, startWeekday: number, nights: number): { arrival: string; departure: string }[] {
  const out: { arrival: string; departure: string }[] = []
  if (!isDateStr(from) || !isDateStr(to) || from > to || nights < 1) return out
  let cur = from
  const shift = (startWeekday - weekdayOf(cur) + 7) % 7
  cur = addDays(cur, shift)
  while (cur <= to && out.length < LIMITS.maxSeries) {
    out.push({ arrival: cur, departure: addDays(cur, nights) })
    cur = addDays(cur, 7)
  }
  return out
}

export function roundCents(n: number): number {
  return Math.round(n * 100) / 100
}

export function formatEuro(n: number): string {
  return new Intl.NumberFormat('nl-BE', { style: 'currency', currency: 'EUR' }).format(n)
}

/** "vr 12 mrt 2027" */
export function formatDayShort(dateStr: string, withYear = true): string {
  if (!isDateStr(dateStr)) return dateStr
  return new Date(utcDay(dateStr)).toLocaleDateString('nl-BE', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(withYear ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  })
}

/** "vr 12 – zo 14 mrt 2027" of over maanden/jaren heen voluit. */
export function formatPeriod(arrival: string, departure: string): string {
  const sameYear = arrival.slice(0, 4) === departure.slice(0, 4)
  return `${formatDayShort(arrival, !sameYear)} – ${formatDayShort(departure)}`
}

/** "maart 2027" */
export function formatMonth(dateStr: string): string {
  if (!isDateStr(dateStr)) return dateStr
  return new Date(utcDay(dateStr)).toLocaleDateString('nl-BE', { month: 'long', year: 'numeric', timeZone: 'UTC' })
}

export function nightsLabel(n: number): string {
  return `${n} ${n === 1 ? 'nacht' : 'nachten'}`
}

export interface PriceEstimate {
  nights: number
  persons: number
  /** Aangerekend aantal personen per nacht (minstens het minimum). */
  chargedPersons: number
  rent: number
  forfaits: { label: string; amount: number }[]
  total: number
  deposit: number
}

/** Geschatte huurprijs. EGW komt pas na het verblijf, via de meterstanden. */
export function estimatePrice(settings: Pick<RentalPublicSettings, 'price_pp_night' | 'min_persons' | 'forfaits' | 'deposit'>, persons: number, nights: number): PriceEstimate {
  const safeNights = Math.max(0, Math.floor(nights) || 0)
  const safePersons = Math.max(0, Math.floor(persons) || 0)
  const chargedPersons = Math.max(safePersons, settings.min_persons || 0)
  const rent = roundCents(chargedPersons * safeNights * (settings.price_pp_night || 0))
  const forfaits = (settings.forfaits ?? []).map(f => ({
    label: f.label,
    amount: roundCents(f.per === 'nacht' ? f.amount * safeNights : f.amount),
  }))
  const total = roundCents(rent + forfaits.reduce((s, f) => s + f.amount, 0))
  return { nights: safeNights, persons: safePersons, chargedPersons, rent, forfaits, total, deposit: settings.deposit || 0 }
}

// ── Opschonen van invoer (portaal → API) ───────────────────────────────────

function str(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function amount(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(String(value ?? '').replace(',', '.'))
  if (!Number.isFinite(n) || n < 0) return 0
  return roundCents(Math.min(n, LIMITS.maxAmount))
}

function wholeNumber(value: unknown, max: number): number {
  const n = Math.floor(Number(value))
  if (!Number.isFinite(n) || n < 0) return 0
  return Math.min(n, max)
}

export function newId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`
}

export function sanitizeForfaits(raw: unknown): RentalForfait[] {
  if (!Array.isArray(raw)) return []
  return raw.slice(0, LIMITS.maxItems).flatMap(item => {
    if (!item || typeof item !== 'object') return []
    const r = item as Record<string, unknown>
    const label = str(r.label, LIMITS.label)
    if (!label) return []
    return [{
      id: str(r.id, 40) || newId('ff'),
      label,
      amount: amount(r.amount),
      per: r.per === 'nacht' ? 'nacht' : 'verblijf',
    } satisfies RentalForfait]
  })
}

export function sanitizeEgwRates(raw: unknown): EgwRate[] {
  if (!Array.isArray(raw)) return []
  return raw.slice(0, LIMITS.maxItems).flatMap(item => {
    if (!item || typeof item !== 'object') return []
    const r = item as Record<string, unknown>
    const label = str(r.label, LIMITS.label)
    if (!label) return []
    return [{
      id: str(r.id, 40) || newId('egw'),
      label,
      unit: str(r.unit, LIMITS.unit),
      price: amount(r.price),
    } satisfies EgwRate]
  })
}

/** Instellingen uit een PATCH-body: enkel de velden die erin staan. */
export function sanitizeSettingsPatch(body: Record<string, unknown>): Partial<RentalPublicSettings> {
  const out: Partial<RentalPublicSettings> = {}
  if ('price_pp_night' in body) out.price_pp_night = amount(body.price_pp_night)
  if ('min_persons' in body) out.min_persons = wholeNumber(body.min_persons, LIMITS.maxPersons)
  if ('max_persons' in body) out.max_persons = wholeNumber(body.max_persons, LIMITS.maxPersons)
  if ('forfaits' in body) out.forfaits = sanitizeForfaits(body.forfaits)
  if ('deposit' in body) out.deposit = amount(body.deposit)
  if ('egw_rates' in body) out.egw_rates = sanitizeEgwRates(body.egw_rates)
  if ('bank_iban' in body) out.bank_iban = str(body.bank_iban, LIMITS.iban).toUpperCase()
  if ('reglement_url' in body) {
    const url = str(body.reglement_url, LIMITS.url)
    out.reglement_url = url === '' || /^https:\/\//.test(url) ? url : ''
  }
  if ('public_note' in body) out.public_note = str(body.public_note, LIMITS.publicNote)
  return out
}

/** Zet een databankrij om naar nette instellingen (numeric komt als string terug). */
export function toRentalSettings(row: Record<string, unknown> | null | undefined): RentalSettings {
  const r = row ?? {}
  return {
    price_pp_night: Number(r.price_pp_night) || 0,
    min_persons: Number(r.min_persons) || 0,
    max_persons: Number(r.max_persons) || 100,
    forfaits: sanitizeForfaits(r.forfaits),
    deposit: Number(r.deposit) || 0,
    egw_rates: sanitizeEgwRates(r.egw_rates),
    bank_iban: typeof r.bank_iban === 'string' ? r.bank_iban : '',
    reglement_url: typeof r.reglement_url === 'string' ? r.reglement_url : '',
    public_note: typeof r.public_note === 'string' ? r.public_note : '',
    ics_token: typeof r.ics_token === 'string' ? r.ics_token : '',
  }
}

export function toRentalPeriod(row: Record<string, unknown>): RentalPeriod {
  const status = PERIOD_STATUSES.includes(row.status as PeriodStatus) ? (row.status as PeriodStatus) : 'concept'
  return {
    id: String(row.id),
    arrival: String(row.arrival).slice(0, 10),
    departure: String(row.departure).slice(0, 10),
    whole_only: row.whole_only !== false,
    min_nights: Math.max(1, Number(row.min_nights) || 1),
    status,
    group_name: typeof row.group_name === 'string' ? row.group_name : '',
    note: typeof row.note === 'string' ? row.note : '',
  }
}

export interface PeriodInput {
  arrival: string
  departure: string
  whole_only: boolean
  min_nights: number
  status: PeriodStatus
  group_name: string
  note: string
}

/** Controleert een periode uit het portaal. Geeft een foutmelding of de nette waarden. */
export function validatePeriodInput(body: Record<string, unknown>, partial = false): { error: string } | { value: Partial<PeriodInput> } {
  const value: Partial<PeriodInput> = {}
  if (!partial || 'arrival' in body) {
    if (!isDateStr(body.arrival)) return { error: 'Kies een geldige aankomstdatum.' }
    value.arrival = body.arrival
  }
  if (!partial || 'departure' in body) {
    if (!isDateStr(body.departure)) return { error: 'Kies een geldige vertrekdatum.' }
    value.departure = body.departure
  }
  if (value.arrival && value.departure) {
    const n = nightsBetween(value.arrival, value.departure)
    if (n < 1) return { error: 'De vertrekdatum moet na de aankomstdatum liggen.' }
    if (n > LIMITS.maxNights) return { error: `Een periode duurt hoogstens ${LIMITS.maxNights} nachten.` }
  }
  if (!partial || 'whole_only' in body) value.whole_only = body.whole_only !== false
  if (!partial || 'min_nights' in body) value.min_nights = Math.max(1, wholeNumber(body.min_nights ?? 1, LIMITS.maxNights))
  if (!partial || 'status' in body) {
    const s = body.status ?? 'te_huur'
    if (!PERIOD_STATUSES.includes(s as PeriodStatus)) return { error: 'Ongeldige status.' }
    value.status = s as PeriodStatus
  }
  if (!partial || 'group_name' in body) value.group_name = str(body.group_name, LIMITS.groupName)
  if (!partial || 'note' in body) value.note = str(body.note, LIMITS.note)
  return { value }
}

/** Postgres-fout voor de overlap-regel van rental_periods. */
export function isOverlapError(err: { code?: string; message?: string } | null | undefined): boolean {
  return Boolean(err && (err.code === '23P01' || /rental_periods_no_overlap/.test(err.message ?? '')))
}
