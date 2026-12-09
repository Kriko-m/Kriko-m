import { createAdminClient } from '@/lib/supabase'
import { requirePortalPage } from '@/lib/auth'
import { getSettingsFields, WEBSHOP_SETTINGS_FIELDS } from '@/lib/portal-settings'
import WebshopPageClient from '../WebshopPageClient'
import type { Settings } from '@/lib/types'

export const metadata = { title: 'Voorraad' }

export default async function WebshopStockPage() {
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
      activeTab="stock"
      initialShopProducts={extraRes.data ?? []}
    />
  )
}
