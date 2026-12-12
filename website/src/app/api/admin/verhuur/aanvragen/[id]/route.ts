import { NextRequest, NextResponse } from 'next/server'
import { revalidateTag } from 'next/cache'
import { requireVerhuur } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase'
import { getVerhuurNotifyEmail, notifyWatchers } from '@/lib/verhuur-db'
import { sendRequestClosed } from '@/lib/verhuur-email'
import {
  CLOSED_REQUEST_STATUSES,
  LIMITS,
  REQUEST_STATUSES,
  sanitizeCosts,
  sanitizeReadings,
  RENTAL_REQUEST_COLUMNS,
  toRentalRequest,
  type RequestStatus,
} from '@/lib/verhuur'

// Een aanvraag opvolgen: status (de nachten volgen vanzelf: een lopende aanvraag houdt ze vast),
// betaalvinkjes en interne notitie. Bij weigeren/intrekken kan er een mail naar de groep.
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireVerhuur()
  if (!user) return NextResponse.json({ error: 'Geen toegang' }, { status: 403 })

  const { id } = await params
  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'Ongeldig verzoek' }, { status: 400 })
  }

  const admin = createAdminClient()
  const { data: row } = await admin.from('rental_requests').select(RENTAL_REQUEST_COLUMNS).eq('id', id).maybeSingle()
  if (!row) return NextResponse.json({ error: 'Aanvraag niet gevonden.' }, { status: 404 })
  let request = toRentalRequest(row as unknown as Record<string, unknown>)

  // Vinkjes en notitie.
  const patch: Record<string, unknown> = {}
  if (typeof body.huur_betaald === 'boolean') patch.huur_betaald = body.huur_betaald
  if (typeof body.waarborg_betaald === 'boolean') patch.waarborg_betaald = body.waarborg_betaald
  if (typeof body.note === 'string') patch.note = body.note.trim().slice(0, LIMITS.remarks)
  // Afrekening: meterstanden (met vaste tariefkopie) en kosten.
  if ('meter_readings' in body) patch.meter_readings = sanitizeReadings(body.meter_readings)
  if ('extra_costs' in body) patch.extra_costs = sanitizeCosts(body.extra_costs)
  if (typeof body.deposit_settled === 'boolean') {
    if (!['bevestigd', 'afgehandeld'].includes(request.status)) {
      return NextResponse.json({ error: 'Enkel een bevestigde verhuur kan je afrekenen.' }, { status: 409 })
    }
    patch.deposit_settled = body.deposit_settled
    // Waarborg teruggestort = afgehandeld; vinkje weg = terug bevestigd.
    body.status = body.deposit_settled ? 'afgehandeld' : 'bevestigd'
  }
  if (Object.keys(patch).length) {
    const { data, error } = await admin
      .from('rental_requests')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select(RENTAL_REQUEST_COLUMNS)
      .single()
    if (error) {
      console.error('Aanvraag bewaren mislukt:', error)
      return NextResponse.json({ error: 'Bewaren mislukt.' }, { status: 500 })
    }
    request = toRentalRequest(data as unknown as Record<string, unknown>)
  }

  let mailSent: boolean | null = null
  let watchersNotified = 0
  if (typeof body.status === 'string' && body.status !== request.status) {
    const status = body.status as RequestStatus
    if (!REQUEST_STATUSES.includes(status)) return NextResponse.json({ error: 'Ongeldige status.' }, { status: 400 })
    if (CLOSED_REQUEST_STATUSES.includes(request.status)) {
      return NextResponse.json({ error: 'Een geweigerde of ingetrokken aanvraag kan je niet meer heropenen. De nachten kunnen intussen al door een andere groep gevraagd zijn.' }, { status: 409 })
    }

    const { data, error } = await admin.rpc('rental_request_set_status', { p_request_id: id, p_status: status })
    if (error) {
      console.error('Status aanvraag wijzigen mislukt:', error)
      if (error.code === '23P01' || error.code === '23505') {
        return NextResponse.json({ error: 'Deze nachten botsen intussen met een andere aanvraag.' }, { status: 409 })
      }
      return NextResponse.json({ error: 'Status wijzigen mislukt.' }, { status: 500 })
    }
    request = toRentalRequest(data as Record<string, unknown>)
    revalidateTag('verhuur', { expire: 0 })

    // Afgehandeld = waarborg afgerekend: hou het vinkje in lijn met de status.
    const settled = status === 'afgehandeld'
    if (request.deposit_settled !== settled) {
      const { data: synced } = await admin
        .from('rental_requests')
        .update({ deposit_settled: settled, updated_at: new Date().toISOString() })
        .eq('id', id)
        .select(RENTAL_REQUEST_COLUMNS)
        .single()
      if (synced) request = toRentalRequest(synced as unknown as Record<string, unknown>)
    }

    if (CLOSED_REQUEST_STATUSES.includes(status)) {
      const message = typeof body.mail_message === 'string' ? body.mail_message.trim().slice(0, LIMITS.message) : ''
      if (body.send_mail === true && message && !request.manual && request.contact_email) {
        mailSent = await sendRequestClosed(request, message, await getVerhuurNotifyEmail())
      }
      watchersNotified = await notifyWatchers(request.arrival, request.departure)
    }
  }

  return NextResponse.json({ request, mail_sent: mailSent, watchers_notified: watchersNotified })
}

// Enkel afgesloten aanvragen verwijderen (privacy: niet langer bewaren dan nodig).
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireVerhuur()
  if (!user) return NextResponse.json({ error: 'Geen toegang' }, { status: 403 })

  const { id } = await params
  const admin = createAdminClient()
  const { data: row } = await admin.from('rental_requests').select('status').eq('id', id).maybeSingle()
  if (!row) return NextResponse.json({ error: 'Aanvraag niet gevonden.' }, { status: 404 })
  if (!['geweigerd', 'ingetrokken', 'afgehandeld'].includes(String(row.status))) {
    return NextResponse.json({ error: 'Enkel afgehandelde, geweigerde of ingetrokken aanvragen kan je verwijderen.' }, { status: 409 })
  }
  const { error } = await admin.from('rental_requests').delete().eq('id', id)
  if (error) {
    console.error('Aanvraag verwijderen mislukt:', error)
    return NextResponse.json({ error: 'Verwijderen mislukt.' }, { status: 500 })
  }
  return NextResponse.json({ ok: true })
}
