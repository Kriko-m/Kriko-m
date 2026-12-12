import { unstable_cache } from 'next/cache'
import { createAdminClient } from './supabase'
import {
  RENTAL_PERIOD_COLUMNS,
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
