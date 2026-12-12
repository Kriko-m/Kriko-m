import { requirePortalPage } from '@/lib/auth'
import { fetchAllPeriods, fetchRentalSettings } from '@/lib/verhuur-db'
import { toRentalSettings, type RentalPeriod, type RentalSettings } from '@/lib/verhuur'
import VerhuurClient from './VerhuurClient'

export const metadata = { title: 'Verhuur' }

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://www.kriko-m.be'

export default async function VerhuurPortaalPage() {
  await requirePortalPage('verhuur')

  let periods: RentalPeriod[] = []
  let settings: RentalSettings = toRentalSettings(null)
  let setupError = ''
  try {
    ;[periods, settings] = await Promise.all([fetchAllPeriods(), fetchRentalSettings()])
  } catch (err) {
    console.error('Verhuur laden mislukt:', err)
    setupError = 'De tabellen voor de verhuur bestaan nog niet. Draai eerst de migratie supabase/migrations/20261212b_verhuur.sql in Supabase.'
  }

  return <VerhuurClient initialPeriods={periods} initialSettings={settings} siteUrl={SITE_URL} setupError={setupError} />
}
