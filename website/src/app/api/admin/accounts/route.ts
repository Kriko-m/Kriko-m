import { NextResponse } from 'next/server'
import type { User } from '@supabase/supabase-js'
import { requireGroepsleiding } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase'
import {
  PORTAL_ACCOUNT_ROLES,
  type PortalAccountRole,
  isPasswordStoreConfigured,
  isPortalAccountRole,
  storePortalPassword,
  storedPasswordRoles,
} from '@/lib/portal-passwords'

// Beheer van de 5 gedeelde portaalaccounts — enkel groepsleiding.
// Wachtwoorden worden hier NOOIT teruggestuurd; bekijken gaat apart via
// POST /api/admin/accounts/password (op expliciete klik).

const NO_STORE = { 'Cache-Control': 'no-store' }

const ACCOUNT_EMAIL: Record<PortalAccountRole, string> = {
  leiding: 'leiding@kriko-m.be',
  groepsleiding: 'groepsleiding@kriko-m.be',
  webshop: 'webshop@kriko-m.be',
  evenementen: 'evenementen@kriko-m.be',
  verhuur: 'verhuur@kriko-m.be',
}
const DEFAULT_NAAM: Record<PortalAccountRole, string> = {
  leiding: 'Leiding',
  groepsleiding: 'Groepsleiding',
  webshop: 'Webshop & uniformen',
  evenementen: 'Evenementen',
  verhuur: 'Verhuur',
}

const MIN_PASSWORD = 8
const MAX_PASSWORD = 72 // bcrypt-limiet van Supabase Auth
const MAX_NAAM = 60

async function listPortalUsers(): Promise<Map<PortalAccountRole, User>> {
  const { data, error } = await createAdminClient().auth.admin.listUsers({ perPage: 1000 })
  if (error) throw error
  const byRole = new Map<PortalAccountRole, User>()
  for (const role of PORTAL_ACCOUNT_ROLES) {
    const user = (data?.users ?? []).find(u => u.email === ACCOUNT_EMAIL[role])
    if (user) byRole.set(role, user)
  }
  return byRole
}

/**
 * Eenmalige migratie: vroeger stond het wachtwoord in platte tekst in
 * user_metadata.portal_password (en dus in elke JWT). Versleuteld overzetten
 * en daarna uit de metadata wissen. Zonder PORTAL_PASSWORD_KEY laten we het
 * staan (anders zou het wachtwoord verloren gaan).
 */
async function migrateLegacyPasswords(users: Map<PortalAccountRole, User>, stored: Set<PortalAccountRole>) {
  const admin = createAdminClient()
  for (const [role, user] of users) {
    const legacy = user.user_metadata?.portal_password
    if (legacy === undefined || legacy === null) continue
    try {
      if (!stored.has(role) && typeof legacy === 'string' && legacy) {
        await storePortalPassword(role, legacy)
        stored.add(role)
      }
      // Bestaande metadata behouden; portal_password: null wist de platte-tekstkopie.
      const { error } = await admin.auth.admin.updateUserById(user.id, {
        user_metadata: { ...(user.user_metadata ?? {}), portal_password: null },
      })
      if (error) console.error(`Wissen portal_password (${role}) mislukt:`, error.message)
    } catch (err) {
      console.error(`Migratie wachtwoord (${role}) mislukt:`, err)
    }
  }
}

export async function GET() {
  const user = await requireGroepsleiding()
  if (!user) {
    return NextResponse.json({ error: 'Geen toegang' }, { status: 403, headers: NO_STORE })
  }

  try {
    const users = await listPortalUsers()

    const configured = isPasswordStoreConfigured()
    let stored = new Set<PortalAccountRole>()
    let storeError: string | null = configured ? null : 'PORTAL_PASSWORD_KEY is niet ingesteld: wachtwoorden kunnen gewijzigd maar niet bekeken worden.'
    if (configured) {
      try {
        stored = await storedPasswordRoles()
        await migrateLegacyPasswords(users, stored)
      } catch (err) {
        storeError = 'De wachtwoordkluis (tabel portal_account_secrets) is niet bereikbaar. Is de SQL-migratie uitgevoerd?'
        console.error('Wachtwoordkluis niet bereikbaar:', err)
      }
    }

    return NextResponse.json(
      {
        accounts: PORTAL_ACCOUNT_ROLES.map(role => {
          const u = users.get(role)
          return {
            id: u?.id ?? null,
            role,
            email: ACCOUNT_EMAIL[role],
            naam: (u?.user_metadata?.naam as string) || DEFAULT_NAAM[role],
            hasPassword: stored.has(role),
          }
        }),
        passwordStore: { ready: configured && !storeError, message: storeError },
      },
      { headers: NO_STORE }
    )
  } catch (err: unknown) {
    console.error('Accounts ophalen mislukt:', err)
    return NextResponse.json({ error: 'Accountgegevens konden niet geladen worden.' }, { status: 500, headers: NO_STORE })
  }
}

export async function POST(request: Request) {
  const currentUser = await requireGroepsleiding()
  if (!currentUser) {
    return NextResponse.json({ error: 'Geen toegang' }, { status: 403, headers: NO_STORE })
  }

  try {
    const body = await request.json().catch(() => null)
    const role = body?.role
    if (!isPortalAccountRole(role)) {
      return NextResponse.json({ error: 'Ongeldige rol gespecificeerd.' }, { status: 400, headers: NO_STORE })
    }

    const newName = typeof body.newName === 'string' ? body.newName.trim() : ''
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : ''

    if (newName.length > MAX_NAAM) {
      return NextResponse.json({ error: `Naam mag maximaal ${MAX_NAAM} tekens lang zijn.` }, { status: 400, headers: NO_STORE })
    }
    if (newPassword) {
      if (newPassword !== newPassword.trim()) {
        return NextResponse.json({ error: 'Wachtwoord mag niet beginnen of eindigen met een spatie.' }, { status: 400, headers: NO_STORE })
      }
      if (newPassword.length < MIN_PASSWORD || Buffer.byteLength(newPassword, 'utf8') > MAX_PASSWORD) {
        return NextResponse.json(
          { error: `Wachtwoord moet tussen ${MIN_PASSWORD} en ${MAX_PASSWORD} tekens lang zijn.` },
          { status: 400, headers: NO_STORE }
        )
      }
    }
    if (!newName && !newPassword) {
      return NextResponse.json({ message: 'Geen wijzigingen opgegeven.' }, { headers: NO_STORE })
    }

    const admin = createAdminClient()
    const users = await listPortalUsers()
    const targetUser = users.get(role)

    if (!targetUser) {
      // Account bestaat nog niet: aanmaken (enkel groepsleiding kan dit).
      const { error: createError } = await admin.auth.admin.createUser({
        email: ACCOUNT_EMAIL[role],
        password: newPassword || `Kriko-${crypto.randomUUID()}`,
        email_confirm: true,
        app_metadata: { role },
        user_metadata: { naam: newName || DEFAULT_NAAM[role] },
      })
      if (createError) throw createError
    } else {
      const { error: updateError } = await admin.auth.admin.updateUserById(targetUser.id, {
        ...(newPassword ? { password: newPassword } : {}),
        // portal_password: null wist een eventuele oude platte-tekstkopie.
        user_metadata: { ...(targetUser.user_metadata ?? {}), ...(newName ? { naam: newName } : {}), portal_password: null },
      })
      if (updateError) throw updateError
    }

    // Versleutelde kopie bijhouden zodat groepsleiding het kan bekijken.
    let warning: string | undefined
    if (newPassword) {
      try {
        await storePortalPassword(role, newPassword)
      } catch (err) {
        console.error('Versleuteld bewaren mislukt:', err)
        warning = 'Het wachtwoord is gewijzigd, maar kon niet versleuteld bewaard worden om later te bekijken.'
      }
    }

    return NextResponse.json(
      { success: true, message: targetUser ? 'Account bijgewerkt.' : 'Account aangemaakt.', warning },
      { headers: NO_STORE }
    )
  } catch (err: unknown) {
    console.error('Account bijwerken mislukt:', err)
    const raw = (err as { message?: string })?.message ?? ''
    const message = /password/i.test(raw)
      ? 'Supabase weigerde dit wachtwoord. Kies een langer of sterker wachtwoord.'
      : 'Account bijwerken mislukt. Probeer het opnieuw.'
    return NextResponse.json({ error: message }, { status: 500, headers: NO_STORE })
  }
}
