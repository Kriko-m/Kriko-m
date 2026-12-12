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

/** Wat het portaal kan aanpassen: publiek + interne instellingen. */
export interface RentalEditableSettings extends RentalPublicSettings {
  /** Krijgt meldingen van nieuwe aanvragen. Leeg = settings.verhuur_email. */
  notify_email: string
  /** Binnen hoeveel dagen het getekende contract terug moet zijn (daarna gemarkeerd in het portaal). */
  contract_days: number
}

export interface RentalSettings extends RentalEditableSettings {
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
  email: 160,
  phone: 40,
  name: 80,
  city: 80,
  remarks: 1500,
  message: 3000,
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
export function sanitizeSettingsPatch(body: Record<string, unknown>): Partial<RentalEditableSettings> {
  const out: Partial<RentalEditableSettings> = {}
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
  if ('notify_email' in body) {
    const email = str(body.notify_email, LIMITS.email).toLowerCase()
    out.notify_email = email === '' || isValidEmail(email) ? email : ''
  }
  if ('contract_days' in body) out.contract_days = Math.max(1, wholeNumber(body.contract_days, 365) || 14)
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
    notify_email: typeof r.notify_email === 'string' ? r.notify_email : '',
    contract_days: Number(r.contract_days) > 0 ? Number(r.contract_days) : 14,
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


// ── Aanvragen (fase 2) ─────────────────────────────────────────────────────

export type RequestStatus = 'nieuw' | 'goedgekeurd' | 'contract_verstuurd' | 'bevestigd' | 'afgehandeld' | 'geweigerd' | 'ingetrokken'

export const REQUEST_STATUSES: RequestStatus[] = ['nieuw', 'goedgekeurd', 'contract_verstuurd', 'bevestigd', 'afgehandeld', 'geweigerd', 'ingetrokken']

/** Lopend = houdt de periode vast. */
export const ACTIVE_REQUEST_STATUSES: RequestStatus[] = ['nieuw', 'goedgekeurd', 'contract_verstuurd', 'bevestigd', 'afgehandeld']
export const CLOSED_REQUEST_STATUSES: RequestStatus[] = ['geweigerd', 'ingetrokken']

export const REQUEST_STATUS_LABEL: Record<RequestStatus, string> = {
  nieuw: 'Nieuw',
  goedgekeurd: 'Goedgekeurd',
  contract_verstuurd: 'Contract verstuurd',
  bevestigd: 'Bevestigd',
  afgehandeld: 'Afgehandeld',
  geweigerd: 'Geweigerd',
  ingetrokken: 'Ingetrokken',
}

/** Soorten groepen in het aanvraagformulier. Enkel jeugdbewegingen huren ons lokaal. */
export const GROUP_TYPES = [
  'Scouts en Gidsen Vlaanderen',
  'FOS Open Scouting',
  'Chiro',
  'KSA',
  'KLJ',
  'Jeugd Rode Kruis',
  'Andere jeugdbeweging',
] as const

export interface RequestPrice {
  price_pp_night: number
  min_persons: number
  nights: number
  persons: number
  charged_persons: number
  rent: number
  forfaits: { label: string; amount: number }[]
  total: number
  deposit: number
}

export interface RentalRequest {
  id: string
  reference: string
  period_id: string | null
  arrival: string
  departure: string
  status: RequestStatus
  group_name: string
  group_type: string
  group_city: string
  members: number
  leaders: number
  contact_first: string
  contact_last: string
  contact_email: string
  contact_phone: string
  campfire: boolean
  remarks: string
  price: RequestPrice
  huur_betaald: boolean
  waarborg_betaald: boolean
  note: string
  approved_at: string | null
  contract_sent_at: string | null
  confirmed_at: string | null
  closed_at: string | null
  created_at: string
  meter_readings: MeterReading[]
  extra_costs: ExtraCost[]
  deposit_settled: boolean
  settlement_sent_at: string | null
}

/** Kolommen voor het portaal (zonder de geheime statuscode). */
export const RENTAL_REQUEST_COLUMNS =
  'id, reference, period_id, arrival, departure, status, group_name, group_type, group_city, members, leaders, ' +
  'contact_first, contact_last, contact_email, contact_phone, campfire, remarks, price, huur_betaald, waarborg_betaald, ' +
  'note, approved_at, contract_sent_at, confirmed_at, closed_at, created_at, ' +
  'meter_readings, extra_costs, deposit_settled, settlement_sent_at'

function toPrice(raw: unknown): RequestPrice {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0)
  return {
    price_pp_night: num(r.price_pp_night),
    min_persons: num(r.min_persons),
    nights: num(r.nights),
    persons: num(r.persons),
    charged_persons: num(r.charged_persons),
    rent: num(r.rent),
    forfaits: Array.isArray(r.forfaits)
      ? r.forfaits.map(f => ({ label: String((f as Record<string, unknown>)?.label ?? ''), amount: num((f as Record<string, unknown>)?.amount) }))
      : [],
    total: num(r.total),
    deposit: num(r.deposit),
  }
}

export function toRentalRequest(row: Record<string, unknown>): RentalRequest {
  const s = (v: unknown) => (typeof v === 'string' ? v : '')
  const status = REQUEST_STATUSES.includes(row.status as RequestStatus) ? (row.status as RequestStatus) : 'nieuw'
  return {
    id: String(row.id),
    reference: s(row.reference),
    period_id: typeof row.period_id === 'string' ? row.period_id : null,
    arrival: String(row.arrival).slice(0, 10),
    departure: String(row.departure).slice(0, 10),
    status,
    group_name: s(row.group_name),
    group_type: s(row.group_type),
    group_city: s(row.group_city),
    members: Number(row.members) || 0,
    leaders: Number(row.leaders) || 0,
    contact_first: s(row.contact_first),
    contact_last: s(row.contact_last),
    contact_email: s(row.contact_email),
    contact_phone: s(row.contact_phone),
    campfire: row.campfire === true,
    remarks: s(row.remarks),
    price: toPrice(row.price),
    huur_betaald: row.huur_betaald === true,
    waarborg_betaald: row.waarborg_betaald === true,
    note: s(row.note),
    approved_at: typeof row.approved_at === 'string' ? row.approved_at : null,
    contract_sent_at: typeof row.contract_sent_at === 'string' ? row.contract_sent_at : null,
    confirmed_at: typeof row.confirmed_at === 'string' ? row.confirmed_at : null,
    closed_at: typeof row.closed_at === 'string' ? row.closed_at : null,
    created_at: s(row.created_at),
    meter_readings: sanitizeReadings(row.meter_readings),
    extra_costs: sanitizeCosts(row.extra_costs),
    deposit_settled: row.deposit_settled === true,
    settlement_sent_at: typeof row.settlement_sent_at === 'string' ? row.settlement_sent_at : null,
  }
}

export function isValidEmail(email: string): boolean {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)
}

export interface RequestInput {
  arrival: string
  departure: string
  group_name: string
  group_type: string
  group_city: string
  members: number
  leaders: number
  contact_first: string
  contact_last: string
  contact_email: string
  contact_phone: string
  campfire: boolean
  remarks: string
}

/**
 * Controleert een aanvraag tegen de periode en de instellingen. Zelfde regel in
 * het formulier (meteen feedback) en in de API (de echte controle).
 */
export function validateRequest(
  body: Record<string, unknown>,
  period: Pick<RentalPeriod, 'arrival' | 'departure' | 'whole_only' | 'min_nights'>,
  settings: Pick<RentalPublicSettings, 'max_persons'>,
): { error: string } | { value: RequestInput } {
  const arrival = period.whole_only ? period.arrival : body.arrival
  const departure = period.whole_only ? period.departure : body.departure
  if (!isDateStr(arrival) || !isDateStr(departure)) return { error: 'Kies je aankomst- en vertrekdatum.' }
  if (arrival < period.arrival || departure > period.departure) return { error: 'Kies data binnen de vrije periode.' }
  const nights = nightsBetween(arrival, departure)
  if (nights < 1) return { error: 'De vertrekdatum moet na de aankomstdatum liggen.' }
  if (!period.whole_only && nights < period.min_nights) return { error: `Voor deze periode is het minimum ${nightsLabel(period.min_nights)}.` }

  const group_name = str(body.group_name, LIMITS.groupName)
  if (!group_name) return { error: 'Vul de naam van je groep in.' }
  const group_type = str(body.group_type, LIMITS.label)
  if (!(GROUP_TYPES as readonly string[]).includes(group_type)) return { error: 'Kies het soort jeugdbeweging.' }
  const group_city = str(body.group_city, LIMITS.city)
  if (!group_city) return { error: 'Vul de gemeente van je groep in.' }

  const members = wholeNumber(body.members, LIMITS.maxPersons)
  const leaders = wholeNumber(body.leaders, LIMITS.maxPersons)
  if (members + leaders < 1) return { error: 'Vul het aantal leden en leiding in.' }
  if (settings.max_persons > 0 && members + leaders > settings.max_persons) {
    return { error: `Het lokaal is voor maximaal ${settings.max_persons} personen.` }
  }

  const contact_first = str(body.contact_first, LIMITS.name)
  const contact_last = str(body.contact_last, LIMITS.name)
  if (!contact_first || !contact_last) return { error: 'Vul de voornaam en naam van de contactpersoon in.' }
  const contact_email = str(body.contact_email, LIMITS.email).toLowerCase()
  if (!isValidEmail(contact_email)) return { error: 'Vul een geldig e-mailadres in.' }
  const contact_phone = str(body.contact_phone, LIMITS.phone)
  if (contact_phone.replace(/[^0-9]/g, '').length < 8) return { error: 'Vul een geldig gsm-nummer in.' }

  if (body.accept_reglement !== true) return { error: 'Bevestig dat je het huishoudelijk reglement gelezen hebt.' }
  if (body.accept_privacy !== true) return { error: 'Bevestig dat je de privacyverklaring gelezen hebt.' }

  return {
    value: {
      arrival, departure, group_name, group_type, group_city, members, leaders,
      contact_first, contact_last, contact_email, contact_phone,
      campfire: body.campfire === true,
      remarks: str(body.remarks, LIMITS.remarks),
    },
  }
}

/** Vaste prijskopie voor een aanvraag. */
export function requestPrice(settings: Pick<RentalPublicSettings, 'price_pp_night' | 'min_persons' | 'forfaits' | 'deposit'>, persons: number, nights: number): RequestPrice {
  const est = estimatePrice(settings, persons, nights)
  return {
    price_pp_night: settings.price_pp_night,
    min_persons: settings.min_persons,
    nights: est.nights,
    persons: est.persons,
    charged_persons: est.chargedPersons,
    rent: est.rent,
    forfaits: est.forfaits,
    total: est.total,
    deposit: est.deposit,
  }
}

/** "12 maart 2027, 14:05" in Belgische tijd. */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleString('nl-BE', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Brussels' })
}


// ── Afrekening van de waarborg (fase 3) ────────────────────────────────────

/** Meterstand met een vaste kopie van het tarief. start/end = null zolang niet ingevuld. */
export interface MeterReading {
  id: string
  label: string
  unit: string
  price: number
  start: number | null
  end: number | null
}

/** Schade of andere kosten, afgetrokken van de waarborg. */
export interface ExtraCost {
  id: string
  label: string
  amount: number
}

/** Meterstand: leeg = null, anders een getal ≥ 0 (komma mag). */
function reading(value: unknown): number | null {
  if (value === null || value === undefined) return null
  const raw = typeof value === 'number' ? value : String(value).trim().replace(',', '.')
  if (raw === '') return null
  const n = Number(raw)
  if (!Number.isFinite(n) || n < 0 || n > 1e9) return null
  return Math.round(n * 1000) / 1000
}

export function sanitizeReadings(raw: unknown): MeterReading[] {
  if (!Array.isArray(raw)) return []
  return raw.slice(0, LIMITS.maxItems).flatMap(item => {
    if (!item || typeof item !== 'object') return []
    const r = item as Record<string, unknown>
    const label = str(r.label, LIMITS.label)
    if (!label) return []
    const price = typeof r.price === 'number' ? r.price : Number(String(r.price ?? '').replace(',', '.'))
    return [{
      id: str(r.id, 40) || newId('mr'),
      label,
      unit: str(r.unit, LIMITS.unit),
      price: Number.isFinite(price) && price >= 0 ? Math.round(price * 10000) / 10000 : 0,
      start: reading(r.start),
      end: reading(r.end),
    }]
  })
}

export function sanitizeCosts(raw: unknown): ExtraCost[] {
  if (!Array.isArray(raw)) return []
  return raw.slice(0, LIMITS.maxItems).flatMap(item => {
    if (!item || typeof item !== 'object') return []
    const r = item as Record<string, unknown>
    const label = str(r.label, LIMITS.label)
    const value = amount(r.amount)
    if (!label && !value) return []
    return [{ id: str(r.id, 40) || newId('xc'), label: label || 'Kosten', amount: value }]
  })
}

/** Lege meterstanden voor de tarieven van nu (de prijs wordt vastgezet). */
export function readingsFromRates(rates: EgwRate[]): MeterReading[] {
  return rates.map(r => ({ id: r.id, label: r.label, unit: r.unit, price: r.price, start: null, end: null }))
}

export interface SettlementLine {
  label: string
  unit: string
  price: number
  start: number | null
  end: number | null
  used: number
  amount: number
  /** Beide standen ingevuld en eind ≥ begin. */
  complete: boolean
}

export interface Settlement {
  lines: SettlementLine[]
  egw: number
  costs: ExtraCost[]
  extra: number
  deposit: number
  /** Waarborg − EGW − kosten. Positief = terug te storten, negatief = nog te betalen. */
  balance: number
  /** Alle meterstanden zijn ingevuld en kloppen. */
  complete: boolean
}

export function computeSettlement(r: Pick<RentalRequest, 'meter_readings' | 'extra_costs' | 'price'>): Settlement {
  const lines = r.meter_readings.map(m => {
    const complete = m.start !== null && m.end !== null && m.end >= m.start
    const used = complete ? Math.round(((m.end as number) - (m.start as number)) * 1000) / 1000 : 0
    return { label: m.label, unit: m.unit, price: m.price, start: m.start, end: m.end, used, amount: roundCents(used * m.price), complete }
  })
  const egw = roundCents(lines.reduce((s, l) => s + l.amount, 0))
  const extra = roundCents(r.extra_costs.reduce((s, c) => s + c.amount, 0))
  const deposit = r.price.deposit || 0
  return {
    lines,
    egw,
    costs: r.extra_costs,
    extra,
    deposit,
    balance: roundCents(deposit - egw - extra),
    complete: lines.every(l => l.complete),
  }
}

/** "1.234,5" voor meterstanden en verbruik. */
export function formatNumber(n: number | null): string {
  if (n === null) return ''
  return new Intl.NumberFormat('nl-BE', { maximumFractionDigits: 3 }).format(n)
}
