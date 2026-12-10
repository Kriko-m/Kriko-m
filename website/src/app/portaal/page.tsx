import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getVerifiedUser, isPortalRole, portalHomeFor, roleOf } from '@/lib/auth'
import { getSettingsFields } from '@/lib/portal-settings'
import PortaalLoginClient from './PortaalLoginClient'

// 'absolute': het template van portaal/layout.tsx geldt niet voor de pagina in hetzelfde segment.
export const metadata: Metadata = { title: { absolute: 'Inloggen — Leidingsportaal | Kriko-M' } }

const DEFAULT_LOGIN_BG = '/images/hero-nieuw.webp'

export default async function PortaalLoginPage() {
  // Al ingelogd? Meteen (server-side, geverifieerd) naar de startpagina van de rol.
  const user = await getVerifiedUser()
  const role = roleOf(user)
  if (user && isPortalRole(role)) redirect(portalHomeFor(role))

  // Enkel de login-achtergrond: niets anders uit de settings gaat naar anonieme bezoekers.
  const settings = await getSettingsFields(['portal_login_foto'])
  const loginBgUrl = settings?.portal_login_foto || DEFAULT_LOGIN_BG

  return <PortaalLoginClient loginBgUrl={loginBgUrl} />
}
