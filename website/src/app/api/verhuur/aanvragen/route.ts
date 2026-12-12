import { NextRequest, NextResponse } from 'next/server'
import { revalidateTag } from 'next/cache'
import { createAdminClient } from '@/lib/supabase'
import { checkRateLimit } from '@/lib/rate-limit'
import { getVerhuurNotifyEmail } from '@/lib/verhuur-db'
import { sendRequestNotification, sendRequestReceived } from '@/lib/verhuur-email'
import { todayInBrussels } from '@/lib/evenementen'
import {
  nightsBetween,
  nightsLabel,
  requestPrice,
  toRentalRequest,
  toRentalSettings,
  validateRequest,
} from '@/lib/verhuur'

const TAKEN = 'Een of meer van deze nachten zijn net door een andere groep aangevraagd. Kijk op de verhuurpagina welke data nog vrij zijn.'
const NOT_OPEN = 'Niet al deze nachten staan te huur. Kijk op de verhuurpagina welke data vrij zijn.'

// Publieke aanvraag voor een verblijf (aankomst t/m vertrek). De prijs en de regels
// komen altijd uit de databank; rental_request_create() controleert dat elke nacht
// open en vrij is en zet de aanvraag in dezelfde stap vast, zodat twee groepen
// nooit tegelijk dezelfde nacht kunnen krijgen.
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

    const admin = createAdminClient()
    const settingsRes = await admin.from('rental_settings').select('*').eq('id', 1).maybeSingle()
    if (settingsRes.error) throw settingsRes.error
    const settings = toRentalSettings(settingsRes.data as Record<string, unknown> | null)

    // Of de nachten vrij zijn, controleert de databank hieronder (in één stap met het vastzetten).
    const checked = validateRequest(body as Record<string, unknown>, settings, { today: todayInBrussels() })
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
      p_arrival: arrival,
      p_departure: departure,
      p_data: { ...data, price },
    })
    if (error) {
      const msg = error.message ?? ''
      if (msg.includes('niet_vrij') || error.code === '23P01') {
        return NextResponse.json({ error: TAKEN }, { status: 409 })
      }
      if (msg.includes('niet_open')) return NextResponse.json({ error: NOT_OPEN }, { status: 409 })
      if (msg.includes('te_kort')) {
        return NextResponse.json({ error: `Je huurt minimum ${nightsLabel(settings.min_nights)}.` }, { status: 400 })
      }
      if (msg.includes('data_ongeldig')) {
        return NextResponse.json({ error: 'De vertrekdatum moet na de aankomstdatum liggen.' }, { status: 400 })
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
