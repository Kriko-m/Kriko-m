import { cache } from 'react'
import { redirect } from 'next/navigation'
import type { User } from '@supabase/supabase-js'
import { createServerSupabaseClient } from '@/lib/supabase'

// Gecentraliseerde rolcontroles voor server-side gebruik (API routes &
// server components). Het portaal is leiding-only: er zijn 3 gedeelde accounts
// (leiding / groepsleiding / webshop). De rol staat in app_metadata.role, dat
// alleen de service role kan wijzigen.
//
// Gebruik ALTIJD getUser() (verifieert de JWT bij Supabase), nooit getSession()
// voor autorisatie: de sessie komt ongecontroleerd uit de cookie.

const LEIDING_ROLES = new Set(['admin', 'groepsleiding', 'leiding', 'webshop'])
const TAKLEIDING_ROLES = new Set(['admin', 'groepsleiding', 'leiding'])
const GROEPSLEIDING_ROLES = new Set(['admin', 'groepsleiding'])
const WEBSHOP_ROLES = new Set(['admin', 'groepsleiding', 'webshop'])

export function roleOf(user: User | null | undefined): string {
  const role = user?.app_metadata?.role
  return typeof role === 'string' ? role : ''
}

export function isGroepsleidingRole(role: string): boolean {
  return GROEPSLEIDING_ROLES.has(role)
}

export function isPortalRole(role: string): boolean {
  return LEIDING_ROLES.has(role)
}

// Startpagina van het portaal per rol.
export function portalHomeFor(role: string): string {
  return role === 'webshop' ? '/portaal/webshop/bestellingen' : '/portaal/home'
}

// Geverifieerde gebruiker (of null). Per request gecachet zodat layout en
// pagina niet elk apart naar Supabase gaan.
export const getVerifiedUser = cache(async (): Promise<User | null> => {
  const supabase = await createServerSupabaseClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error) return null
  return user ?? null
})

// Elke leiding (takleiding, groepsleiding, webshop of admin). null = geen toegang.
export async function requireLeiding(): Promise<User | null> {
  const user = await getVerifiedUser()
  if (!user) return null
  return LEIDING_ROLES.has(roleOf(user)) ? user : null
}

// Enkel groeps-/hoofdleiding (beheer, rollover, ...). null = geen toegang.
export async function requireGroepsleiding(): Promise<User | null> {
  const user = await getVerifiedUser()
  if (!user) return null
  return GROEPSLEIDING_ROLES.has(roleOf(user)) ? user : null
}

// Webshop beheer (groepsleiding, webshop of admin). null = geen toegang.
export async function requireWebshop(): Promise<User | null> {
  const user = await getVerifiedUser()
  if (!user) return null
  return WEBSHOP_ROLES.has(roleOf(user)) ? user : null
}

export type PortalAccess = 'leiding' | 'groepsleiding' | 'webshop'

export interface PortalPageUser {
  user: User
  role: string
  isGroepsleiding: boolean
  naam: string
}

const ACCESS_ROLES: Record<PortalAccess, Set<string>> = {
  // Leidingpagina's (agenda, echo's, documenten, home): niet voor het webshop-account.
  leiding: TAKLEIDING_ROLES,
  groepsleiding: GROEPSLEIDING_ROLES,
  webshop: WEBSHOP_ROLES,
}

/**
 * Toegangscontrole voor portaalpagina's (server components).
 * - niet ingelogd of geen portaalrol → /portaal (login)
 * - ingelogd maar onvoldoende rechten → startpagina van de eigen rol
 */
export async function requirePortalPage(access: PortalAccess): Promise<PortalPageUser> {
  const user = await getVerifiedUser()
  const role = roleOf(user)
  if (!user || !isPortalRole(role)) redirect('/portaal')
  if (!ACCESS_ROLES[access].has(role)) redirect(portalHomeFor(role))

  const isGroepsleiding = isGroepsleidingRole(role)
  const metaNaam = user.user_metadata?.naam
  const naam = typeof metaNaam === 'string' && metaNaam.trim()
    ? metaNaam
    : role === 'webshop' ? 'Webshop & uniformen' : isGroepsleiding ? 'Groepsleiding' : 'Leiding'

  return { user, role, isGroepsleiding, naam }
}
