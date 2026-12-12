import { cache } from 'react'
import { redirect } from 'next/navigation'
import type { User } from '@supabase/supabase-js'
import { createServerSupabaseClient } from '@/lib/supabase'

// Gecentraliseerde rolcontroles voor server-side gebruik (API routes &
// server components). Het portaal is leiding-only: er zijn 5 gedeelde accounts
// (leiding / groepsleiding / webshop / evenementen / verhuur). De rol staat in
// app_metadata.role, dat alleen de service role kan wijzigen.
//
// Gebruik ALTIJD getUser() (verifieert de JWT bij Supabase), nooit getSession()
// voor autorisatie: de sessie komt ongecontroleerd uit de cookie.

const LEIDING_ROLES = new Set(['admin', 'groepsleiding', 'leiding', 'webshop'])
const TAKLEIDING_ROLES = new Set(['admin', 'groepsleiding', 'leiding'])
const GROEPSLEIDING_ROLES = new Set(['admin', 'groepsleiding'])
const WEBSHOP_ROLES = new Set(['admin', 'groepsleiding', 'webshop'])
// Evenementen (inschrijfformulieren + inschrijvingen): groepsleiding en het
// gedeelde account van het team evenementen. Dat account is GEEN leiding: het
// zit niet in LEIDING_ROLES en ziet dus geen agenda, documenten of Echo.
const EVENEMENTEN_ROLES = new Set(['admin', 'groepsleiding', 'evenementen'])
// Verhuur van het lokaal: groepsleiding en het gedeelde account van de
// verhuurverantwoordelijke. Ook dat account is GEEN leiding.
const VERHUUR_ROLES = new Set(['admin', 'groepsleiding', 'verhuur'])
// Iedereen die mag inloggen op het portaal.
const PORTAL_ROLES = new Set([...LEIDING_ROLES, 'evenementen', 'verhuur'])

export function roleOf(user: User | null | undefined): string {
  const role = user?.app_metadata?.role
  return typeof role === 'string' ? role : ''
}

export function isGroepsleidingRole(role: string): boolean {
  return GROEPSLEIDING_ROLES.has(role)
}

export function isPortalRole(role: string): boolean {
  return PORTAL_ROLES.has(role)
}

export function isEvenementenRole(role: string): boolean {
  return EVENEMENTEN_ROLES.has(role)
}

// Startpagina van het portaal per rol.
export function portalHomeFor(role: string): string {
  if (role === 'webshop') return '/portaal/webshop/bestellingen'
  if (role === 'evenementen') return '/portaal/evenementen'
  if (role === 'verhuur') return '/portaal/verhuur'
  return '/portaal/home'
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

// Evenementen beheren (groepsleiding, evenementen of admin). null = geen toegang.
export async function requireEvenementen(): Promise<User | null> {
  const user = await getVerifiedUser()
  if (!user) return null
  return EVENEMENTEN_ROLES.has(roleOf(user)) ? user : null
}

// Verhuur beheren (groepsleiding, verhuur of admin). null = geen toegang.
export async function requireVerhuur(): Promise<User | null> {
  const user = await getVerifiedUser()
  if (!user) return null
  return VERHUUR_ROLES.has(roleOf(user)) ? user : null
}

export type PortalAccess = 'leiding' | 'groepsleiding' | 'webshop' | 'evenementen' | 'verhuur'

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
  evenementen: EVENEMENTEN_ROLES,
  verhuur: VERHUUR_ROLES,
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
    : role === 'webshop' ? 'Webshop & uniformen'
    : role === 'evenementen' ? 'Evenementen'
    : role === 'verhuur' ? 'Verhuur'
    : isGroepsleiding ? 'Groepsleiding' : 'Leiding'

  return { user, role, isGroepsleiding, naam }
}
