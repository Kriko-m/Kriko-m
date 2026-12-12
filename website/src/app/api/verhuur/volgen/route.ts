import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase'
import { checkRateLimit } from '@/lib/rate-limit'
import { todayInBrussels } from '@/lib/evenementen'
import { LIMITS, isDateStr, isValidEmail, nightsBetween } from '@/lib/verhuur'

// "Mail me als het vrijkomt". Een mailadres plus de data die je wil, enkel als er
// op die nachten een aanvraag in optie loopt. Geen bevestigingsmail: je krijgt
// hoogstens één mail, en het adres wordt gewist zodra die verstuurd is of de
// nachten definitief verhuurd zijn.
const OPTION_STATUSES = ['nieuw', 'goedgekeurd', 'contract_verstuurd']
const BOOKED_STATUSES = ['bevestigd', 'afgehandeld']
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null)
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: 'Ongeldig verzoek.' }, { status: 400 })
    }
    if (typeof body.kriko_hp_verify === 'string' && body.kriko_hp_verify.trim() !== '') {
      return NextResponse.json({ error: 'Ongeldig verzoek.' }, { status: 400 })
    }

    const { arrival, departure } = body as Record<string, unknown>
    if (!isDateStr(arrival) || !isDateStr(departure) || arrival < todayInBrussels()) {
      return NextResponse.json({ error: 'Ongeldige data.' }, { status: 400 })
    }
    const nights = nightsBetween(arrival, departure)
    if (nights < 1 || nights > LIMITS.maxNights) return NextResponse.json({ error: 'Ongeldige data.' }, { status: 400 })
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase().slice(0, LIMITS.email) : ''
    if (!isValidEmail(email)) return NextResponse.json({ error: 'Vul een geldig e-mailadres in.' }, { status: 400 })

    const admin = createAdminClient()
    const { data: holds, error: holdsError } = await admin
      .from('rental_requests')
      .select('status')
      .in('status', [...OPTION_STATUSES, ...BOOKED_STATUSES])
      .lt('arrival', departure)
      .gt('departure', arrival)
    if (holdsError) throw holdsError
    if (holds?.some(h => BOOKED_STATUSES.includes(String(h.status)))) {
      return NextResponse.json({ error: 'Deze nachten zijn definitief verhuurd.' }, { status: 409 })
    }
    if (!holds?.length) {
      return NextResponse.json({ error: 'Deze nachten zijn niet (meer) in optie. Herlaad de pagina om te zien of ze vrij zijn.' }, { status: 409 })
    }

    if (!(await checkRateLimit(req, 'verhuurVolgen'))) {
      return NextResponse.json({ error: 'Te veel verzoeken vanaf deze verbinding. Probeer het later opnieuw.' }, { status: 429 })
    }

    const { error } = await admin
      .from('rental_watchers')
      .upsert({ email, arrival, departure }, { onConflict: 'email,arrival,departure', ignoreDuplicates: true })
    if (error) throw error
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('Verhuur volgen mislukt:', err)
    return NextResponse.json({ error: 'Dat is niet gelukt door een fout bij ons. Probeer het later opnieuw.' }, { status: 500 })
  }
}
