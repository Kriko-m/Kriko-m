import { createAdminClient } from '@/lib/supabase'
import { requirePortalPage } from '@/lib/auth'
import DocumentenClient from './DocumentenClient'
import type { PortalResource } from '@/lib/portal-resources'

export const metadata = { title: 'Documenten & links' }

export default async function DocumentenPage() {
  const { isGroepsleiding } = await requirePortalPage('leiding')

  let resources: PortalResource[] = []
  try {
    const admin = createAdminClient()
    const { data, error: dbError } = await admin
      .from('portal_resources')
      .select('*')
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true })

    // Geen automatische "seed" meer bij een lege tabel: een lege lijst is gewoon leeg.
    if (!dbError && data) {
      resources = data as PortalResource[]
    }
  } catch (err) {
    console.error('Error loading resources in server component:', err)
  }

  const filteredResources = isGroepsleiding
    ? resources
    : resources.filter(item => (item.category || '').toLowerCase() !== 'groeps')

  return (
    <DocumentenClient
      initialResources={filteredResources}
      isGroepsleiding={isGroepsleiding}
    />
  )
}
