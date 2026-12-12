import { NextRequest, NextResponse } from 'next/server'
import { revalidateTag } from 'next/cache'
import { requireVerhuur } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase'
import { LIMITS, isDateStr, nightsBetween, toRentalRequest } from '@/lib/verhuur'

const MANUAL_STATUSES = ['nieuw', 'goedgekeurd', 'contract_verstuurd', 'bevestigd']

// Manuele boeking uit het portaal, bv. een verhuur die via Kampas of per mail
// geregeld is. Geen formulier, geen mails, geen controle op open nachten of het
// minimum; enkel geen overlap met een andere lopende aanvraag (de databank).
// Body: { arrival, departure, group_name, note?, status? (standaard bevestigd) }
export async function POST(req: NextRequest) {
  const user = await requireVerhuur()
  if (!user) return NextResponse.json({ error: 'Geen toegang' }, { status: 403 })

  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'Ongeldig verzoek' }, { status: 400 })
  }
  if (!isDateStr(body.arrival) || !isDateStr(body.departure)) {
    return NextResponse.json({ error: 'Kies een aankomst- en vertrekdatum.' }, { status: 400 })
  }
  const nights = nightsBetween(body.arrival, body.departure)
  if (nights < 1) return NextResponse.json({ error: 'De vertrekdatum moet na de aankomstdatum liggen.' }, { status: 400 })
  if (nights > LIMITS.maxNights) return NextResponse.json({ error: `Hoogstens ${LIMITS.maxNights} nachten.` }, { status: 400 })
  const groupName = typeof body.group_name === 'string' ? body.group_name.trim().slice(0, LIMITS.groupName) : ''
  if (!groupName) return NextResponse.json({ error: 'Vul de naam van de groep in.' }, { status: 400 })
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, LIMITS.note) : ''
  const status = MANUAL_STATUSES.includes(body.status) ? body.status : 'bevestigd'

  const { data, error } = await createAdminClient().rpc('rental_request_create', {
    p_arrival: body.arrival,
    p_departure: body.departure,
    p_data: { manual: true, status, group_name: groupName, note },
  })
  if (error) {
    if ((error.message ?? '').includes('niet_vrij') || error.code === '23P01') {
      return NextResponse.json({ error: 'Op een van deze nachten loopt al een andere aanvraag of boeking.' }, { status: 409 })
    }
    console.error('Manuele boeking mislukt:', error)
    return NextResponse.json({ error: 'Bewaren mislukt.' }, { status: 500 })
  }
  revalidateTag('verhuur', { expire: 0 })
  return NextResponse.json({ request: toRentalRequest(data as Record<string, unknown>) })
}
