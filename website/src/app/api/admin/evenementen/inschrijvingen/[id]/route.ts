import { NextRequest, NextResponse } from 'next/server'
import { requireEvenementen } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase'
import { fetchEventForm, toRegistration } from '@/lib/evenementen-db'
import { buildRegistration, isValidEmail, LIMITS, type PaidVia, type RegistrationStatus } from '@/lib/evenementen'

const STATUSES: RegistrationStatus[] = ['open', 'betaald', 'geannuleerd']
const PAID_VIA: PaidVia[] = ['overschrijving', 'cash', 'payconiq']

function str(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

// Inschrijving bewerken. Enkel de meegestuurde velden veranderen; worden de
// aantallen meegestuurd, dan worden regels en totaal opnieuw berekend met de
// artikelen en prijzen van het huidige formulier.
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireEvenementen()
  if (!user) return NextResponse.json({ error: 'Geen toegang' }, { status: 403 })

  const { id } = await params
  const body = await req.json().catch(() => ({}))
  const admin = createAdminClient()

  const { data: current } = await admin.from('event_registrations').select('*').eq('id', id).maybeSingle()
  if (!current) return NextResponse.json({ error: 'Inschrijving niet gevonden.' }, { status: 404 })
  const existing = toRegistration(current)

  const update: Record<string, unknown> = { updated_at: new Date().toISOString() }

  if ('voornaam' in body || 'naam' in body) {
    const voornaam = 'voornaam' in body ? str(body.voornaam, LIMITS.name) : existing.voornaam
    const naam = 'naam' in body ? str(body.naam, LIMITS.name) : existing.naam
    if (!voornaam || !naam) return NextResponse.json({ error: 'Voornaam en naam mogen niet leeg zijn.' }, { status: 400 })
    update.voornaam = voornaam
    update.naam = naam
  }
  if ('email' in body) {
    const email = str(body.email, LIMITS.email)
    if (email && !isValidEmail(email)) return NextResponse.json({ error: 'Het e-mailadres is ongeldig.' }, { status: 400 })
    update.email = email
  }
  if ('note' in body) update.note = str(body.note, LIMITS.note)
  if ('payment_choice' in body) update.payment_choice = body.payment_choice === 'ter_plaatse' ? 'ter_plaatse' : 'overschrijving'

  if ('status' in body) {
    if (!STATUSES.includes(body.status)) return NextResponse.json({ error: 'Ongeldige status.' }, { status: 400 })
    update.status = body.status
    update.paid_via = body.status === 'betaald'
      ? (PAID_VIA.includes(body.paid_via) ? body.paid_via : existing.paid_via ?? null)
      : null
  } else if ('paid_via' in body && existing.status === 'betaald') {
    update.paid_via = PAID_VIA.includes(body.paid_via) ? body.paid_via : null
  }

  if ('quantities' in body || 'answers' in body) {
    const form = await fetchEventForm(existing.form_id)
    if (!form) return NextResponse.json({ error: 'Formulier niet gevonden.' }, { status: 404 })
    const quantities = 'quantities' in body ? body.quantities : Object.fromEntries(existing.lines.map(l => [l.item_id, l.quantity]))
    const answers = 'answers' in body ? body.answers : Object.fromEntries(existing.answers.map(a => [a.id, a.value]))
    const built = buildRegistration(form, quantities, answers, false)
    if (!built.ok) return NextResponse.json({ error: built.error }, { status: 400 })
    update.lines = built.value.lines
    update.answers = built.value.answers
    update.total = built.value.total
    update.jetons = built.value.jetons
  }

  const { data, error } = await admin.from('event_registrations').update(update).eq('id', id).select('*').single()
  if (error) {
    console.error('Inschrijving bijwerken mislukt:', error)
    return NextResponse.json({ error: 'Opslaan mislukt.' }, { status: 500 })
  }
  return NextResponse.json(toRegistration(data))
}

// Definitief verwijderen (bv. een testinschrijving of een dubbele). Annuleren kan via PATCH.
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireEvenementen()
  if (!user) return NextResponse.json({ error: 'Geen toegang' }, { status: 403 })

  const { id } = await params
  const { error } = await createAdminClient().from('event_registrations').delete().eq('id', id)
  if (error) return NextResponse.json({ error: 'Verwijderen mislukt.' }, { status: 500 })
  return NextResponse.json({ ok: true })
}
