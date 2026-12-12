import { NextRequest, NextResponse } from 'next/server'
import { revalidateTag } from 'next/cache'
import { requireVerhuur } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase'
import {
  LIMITS,
  RENTAL_PERIOD_COLUMNS,
  isDateStr,
  isOverlapError,
  seriesPeriods,
  toRentalPeriod,
  validatePeriodInput,
} from '@/lib/verhuur'

// Nieuwe verhuurperiode(s). Twee vormen:
//   { arrival, departure, whole_only, min_nights, status, group_name, note }  → één periode
//   { series: { from, to, weekday, nights }, status }                          → een reeks (bv. elk weekend)
// Bij een reeks worden periodes die overlappen met een bestaande periode overgeslagen.
export async function POST(req: NextRequest) {
  const user = await requireVerhuur()
  if (!user) return NextResponse.json({ error: 'Geen toegang' }, { status: 403 })

  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'Ongeldig verzoek' }, { status: 400 })
  }
  const admin = createAdminClient()

  if (body.series && typeof body.series === 'object') {
    const { from, to, weekday, nights } = body.series as Record<string, unknown>
    const wd = Number(weekday)
    const n = Number(nights)
    if (!isDateStr(from) || !isDateStr(to) || from > to) {
      return NextResponse.json({ error: 'Kies een geldige begin- en einddatum voor de reeks.' }, { status: 400 })
    }
    if (!Number.isInteger(wd) || wd < 0 || wd > 6 || !Number.isInteger(n) || n < 1 || n > 14) {
      return NextResponse.json({ error: 'Kies een geldige startdag en een aantal nachten (1 tot 14).' }, { status: 400 })
    }
    const status = body.status === 'concept' ? 'concept' : 'te_huur'
    const candidates = seriesPeriods(from, to, wd, n)
    if (candidates.length === 0) {
      return NextResponse.json({ error: 'In die periode valt geen enkele startdag.' }, { status: 400 })
    }

    // Eén voor één invoegen: een overlap met een bestaande periode slaat enkel die over.
    const created = []
    let skipped = 0
    for (const c of candidates) {
      const { data, error } = await admin
        .from('rental_periods')
        .insert({ arrival: c.arrival, departure: c.departure, whole_only: true, min_nights: n, status })
        .select(RENTAL_PERIOD_COLUMNS)
        .single()
      if (error) {
        if (isOverlapError(error)) { skipped++; continue }
        console.error('Reeks verhuurperiodes mislukt:', error)
        return NextResponse.json({ error: 'Periodes aanmaken mislukt. Is de databasemigratie al gedraaid?' }, { status: 500 })
      }
      created.push(toRentalPeriod(data as Record<string, unknown>))
    }

    revalidateTag('verhuur', { expire: 0 })
    return NextResponse.json({ created, skipped, max: LIMITS.maxSeries })
  }

  const checked = validatePeriodInput(body as Record<string, unknown>)
  if ('error' in checked) return NextResponse.json({ error: checked.error }, { status: 400 })

  const { data, error } = await admin
    .from('rental_periods')
    .insert(checked.value)
    .select(RENTAL_PERIOD_COLUMNS)
    .single()
  if (error) {
    if (isOverlapError(error)) {
      return NextResponse.json({ error: 'Deze periode overlapt met een bestaande periode.' }, { status: 409 })
    }
    console.error('Verhuurperiode aanmaken mislukt:', error)
    return NextResponse.json({ error: 'Periode aanmaken mislukt. Is de databasemigratie al gedraaid?' }, { status: 500 })
  }

  revalidateTag('verhuur', { expire: 0 })
  return NextResponse.json({ created: [toRentalPeriod(data as Record<string, unknown>)], skipped: 0 })
}
