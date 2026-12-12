import { unstable_cache } from 'next/cache'
import { createAdminClient } from './supabase'
import { sendPeriodFreed } from './verhuur-email'
import { todayInBrussels } from './evenementen'
import {
  ACTIVE_REQUEST_STATUSES,
  RENTAL_REQUEST_COLUMNS,
  addDays,
  nightsOf,
  toRentalRequest,
  type DateRange,
  type PublicAvailability,
  type RentalRequest,
  RENTAL_PUBLIC_SETTINGS_COLUMNS,
  toRentalSettings,
  type RentalPublicSettings,
  type RentalSettings,
} from './verhuur'

// ALLEEN server-side. Lezen van de verhuurtabellen (zie lib/verhuur.ts voor de types).

export interface PublicVerhuur extends PublicAvailability {
  settings: RentalPublicSettings
}

/** Aanvragen die nog niet bevestigd zijn: hun nachten staan publiek "in optie". */
const OPTION_STATUSES = ['nieuw', 'goedgekeurd', 'contract_verstuurd']

/**
 * Publieke verhuurdata: tarieven, de vrije nachten en de nachten in optie (zonder
 * namen; bezet is gewoon niet vrij). Enkel vanaf gisteren: de pagina filtert zelf
 * nog op vandaag. null als de tabellen (nog) niet bestaan: de pagina toont dan
 * gewoon geen beschikbaarheid. Elke wijziging in het portaal roept
 * revalidateTag('verhuur', { expire: 0 }) op.
 */
export const getPublicVerhuur = unstable_cache(
  async (): Promise<PublicVerhuur | null> => {
    if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return null
    try {
      const from = addDays(todayInBrussels(), -1)
      const admin = createAdminClient()
      const [settingsRes, nightsRes, requestsRes] = await Promise.all([
        admin.from('rental_settings').select(RENTAL_PUBLIC_SETTINGS_COLUMNS).eq('id', 1).maybeSingle(),
        admin.from('rental_open_nights').select('night').gte('night', from).order('night', { ascending: true }),
        admin
          .from('rental_requests')
          .select('arrival, departure, status')
          .in('status', ACTIVE_REQUEST_STATUSES)
          .gt('departure', from),
      ])
      const failed = settingsRes.error ?? nightsRes.error ?? requestsRes.error
      if (failed) {
        console.error('getPublicVerhuur:', failed.message)
        return null
      }
      const { ics_token: _secret, ...settings } = toRentalSettings(settingsRes.data as Record<string, unknown> | null)
      void _secret
      const held = new Set<string>()
      const options: DateRange[] = []
      for (const row of requestsRes.data ?? []) {
        const range = { arrival: String(row.arrival).slice(0, 10), departure: String(row.departure).slice(0, 10) }
        for (const n of nightsOf(range.arrival, range.departure)) held.add(n)
        if (OPTION_STATUSES.includes(String(row.status))) options.push(range)
      }
      options.sort((a, b) => a.arrival.localeCompare(b.arrival))
      const free_nights = (nightsRes.data ?? []).map(r => String(r.night).slice(0, 10)).filter(n => !held.has(n))
      return { settings, free_nights, options }
    } catch (err) {
      console.error('getPublicVerhuur exception:', err)
      return null
    }
  },
  ['verhuur-public-cache-v2'],
  { revalidate: 86400, tags: ['verhuur'] }
)

/** Alle open nachten vanaf `from` voor het portaal (ongecachet). Gooit als de tabel niet bestaat. */
export async function fetchOpenNights(from: string): Promise<string[]> {
  const out: string[] = []
  // PostgREST geeft hoogstens 1000 rijen per keer: in stukken ophalen.
  for (let page = 0; page < 20; page++) {
    const { data, error } = await createAdminClient()
      .from('rental_open_nights')
      .select('night')
      .gte('night', from)
      .order('night', { ascending: true })
      .range(page * 1000, page * 1000 + 999)
    if (error) throw new Error(error.message)
    out.push(...(data ?? []).map(r => String(r.night).slice(0, 10)))
    if (!data || data.length < 1000) break
  }
  return out
}

/** Volledige instellingen voor het portaal, inclusief het geheime ICS-token (ongecachet). */
export async function fetchRentalSettings(): Promise<RentalSettings> {
  const { data, error } = await createAdminClient().from('rental_settings').select('*').eq('id', 1).maybeSingle()
  if (error) throw new Error(error.message)
  return toRentalSettings(data as Record<string, unknown> | null)
}

/** Geheim token van de private verhuur-feed (ongecachet — beveiligingswaarde). */
export async function getVerhuurIcsToken(): Promise<string> {
  try {
    const { data } = await createAdminClient().from('rental_settings').select('ics_token').eq('id', 1).maybeSingle()
    return (data?.ics_token as string) ?? ''
  } catch (err) {
    console.error('getVerhuurIcsToken exception:', err)
    return ''
  }
}

/** Alle aanvragen voor het portaal, nieuwste periode eerst (ongecachet). Gooit als de tabel niet bestaat. */
export async function fetchAllRequests(): Promise<RentalRequest[]> {
  const { data, error } = await createAdminClient()
    .from('rental_requests')
    .select(RENTAL_REQUEST_COLUMNS)
    .order('arrival', { ascending: true })
  if (error) throw new Error(error.message)
  return (data ?? []).map(row => toRentalRequest(row as unknown as Record<string, unknown>))
}

/** Wie meldingen van aanvragen krijgt: instelling verhuur, anders het verhuuradres van de site. */
export async function getVerhuurNotifyEmail(): Promise<string> {
  const admin = createAdminClient()
  const [rs, st] = await Promise.all([
    admin.from('rental_settings').select('notify_email').eq('id', 1).maybeSingle(),
    admin.from('settings').select('verhuur_email').eq('id', 1).maybeSingle(),
  ])
  const own = typeof rs.data?.notify_email === 'string' ? rs.data.notify_email.trim() : ''
  const site = typeof st.data?.verhuur_email === 'string' ? st.data.verhuur_email.trim() : ''
  return own || site || 'verhuur@kriko-m.be'
}

/**
 * Een verblijf is weer vrij (aanvraag geweigerd of ingetrokken): mail iedereen die
 * op (een deel van) die nachten wachtte, allemaal tegelijk, en wis hen van de
 * lijst. Fouten worden gelogd, nooit gegooid: vrijgeven mag niet mislukken door
 * een mail.
 */
export async function notifyWatchers(arrival: string, departure: string): Promise<number> {
  try {
    const admin = createAdminClient()
    const { data, error } = await admin
      .from('rental_watchers')
      .select('id, email')
      .lt('arrival', departure)
      .gt('departure', arrival)
    if (error || !data?.length) return 0
    const replyTo = await getVerhuurNotifyEmail()
    await sendPeriodFreed([...new Set(data.map(w => String(w.email)))], arrival, departure, replyTo)
    await admin.from('rental_watchers').delete().in('id', data.map(w => w.id))
    return data.length
  } catch (err) {
    console.error('Wachtenden verwittigen mislukt:', err)
    return 0
  }
}

/** Dezelfde kalenderdag n maanden eerder ('YYYY-MM-DD'). */
function monthsBefore(day: string, months: number): string {
  const [y, m, d] = day.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1 - months, Math.min(d, 28)))
  return date.toISOString().slice(0, 10)
}

/**
 * Privacy-opkuis (zie de privacyverklaring), zonder geplande taak: draait telkens
 * het portaal Verhuur geopend wordt.
 *  - geweigerde/ingetrokken aanvragen: verwijderd 3 maanden na de periode;
 *  - afgehandelde verhuringen: contactgegevens gewist 2 jaar na het verblijf (bedragen blijven).
 * Fouten worden gelogd, nooit gegooid.
 */
export async function cleanupOldRequests(today: string): Promise<void> {
  try {
    const admin = createAdminClient()
    // Twee onafhankelijke opkuisstappen (andere statussen): tegelijk uitvoeren.
    await Promise.all([
      admin
        .from('rental_requests')
        .delete()
        .in('status', ['geweigerd', 'ingetrokken'])
        .lt('departure', monthsBefore(today, 3)),
      admin
        .from('rental_requests')
        .update({ contact_first: '', contact_last: '', contact_email: '', contact_phone: '', remarks: '', note: '' })
        .eq('status', 'afgehandeld')
        .lt('departure', monthsBefore(today, 24))
        .neq('contact_email', ''),
    ])
  } catch (err) {
    console.error('Verhuur privacy-opkuis mislukt:', err)
  }
}
