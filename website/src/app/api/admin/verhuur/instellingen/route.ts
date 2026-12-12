import { NextRequest, NextResponse } from 'next/server'
import { revalidateTag } from 'next/cache'
import { requireVerhuur } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase'
import { sanitizeSettingsPatch, toRentalSettings } from '@/lib/verhuur'

// Tarieven en instellingen van de verhuur (één rij, id = 1).
// { regenerate_ics_token: true } maakt een nieuwe geheime feed-link (de oude werkt dan niet meer).
export async function PATCH(req: NextRequest) {
  const user = await requireVerhuur()
  if (!user) return NextResponse.json({ error: 'Geen toegang' }, { status: 403 })

  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'Ongeldig verzoek' }, { status: 400 })
  }

  const update: Record<string, unknown> = { ...sanitizeSettingsPatch(body as Record<string, unknown>) }
  if (body.regenerate_ics_token === true) {
    update.ics_token = crypto.randomUUID().replace(/-/g, '')
  }
  if (Object.keys(update).length === 0) {
    return NextResponse.json({ error: 'Niets om te bewaren.' }, { status: 400 })
  }
  update.updated_at = new Date().toISOString()

  const { data, error } = await createAdminClient()
    .from('rental_settings')
    .update(update)
    .eq('id', 1)
    .select('*')
    .single()
  if (error) {
    console.error('Verhuurinstellingen bewaren mislukt:', error)
    return NextResponse.json({ error: 'Bewaren mislukt. Is de databasemigratie al gedraaid?' }, { status: 500 })
  }

  revalidateTag('verhuur', { expire: 0 })
  return NextResponse.json(toRentalSettings(data as Record<string, unknown>))
}
