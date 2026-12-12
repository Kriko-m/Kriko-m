import type { Metadata } from 'next'
import PortaalLayoutClient from './PortaalLayoutClient'
import { getVerifiedUser, isPortalRole, roleOf } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase'
import './portaal.css'

export const metadata: Metadata = {
  title: {
    default: 'Leidingsportaal | Kriko-M',
    template: '%s — Leidingsportaal | Kriko-M',
  },
  robots: { index: false, follow: false },
}

// Bestellingen die nog afgehandeld moeten worden (teller naast "Bestellingen" in het menu).
const OPEN_ORDER_STATUSES = ['niet_betaald', 'betaald', 'pending', 'waiting_approval', 'paid']

async function countOpenOrders(): Promise<number> {
  try {
    const { count } = await createAdminClient()
      .from('orders')
      .select('id', { count: 'exact', head: true })
      .in('status', OPEN_ORDER_STATUSES)
    return count ?? 0
  } catch {
    return 0
  }
}

export default async function PortaalLayout({ children }: { children: React.ReactNode }) {
  // De teller tegelijk met de gebruikerscontrole starten (Supabase staat niet naast de
  // server: elke vraag na elkaar kost een rondreis). Enkel gebruikt bij webshoprechten.
  const openOrdersPromise = countOpenOrders()
  const user = await getVerifiedUser()
  const role = roleOf(user)
  const isLoggedIn = Boolean(user) && isPortalRole(role)

  const naam = isLoggedIn
    ? ((user?.user_metadata?.naam as string) || user?.email?.split('@')[0] || 'gebruiker')
    : ''

  const seesWebshop = role === 'webshop' || role === 'groepsleiding' || role === 'admin'
  const openOrders = isLoggedIn && seesWebshop ? await openOrdersPromise : 0

  return (
    <PortaalLayoutClient naam={naam} role={isLoggedIn ? role : ''} openOrders={openOrders}>
      {children}
    </PortaalLayoutClient>
  )
}
