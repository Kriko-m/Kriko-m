import { requirePortalPage } from '@/lib/auth'
import { getSettingsFields } from '@/lib/portal-settings'
import LeidingbeheerClient from './LeidingbeheerClient'
import type { Settings } from '@/lib/types'

export const metadata = { title: 'Leidingbeheer' }

export default async function LeidingbeheerPage() {
  await requirePortalPage('groepsleiding')

  // Enkel de takken (leiding + foto's); geen tokens of andere instellingen.
  const settings = await getSettingsFields(['takken'])

  return <LeidingbeheerClient initialSettings={(settings ?? { takken: {} }) as Settings} />
}
