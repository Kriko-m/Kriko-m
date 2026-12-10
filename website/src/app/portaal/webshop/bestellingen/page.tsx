import { createAdminClient } from '@/lib/supabase'
import { requirePortalPage } from '@/lib/auth'
import { getSettingsFields, WEBSHOP_SETTINGS_FIELDS } from '@/lib/portal-settings'
import WebshopPageClient from '../WebshopPageClient'
import type { Settings } from '@/lib/types'

export const metadata = { title: 'Bestellingen' }

export default async function WebshopBestellingenPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status } = await searchParams
  const { role } = await requirePortalPage('webshop')

  // Enkel de webshop-velden: geen ICS-tokens of andere instellingen naar de client.
  const [settings, extraRes] = await Promise.all([
    getSettingsFields(WEBSHOP_SETTINGS_FIELDS),
    createAdminClient().from('orders').select('*').order('created_at', { ascending: false }),
  ])

  return (
    <WebshopPageClient
      initialSettings={(settings ?? {}) as Settings}
      role={role}
      activeTab="bestellingen"
      initialOrders={extraRes.data ?? []}
      initialStatus={status}
    />
  )
}
