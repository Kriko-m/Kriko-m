import { requirePortalPage } from '@/lib/auth'
import { getSettingsFields } from '@/lib/portal-settings'
import PortaalInstellingenClient from './PortaalInstellingenClient'
import type { Settings } from '@/lib/types'

export const metadata = { title: 'Portaalinstellingen' }

export default async function PortaalInstellingenPage() {
  const { role } = await requirePortalPage('groepsleiding')

  // Enkel de velden die op deze pagina bewerkt worden.
  const settings = await getSettingsFields([
    'home_title',
    'home_subtitle',
    'home_title_leiding',
    'home_subtitle_leiding',
    'home_title_groepsleiding',
    'home_subtitle_groepsleiding',
    'home_leiding_foto',
    'portal_login_foto',
    'webshop_email',
  ])

  return <PortaalInstellingenClient initialSettings={(settings ?? {}) as Settings} role={role} />
}
