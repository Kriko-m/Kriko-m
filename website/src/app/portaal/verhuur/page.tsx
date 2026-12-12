import { requirePortalPage } from '@/lib/auth'
import { cleanupOldRequests, fetchAllRequests, fetchRentalSettings } from '@/lib/verhuur-db'
import { todayInBrussels } from '@/lib/evenementen'
import { toRentalSettings, type RentalRequest, type RentalSettings } from '@/lib/verhuur'
import VerhuurClient, { type VerhuurTab } from './VerhuurClient'

export const metadata = { title: 'Verhuur' }

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://www.kriko-m.be'

const TABS: VerhuurTab[] = ['aanvragen', 'tarieven']

export default async function VerhuurPortaalPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  await requirePortalPage('verhuur')
  const { tab } = await searchParams

  let requests: RentalRequest[] = []
  let settings: RentalSettings = toRentalSettings(null)
  let setupError = ''
  // Alles tegelijk: elke vraag na elkaar kost een rondreis naar Supabase. De privacy-opkuis
  // loopt vóór het ophalen van de aanvragen, zodat opgekuiste aanvragen niet meer verschijnen.
  const [baseRes, requestsRes] = await Promise.allSettled([
    fetchRentalSettings(),
    cleanupOldRequests(todayInBrussels()).then(fetchAllRequests),
  ])
  if (baseRes.status === 'fulfilled') {
    settings = baseRes.value
  } else {
    console.error('Verhuur laden mislukt:', baseRes.reason)
    setupError = 'De tabellen voor de verhuur bestaan nog niet. Draai eerst de migratie supabase/migrations/20261212b_verhuur.sql in Supabase.'
  }
  if (!setupError) {
    if (requestsRes.status === 'fulfilled') {
      requests = requestsRes.value
    } else {
      console.error('Verhuuraanvragen laden mislukt:', requestsRes.reason)
      setupError = 'De tabel voor de aanvragen bestaat nog niet. Draai eerst de migraties supabase/migrations/20261212c_verhuur_aanvragen.sql en 20261212d_verhuur_afrekening.sql in Supabase.'
    }
  }
  const initialTab: VerhuurTab = TABS.includes(tab as VerhuurTab) ? (tab as VerhuurTab) : 'aanvragen'

  return <VerhuurClient initialRequests={requests} initialSettings={settings} initialTab={initialTab} siteUrl={SITE_URL} setupError={setupError} />
}
