import { NextRequest, NextResponse } from 'next/server'
import { revalidateTag } from 'next/cache'
import { requireVerhuur } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase'
import { RENTAL_PERIOD_COLUMNS, isOverlapError, nightsBetween, toRentalPeriod, validatePeriodInput, LIMITS } from '@/lib/verhuur'

// Een verhuurperiode aanpassen (data, status, groep, notitie, ...).
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireVerhuur()
  if (!user) return NextResponse.json({ error: 'Geen toegang' }, { status: 403 })

  const { id } = await params
  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'Ongeldig verzoek' }, { status: 400 })
  }

  const checked = validatePeriodInput(body as Record<string, unknown>, true)
  if ('error' in checked) return NextResponse.json({ error: checked.error }, { status: 400 })

  const admin = createAdminClient()
  const { data: current } = await admin.from('rental_periods').select(RENTAL_PERIOD_COLUMNS).eq('id', id).maybeSingle()
  if (!current) return NextResponse.json({ error: 'Periode niet gevonden.' }, { status: 404 })

  // Wordt maar één van de twee datums aangepast, controleer dan de combinatie.
  const existing = toRentalPeriod(current as Record<string, unknown>)
  const arrival = checked.value.arrival ?? existing.arrival
  const departure = checked.value.departure ?? existing.departure
  const nights = nightsBetween(arrival, departure)
  if (nights < 1) return NextResponse.json({ error: 'De vertrekdatum moet na de aankomstdatum liggen.' }, { status: 400 })
  if (nights > LIMITS.maxNights) return NextResponse.json({ error: `Een periode duurt hoogstens ${LIMITS.maxNights} nachten.` }, { status: 400 })

  const { data, error } = await admin
    .from('rental_periods')
    .update({ ...checked.value, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select(RENTAL_PERIOD_COLUMNS)
    .single()
  if (error) {
    if (isOverlapError(error)) {
      return NextResponse.json({ error: 'Deze periode overlapt met een bestaande periode.' }, { status: 409 })
    }
    console.error('Verhuurperiode bewaren mislukt:', error)
    return NextResponse.json({ error: 'Bewaren mislukt.' }, { status: 500 })
  }

  revalidateTag('verhuur', { expire: 0 })
  return NextResponse.json(toRentalPeriod(data as Record<string, unknown>))
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireVerhuur()
  if (!user) return NextResponse.json({ error: 'Geen toegang' }, { status: 403 })

  const { id } = await params
  const { error, count } = await createAdminClient().from('rental_periods').delete({ count: 'exact' }).eq('id', id)
  if (error) {
    console.error('Verhuurperiode verwijderen mislukt:', error)
    return NextResponse.json({ error: 'Verwijderen mislukt.' }, { status: 500 })
  }
  if (!count) return NextResponse.json({ error: 'Periode niet gevonden.' }, { status: 404 })

  revalidateTag('verhuur', { expire: 0 })
  return NextResponse.json({ ok: true })
}
