import { NextRequest, NextResponse } from 'next/server'
import { requireEvenementen } from '@/lib/auth'
import { fetchEventForm, insertRegistration } from '@/lib/evenementen-db'
import { buildRegistration, isValidEmail, LIMITS, type PaidVia, type RegistrationStatus } from '@/lib/evenementen'

function str(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

// Inschrijving manueel toevoegen vanuit het portaal (bv. na de deadline, na
// persoonlijk contact). Geen bevestigingsmail en geen verplichte velden.
export async function POST(req: NextRequest) {
  const user = await requireEvenementen()
  if (!user) return NextResponse.json({ error: 'Geen toegang' }, { status: 403 })

  const body = await req.json().catch(() => ({}))
  const form = typeof body.form_id === 'string' ? await fetchEventForm(body.form_id) : null
  if (!form) return NextResponse.json({ error: 'Formulier niet gevonden.' }, { status: 404 })

  const voornaam = str(body.voornaam, LIMITS.name)
  const naam = str(body.naam, LIMITS.name)
  const email = str(body.email, LIMITS.email)
  if (!voornaam || !naam) return NextResponse.json({ error: 'Vul voornaam en naam in.' }, { status: 400 })
  if (email && !isValidEmail(email)) return NextResponse.json({ error: 'Het e-mailadres is ongeldig (of laat het leeg).' }, { status: 400 })

  const built = buildRegistration(form, body.quantities, body.answers, false)
  if (!built.ok) return NextResponse.json({ error: built.error }, { status: 400 })

  const status: RegistrationStatus = body.status === 'betaald' ? 'betaald' : 'open'
  const paidVia: PaidVia | null = ['overschrijving', 'cash', 'payconiq'].includes(body.paid_via) ? body.paid_via : null

  try {
    const reg = await insertRegistration(form, {
      voornaam, naam, email,
      built: built.value,
      payment_choice: body.payment_choice === 'overschrijving' ? 'overschrijving' : 'ter_plaatse',
      status,
      paid_via: paidVia,
      note: str(body.note, LIMITS.note),
      source: 'manueel',
    })
    return NextResponse.json(reg)
  } catch (err) {
    console.error('Manuele inschrijving mislukt:', err)
    return NextResponse.json({ error: 'Opslaan mislukt.' }, { status: 500 })
  }
}
