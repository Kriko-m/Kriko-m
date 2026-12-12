import { NextRequest, NextResponse } from 'next/server'
import { requireVerhuur } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase'
import { getVerhuurNotifyEmail } from '@/lib/verhuur-db'
import { sendSettlement } from '@/lib/verhuur-email'
import { createSettlementPdf } from '@/lib/verhuur-pdf'
import { RENTAL_REQUEST_COLUMNS, computeSettlement, toRentalRequest, type RentalRequest } from '@/lib/verhuur'

// Afrekening van de waarborg: GET = PDF downloaden, POST = PDF mailen naar de groep.

async function load(id: string): Promise<{ request: RentalRequest; iban: string } | null> {
  const admin = createAdminClient()
  const [req, settings] = await Promise.all([
    admin.from('rental_requests').select(RENTAL_REQUEST_COLUMNS).eq('id', id).maybeSingle(),
    admin.from('rental_settings').select('bank_iban').eq('id', 1).maybeSingle(),
  ])
  if (!req.data) return null
  return {
    request: toRentalRequest(req.data as unknown as Record<string, unknown>),
    iban: (settings.data?.bank_iban as string) || 'BE28 7370 2296 7320',
  }
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireVerhuur()
  if (!user) return NextResponse.json({ error: 'Geen toegang' }, { status: 403 })
  const { id } = await params
  const data = await load(id)
  if (!data) return NextResponse.json({ error: 'Aanvraag niet gevonden.' }, { status: 404 })

  const pdf = createSettlementPdf(data.request, data.iban)
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="Afrekening_${data.request.reference}.pdf"`,
      'Cache-Control': 'no-store',
    },
  })
}

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireVerhuur()
  if (!user) return NextResponse.json({ error: 'Geen toegang' }, { status: 403 })
  const { id } = await params
  const data = await load(id)
  if (!data) return NextResponse.json({ error: 'Aanvraag niet gevonden.' }, { status: 404 })
  const { request, iban } = data

  if (!['bevestigd', 'afgehandeld'].includes(request.status)) {
    return NextResponse.json({ error: 'Enkel een bevestigde verhuur kan je afrekenen.' }, { status: 409 })
  }
  if (!computeSettlement(request).complete) {
    return NextResponse.json({ error: 'Vul eerst alle meterstanden in (begin en einde).' }, { status: 400 })
  }

  const sent = await sendSettlement(request, createSettlementPdf(request, iban), iban, await getVerhuurNotifyEmail())
  if (!sent) return NextResponse.json({ error: 'De mail kon niet vertrekken. Probeer later opnieuw.' }, { status: 502 })

  const { data: row } = await createAdminClient()
    .from('rental_requests')
    .update({ settlement_sent_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq('id', id)
    .select(RENTAL_REQUEST_COLUMNS)
    .single()
  return NextResponse.json({ request: row ? toRentalRequest(row as unknown as Record<string, unknown>) : request })
}
