import { NextRequest, NextResponse } from 'next/server'
import { revalidateTag } from 'next/cache'
import { requireVerhuur } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase'
import { fetchOpenNights } from '@/lib/verhuur-db'
import { todayInBrussels } from '@/lib/evenementen'
import { LIMITS, addDays, isDateStr, nightsInRange } from '@/lib/verhuur'

// Nachten openzetten (te huur) of sluiten. Twee vormen:
//   { open, nights: ['2027-03-12', …] }                 → precies deze nachten (klikken/slepen in de kalender)
//   { open, from, to, weekdays?: [5, 6] }                → een reeks: elke nacht van from t/m to die begint op
//                                                          een van de weekdagen (0 = zondag … 6 = zaterdag)
// Een nacht met een lopende aanvraag gaat niet dicht; die komt terug in `held`.
// Antwoord: { changed, held, open_nights } (open_nights = alle open nachten vanaf gisteren).
export async function POST(req: NextRequest) {
  const user = await requireVerhuur()
  if (!user) return NextResponse.json({ error: 'Geen toegang' }, { status: 403 })

  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body) || typeof body.open !== 'boolean') {
    return NextResponse.json({ error: 'Ongeldig verzoek' }, { status: 400 })
  }

  let nights: string[]
  if (Array.isArray(body.nights)) {
    if (body.nights.length > LIMITS.maxNightsBatch) {
      return NextResponse.json({ error: `Hoogstens ${LIMITS.maxNightsBatch} nachten in één keer.` }, { status: 400 })
    }
    nights = [...new Set((body.nights as unknown[]).filter(isDateStr))]
  } else {
    if (!isDateStr(body.from) || !isDateStr(body.to) || body.from > body.to) {
      return NextResponse.json({ error: 'Kies een geldige begin- en einddatum.' }, { status: 400 })
    }
    const weekdays = Array.isArray(body.weekdays)
      ? (body.weekdays as unknown[]).map(Number).filter(d => Number.isInteger(d) && d >= 0 && d <= 6)
      : []
    if (Array.isArray(body.weekdays) && weekdays.length === 0) {
      return NextResponse.json({ error: 'Kies minstens één nacht van de week.' }, { status: 400 })
    }
    nights = nightsInRange(body.from, body.to, weekdays)
  }
  if (nights.length === 0) return NextResponse.json({ error: 'Er valt geen enkele nacht in deze keuze.' }, { status: 400 })

  const admin = createAdminClient()
  const { data, error } = await admin.rpc('rental_nights_set', { p_nights: nights, p_open: body.open })
  if (error) {
    console.error('Nachten wijzigen mislukt:', error)
    return NextResponse.json({ error: 'Bewaren mislukt.' }, { status: 500 })
  }
  revalidateTag('verhuur', { expire: 0 })

  const result = (data ?? {}) as { changed?: number; held?: string[] }
  const openNights = await fetchOpenNights(addDays(todayInBrussels(), -1))
  return NextResponse.json({
    changed: Number(result.changed) || 0,
    held: Array.isArray(result.held) ? result.held.map(String) : [],
    open_nights: openNights,
  })
}
