import type { Metadata } from 'next'
import PortaalLayoutClient from './PortaalLayoutClient'
import type { Settings } from '@/lib/types'
import { getVerifiedUser, isPortalRole, roleOf } from '@/lib/auth'
import { getSettingsFields } from '@/lib/portal-settings'

export const metadata: Metadata = {
  title: {
    default: 'Leidingsportaal | Kriko-M',
    template: '%s — Leidingsportaal | Kriko-M',
  },
  robots: { index: false, follow: false },
}

export default async function PortaalLayout({ children }: { children: React.ReactNode }) {
  const user = await getVerifiedUser()
  const role = roleOf(user)
  const isLoggedIn = Boolean(user) && isPortalRole(role)

  const naam = isLoggedIn
    ? ((user?.user_metadata?.naam as string) || user?.email?.split('@')[0] || 'gebruiker')
    : ''

  // Enkel voor ingelogde leiding, en enkel het veld dat de layout nodig heeft.
  // Anonieme bezoekers (loginpagina) krijgen niets uit de settings mee.
  const layoutSettings = isLoggedIn ? await getSettingsFields(['home_leiding_foto']) : null

  return (
    <PortaalLayoutClient
      naam={naam}
      role={isLoggedIn ? role : ''}
      settings={layoutSettings as Settings | null}
    >
      {children}
    </PortaalLayoutClient>
  )
}
