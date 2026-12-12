import { NextRequest, NextResponse } from 'next/server'
import { revalidateTag } from 'next/cache'
import { createAdminClient } from '@/lib/supabase'
import { checkRateLimit } from '@/lib/rate-limit'
import { getVerhuurNotifyEmail } from '@/lib/verhuur-db'
import { sendRequestNotification, sendRequestReceived } from '@/lib/verhuur-email'
import {
  RENTAL_PERIOD_COLUMNS,
  nightsBetween,
  requestPrice,
  toRentalPeriod,
  toRentalRequest,
  toRentalSettings,
  validateRequest,
} from '@/lib/verhuur'

const TAKEN = 'Deze periode is net door een andere groep aangevraagd. Kijk op de pagina of er nog andere periodes vrij zijn.'

// Publieke aanvraag voor een vrije periode. De periode, de prijs en de regels komen
// altijd uit de databank; rental_request_create() zet de periode in dezelfde stap
// in optie, zodat twee groepen nooit tegelijk dezelfde periode kunnen krijgen.
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null)
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: 'Ongeldig verzoek.' }, { status: 400 })
    }

    // Honeypot en tijdscontrole tegen bots (zelfde aanpak als de webwinkel).
    if (typeof body.kriko_hp_verify === 'string' && body.kriko_hp_verify.trim() !== '') {
      return NextResponse.json({ error: 'Ongeldig verzoek.' }, { status: 400 })
    }
    const tokenTime = Number(body._sec_token)
    if (!Number.isFinite(tokenTime) || tokenTime <= 0) {
      return NextResponse.json({ error: 'Ongeldig verzoek. Herlaad de pagina en probeer opnieuw.' }, { status: 400 })
    }
    const elapsed = Date.now() - tokenTime
    if (elapsed >= 0 && elapsed < 3000) {
      return NextResponse.json({ error: 'Verzoek te snel verwerkt. Probeer het opnieuw.' }, { status: 400 })
    }

    const periodId = typeof body.period_id === 'string' ? body.period_id.slice(0, 80) : ''
    const admin = createAdminClient()
    const [periodRes, settingsRes] = await Promise.all([
      admin.from('rental_periods').select(RENTAL_PERIOD_COLUMNS).eq('id', periodId).maybeSingle(),
      admin.from('rental_settings').select('*').eq('id', 1).maybeSingle(),
    ])
    if (periodRes.error) throw periodRes.error
    if (!periodRes.data || (periodRes.data as { status?: string }).status === 'concept') {
      return NextResponse.json(
        { error: 'Deze periode is intussen aangepast of verwijderd. Bekijk de actuele beschikbaarheid op de verhuurpagina.' },
        { status: 404 }
      )
    }
    const period = toRentalPeriod(periodRes.data as Record<string, unknown>)
    if (period.status !== 'te_huur') return NextResponse.json({ error: TAKEN }, { status: 409 })
    const settings = toRentalSettings(settingsRes.data as Record<string, unknown> | null)

    const checked = validateRequest(body as Record<string, unknown>, period, settings)
    if ('error' in checked) return NextResponse.json({ error: checked.error }, { status: 400 })
    const input = checked.value

    // Rate limit pas na de goedkope controles (elke aanvraag verstuurt mails).
    if (!(await checkRateLimit(req, 'verhuur'))) {
      return NextResponse.json(
        { error: 'Er werden vanaf deze verbinding net al enkele aanvragen gedaan. Probeer het binnen een uur opnieuw of mail ons.' },
        { status: 429 }
      )
    }

    const price = requestPrice(settings, input.members + input.leaders, nightsBetween(input.arrival, input.departure))
    const { arrival, departure, ...data } = input
    const { data: row, error } = await admin.rpc('rental_request_create', {
      p_period_id: period.id,
      p_arrival: arrival,
      p_departure: departure,
      p_data: { ...data, price },
    })
    if (error) {
      const msg = error.message ?? ''
      if (msg.includes('periode_niet_vrij') || msg.includes('periode_niet_gevonden') || error.code === '23505' || error.code === '23P01') {
        return NextResponse.json({ error: TAKEN }, { status: 409 })
      }
      if (msg.includes('data_ongeldig')) {
        return NextResponse.json({ error: 'Kies data binnen de vrije periode.' }, { status: 400 })
      }
      throw error
    }
    revalidateTag('verhuur', { expire: 0 })

    const raw = row as Record<string, unknown>
    const request = toRentalRequest(raw)
    const token = String(raw.status_token ?? '')
    const notifyEmail = await getVerhuurNotifyEmail()
    const [mailSent] = await Promise.all([
      sendRequestReceived(request, token, notifyEmail),
      sendRequestNotification(request, notifyEmail, 'nieuw'),
    ])

    return NextResponse.json({ reference: request.reference, token, mail_sent: mailSent })
  } catch (err) {
    console.error('Verhuuraanvraag mislukt:', err)
    return NextResponse.json({ error: 'Aanvragen is niet gelukt door een fout bij ons. Probeer het later opnieuw of mail ons.' }, { status: 500 })
  }
}
