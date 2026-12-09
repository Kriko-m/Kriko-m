import { createAdminClient } from '@/lib/supabase'
import { requirePortalPage } from '@/lib/auth'
import { getSettingsFields, WEBSHOP_SETTINGS_FIELDS } from '@/lib/portal-settings'
import WebshopPageClient from '../WebshopPageClient'
import type { Settings } from '@/lib/types'

export const metadata = { title: 'Artikelen' }

export default async function WebshopArtikelenPage() {
  const { role } = await requirePortalPage('webshop')

  // Enkel de webshop-velden: geen ICS-tokens of andere instellingen naar de client.
  const [settings, extraRes] = await Promise.all([
    getSettingsFields(WEBSHOP_SETTINGS_FIELDS),
    createAdminClient().from('shop_products').select('*').order('sort_order', { ascending: true }),
  ])

  return (
    <WebshopPageClient
      initialSettings={(settings ?? {}) as Settings}
      role={role}
      activeTab="artikelen"
      initialShopProducts={extraRes.data ?? []}
    />
  )
}
