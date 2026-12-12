import { unstable_cache } from 'next/cache'
import { createAdminClient } from './supabase'
import { sendPeriodFreed } from './verhuur-email'
import {
  RENTAL_PERIOD_COLUMNS,
  RENTAL_REQUEST_COLUMNS,
  toRentalRequest,
  type RentalRequest,
  RENTAL_PUBLIC_SETTINGS_COLUMNS,
  toRentalPeriod,
  toRentalSettings,
  type PublicRentalPeriod,
  type RentalPeriod,
  type RentalPublicSettings,
  type RentalSettings,
} from './verhuur'

// ALLEEN server-side. Lezen van de verhuurtabellen (zie lib/verhuur.ts voor de types).

export interface PublicVerhuur {
  settings: RentalPublicSettings
  periods: PublicRentalPeriod[]
}

/**
 * Publieke verhuurdata: tarieven + alle zichtbare periodes (geen concept, geen
 * groepsnaam of notitie). null als de tabellen (nog) niet bestaan: de pagina
 * toont dan gewoon geen beschikbaarheid. Elke wijziging in het portaal roept
 * revalidateTag('verhuur', { expire: 0 }) op.
 */
export const getPublicVerhuur = unstable_cache(
  async (): Promise<PublicVerhuur | null> => {
    if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return null
    try {
      const admin = createAdminClient()
      const [settingsRes, periodsRes] = await Promise.all([
        admin.from('rental_settings').select(RENTAL_PUBLIC_SETTINGS_COLUMNS).eq('id', 1).maybeSingle(),
        admin
          .from('rental_periods')
          .select('id, arrival, departure, whole_only, min_nights, status')
          .neq('status', 'concept')
          .order('arrival', { ascending: true }),
      ])
      if (settingsRes.error || periodsRes.error) {
        console.error('getPublicVerhuur:', settingsRes.error?.message ?? periodsRes.error?.message)
        return null
      }
      const { ics_token: _secret, ...settings } = toRentalSettings(settingsRes.data as Record<string, unknown> | null)
      void _secret
      const periods = (periodsRes.data ?? []).map(row => {
        const p = toRentalPeriod(row as Record<string, unknown>)
        return {
          id: p.id,
          arrival: p.arrival,
          departure: p.departure,
          whole_only: p.whole_only,
          min_nights: p.min_nights,
          status: p.status as PublicRentalPeriod['status'],
        }
      })
      return { settings, periods }
    } catch (err) {
      console.error('getPublicVerhuur exception:', err)
      return null
    }
  },
  ['verhuur-public-cache'],
  { revalidate: 86400, tags: ['verhuur'] }
)

/** Alle periodes voor het portaal (ongecachet). Gooit als de tabel niet bestaat. */
export async function fetchAllPeriods(): Promise<RentalPeriod[]> {
  const { data, error } = await createAdminClient()
    .from('rental_periods')
    .select(RENTAL_PERIOD_COLUMNS)
    .order('arrival', { ascending: true })
  if (error) throw new Error(error.message)
  return (data ?? []).map(row => toRentalPeriod(row as Record<string, unknown>))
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
 * Een periode is weer vrij: mail iedereen die wachtte (allemaal tegelijk) en
 * wis de lijst. Fouten worden gelogd, nooit gegooid: vrijgeven mag niet mislukken
 * door een mail.
 */
export async function notifyWatchers(periodId: string, arrival: string, departure: string): Promise<number> {
  try {
    const admin = createAdminClient()
    const { data, error } = await admin.from('rental_watchers').select('id, email').eq('period_id', periodId)
    if (error || !data?.length) return 0
    const replyTo = await getVerhuurNotifyEmail()
    await sendPeriodFreed(data.map(w => String(w.email)), arrival, departure, replyTo)
    await admin.from('rental_watchers').delete().in('id', data.map(w => w.id))
    return data.length
  } catch (err) {
    console.error('Wachtenden verwittigen mislukt:', err)
    return 0
  }
}

/** Lopende aanvraag die een periode vasthoudt, of null. */
export async function activeRequestForPeriod(periodId: string): Promise<{ id: string; reference: string } | null> {
  const { data } = await createAdminClient()
    .from('rental_requests')
    .select('id, reference')
    .eq('period_id', periodId)
    .in('status', ['nieuw', 'goedgekeurd', 'contract_verstuurd', 'bevestigd', 'afgehandeld'])
    .maybeSingle()
  return data ? { id: String(data.id), reference: String(data.reference) } : null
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
