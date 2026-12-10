import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase'
import { requireLeiding, requireGroepsleiding } from '@/lib/auth'

import type { PortalResource } from '@/lib/portal-resources'

// Geeft de documenten & links terug zoals ze in de database staan. Een lege tabel blijft
// leeg: vroeger werden de standaarddocumenten dan telkens opnieuw ingevoegd (ook nadat
// groepsleiding ze bewust verwijderd had). Bij een databasefout: 500, geen nepdata.
export async function GET() {
  const user = await requireLeiding()
  if (!user) return NextResponse.json({ error: 'Geen toegang' }, { status: 403 })

  const role = user.app_metadata?.role || ''
  const isGroepsleiding = role === 'admin' || role === 'groepsleiding'

  try {
    const admin = createAdminClient()
    const { data, error } = await admin
      .from('portal_resources')
      .select('*')
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true })

    if (error) {
      console.error('Error fetching portal_resources:', error)
      return NextResponse.json({ error: 'Documenten ophalen mislukt' }, { status: 500 })
    }

    const rows = (data ?? []) as PortalResource[]
    const filtered = isGroepsleiding
      ? rows
      : rows.filter(r => (r.category || '').toLowerCase() !== 'groeps')
    return NextResponse.json(filtered)
  } catch (err) {
    console.error('Error fetching portal_resources:', err)
    return NextResponse.json({ error: 'Documenten ophalen mislukt' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const user = await requireGroepsleiding()
  if (!user) return NextResponse.json({ error: 'Enkel groepsleiding mag documenten en links beheren.' }, { status: 403 })

  try {
    const body = await req.json()
    const { type, category, label, description, url, icon, sort_order } = body

    const resourceType = type || 'document'
    if (!label) {
      return NextResponse.json({ error: 'Titel is verplicht' }, { status: 400 })
    }

    const admin = createAdminClient()
    const { data, error } = await admin
      .from('portal_resources')
      .insert({
        type: resourceType === 'quicklink' ? 'quicklink' : 'document',
        category: category?.trim() || (resourceType === 'quicklink' ? 'Snelkoppelingen' : 'Algemeen'),
        label: String(label).trim().slice(0, 200),
        description: String(description || '').trim().slice(0, 500),
        url: String(url || '').trim().slice(0, 1000),
        icon: String(icon || 'fa-solid fa-file').trim().slice(0, 100),
        sort_order: typeof sort_order === 'number' ? sort_order : 50,
      })
      .select()
      .single()

    if (error) {
      console.error('Error inserting portal_resource:', error)
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    return NextResponse.json(data)
  } catch (err) {
    console.error('Error in POST portal-resources:', err)
    return NextResponse.json({ error: 'Interne fout bij aanmaken' }, { status: 500 })
  }
}
