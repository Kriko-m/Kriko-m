import { NextResponse } from 'next/server'
import { requireGroepsleiding } from '@/lib/auth'
import { PasswordStoreError, isPortalAccountRole, readPortalPassword } from '@/lib/portal-passwords'

// Ontsleutelt het wachtwoord van één portaalaccount, enkel voor groepsleiding en
// enkel op expliciete vraag (klik op het oogje in Portaalinstellingen).
// POST i.p.v. GET zodat het nooit in een URL, browsergeschiedenis of cache belandt.

const NO_STORE = { 'Cache-Control': 'no-store' }

export async function POST(request: Request) {
  const user = await requireGroepsleiding()
  if (!user) {
    return NextResponse.json({ error: 'Geen toegang' }, { status: 403, headers: NO_STORE })
  }

  const body = await request.json().catch(() => null)
  const role = body?.role
  if (!isPortalAccountRole(role)) {
    return NextResponse.json({ error: 'Ongeldige rol.' }, { status: 400, headers: NO_STORE })
  }

  try {
    const password = await readPortalPassword(role)
    if (password === null) {
      return NextResponse.json(
        { error: 'Er is nog geen wachtwoord bewaard voor dit account. Stel een nieuw wachtwoord in om het later te kunnen bekijken.' },
        { status: 404, headers: NO_STORE }
      )
    }
    return NextResponse.json({ password }, { headers: NO_STORE })
  } catch (err) {
    console.error('Wachtwoord ontsleutelen mislukt:', err)
    const message = err instanceof PasswordStoreError ? err.message : 'Wachtwoord kon niet opgehaald worden.'
    return NextResponse.json({ error: message }, { status: 500, headers: NO_STORE })
  }
}
