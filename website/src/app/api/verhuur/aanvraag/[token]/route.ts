import { NextRequest, NextResponse } from 'next/server'
import { revalidateTag } from 'next/cache'
import { createAdminClient } from '@/lib/supabase'
import { getVerhuurNotifyEmail, notifyWatchers } from '@/lib/verhuur-db'
import { sendRequestNotification } from '@/lib/verhuur-email'
import { RENTAL_REQUEST_COLUMNS, toRentalRequest, type RequestStatus } from '@/lib/verhuur'

// Een groep trekt haar eigen aanvraag in via de statuspagina. De geheime code in
// de link is de enige toegang; zodra het contract getekend is (bevestigd) kan het
// niet meer online: dan loopt het via het contract en de verhuurverantwoordelijke.
const WITHDRAWABLE: RequestStatus[] = ['nieuw', 'goedgekeurd', 'contract_verstuurd']

export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await params
    if (!/^[a-f0-9]{32}$/.test(token)) return NextResponse.json({ error: 'Aanvraag niet gevonden.' }, { status: 404 })
    const body = await req.json().catch(() => null)
    if (!body || body.action !== 'intrekken') return NextResponse.json({ error: 'Ongeldig verzoek.' }, { status: 400 })

    const admin = createAdminClient()
    const { data: row } = await admin.from('rental_requests').select(RENTAL_REQUEST_COLUMNS).eq('status_token', token).maybeSingle()
    if (!row) return NextResponse.json({ error: 'Aanvraag niet gevonden.' }, { status: 404 })
    const current = toRentalRequest(row as unknown as Record<string, unknown>)
    if (current.status === 'ingetrokken') return NextResponse.json({ ok: true })
    if (!WITHDRAWABLE.includes(current.status)) {
      return NextResponse.json({ error: 'Deze aanvraag kan je niet meer online intrekken. Neem contact op via verhuur@kriko-m.be.' }, { status: 409 })
    }

    const { data: updated, error } = await admin.rpc('rental_request_set_status', { p_request_id: current.id, p_status: 'ingetrokken' })
    if (error) throw error
    revalidateTag('verhuur', { expire: 0 })

    const request = toRentalRequest(updated as Record<string, unknown>)
    if (request.period_id) await notifyWatchers(request.period_id, request.arrival, request.departure)
    await sendRequestNotification(request, await getVerhuurNotifyEmail(), 'ingetrokken')
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('Aanvraag intrekken mislukt:', err)
    return NextResponse.json({ error: 'Intrekken is niet gelukt door een fout bij ons. Probeer het later opnieuw of mail ons.' }, { status: 500 })
  }
}
