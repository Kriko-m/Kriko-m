import { requirePortalPage } from '@/lib/auth'
import { getSettingsFields } from '@/lib/portal-settings'
import PortaalInstellingenClient from './PortaalInstellingenClient'
import type { Settings } from '@/lib/types'

export const metadata = { title: 'Portaalinstellingen' }

export default async function PortaalInstellingenPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams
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
    // Website-gegevens (blok "Website-gegevens" in PortaalInstellingenClient). Die worden
    // bij elke opslag meegestuurd: ontbreken ze hier, dan zou opslaan ze leegmaken.
    'contact_email',
    'contact_address',
    'verhuur_email',
    'reg_fee_first',
    'groepsadmin_inschrijf_url',
    'kampas_url',
    'facebook_url',
    'instagram_url',
    'kbo_number',
  ])

  return <PortaalInstellingenClient initialSettings={(settings ?? {}) as Settings} role={role} initialTab={tab} />
}
