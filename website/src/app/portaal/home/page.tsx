import { createAdminClient } from '@/lib/supabase'
import { requirePortalPage } from '@/lib/auth'
import { getSettingsFields } from '@/lib/portal-settings'
import LeidingPanel from '../leiding/LeidingPanel'
import type { Settings } from '@/lib/types'

export const metadata = { title: 'Overzicht' }

async function countUnapprovedEchos(): Promise<number> {
  try {
    const { count } = await createAdminClient()
      .from('echos')
      .select('id', { count: 'exact', head: true })
      .eq('approved', false)
    return count ?? 0
  } catch (err) {
    console.error('Error counting unapproved echos:', err)
    return 0
  }
}

export default async function HomePage() {
  const { isGroepsleiding, naam } = await requirePortalPage('leiding')

  const [settings, unapprovedEchosCount] = await Promise.all([
    // Enkel de welkomstteksten: geen tokens of andere instellingen naar de client.
    getSettingsFields([
      'home_title_leiding',
      'home_subtitle_leiding',
      'home_title_groepsleiding',
      'home_subtitle_groepsleiding',
    ]),
    isGroepsleiding ? countUnapprovedEchos() : Promise.resolve(0),
  ])

  return (
    <LeidingPanel
      isGroepsleiding={isGroepsleiding}
      naam={naam}
      settings={settings as Settings | null}
      unapprovedEchosCount={unapprovedEchosCount}
    />
  )
}
