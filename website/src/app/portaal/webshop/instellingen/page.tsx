import { requirePortalPage } from '@/lib/auth'
import { getSettingsFields, WEBSHOP_SETTINGS_FIELDS } from '@/lib/portal-settings'
import WebshopPageClient from '../WebshopPageClient'
import type { Settings } from '@/lib/types'

export const metadata = { title: 'Webshop-instellingen' }

export default async function WebshopInstellingenPage() {
  const { role } = await requirePortalPage('webshop')

  // Enkel de webshop-velden: geen ICS-tokens of andere instellingen naar de client.
  const settings = await getSettingsFields(WEBSHOP_SETTINGS_FIELDS)

  return (
    <WebshopPageClient
      initialSettings={(settings ?? {}) as Settings}
      role={role}
      activeTab="instellingen"
    />
  )
}
