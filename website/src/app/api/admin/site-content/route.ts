import { NextResponse } from 'next/server'
import { revalidateTag } from 'next/cache'
import { createServerSupabaseClient, createAdminClient } from '@/lib/supabase'

const CONTENT_FIELDS = ['title', 'content', 'image_url'] as const

// Enkel de velden die echt meegestuurd zijn (als tekst). '' = bewust leeg maken.
function sentFields(item: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const f of CONTENT_FIELDS) {
    if (typeof item[f] === 'string') out[f] = item[f] as string
  }
  return out
}

export async function GET() {
  try {
    const admin = createAdminClient()
    const { data, error } = await admin.from('site_content').select('*')
    if (error) throw error

    const contentMap: Record<string, { title?: string; content?: string; image_url?: string }> = {}
    if (data) {
      for (const row of data) {
        contentMap[row.key] = {
          title: row.title || '',
          content: row.content || '',
          image_url: row.image_url || '',
        }
      }
    }
    return NextResponse.json({ success: true, content: contentMap })
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Fout bij ophalen site content'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

export async function POST(req: Request) {
  try {
    const supabase = await createServerSupabaseClient()
    const { data: { session } } = await supabase.auth.getSession()
    if (!session?.user) {
      return NextResponse.json({ error: 'Niet ingelogd' }, { status: 401 })
    }

    const { data: { user: verified }, error: authErr } = await supabase.auth.getUser()
    if (authErr || !verified) {
      return NextResponse.json({ error: 'Sessie verlopen' }, { status: 401 })
    }

    const role = verified.app_metadata?.role || ''
    if (role !== 'admin' && role !== 'groepsleiding') {
      return NextResponse.json({ error: 'Geen rechten (enkel groepsleiding)' }, { status: 403 })
    }

    const body = await req.json()
    const admin = createAdminClient()
    const now = new Date().toISOString()
    const updatedBy = verified.email || verified.id

    // Check for batch updates { updates: { [key]: { page, section, title?, content?, image_url? } } }
    if (body.updates && typeof body.updates === 'object') {
      // Rijen groeperen per set meegestuurde velden: één upsert met verschillende
      // kolommen zou ontbrekende velden op NULL zetten (bv. een titel bewaren wist de foto).
      const groups = new Map<string, Record<string, string>[]>()
      let count = 0
      for (const [key, val] of Object.entries(body.updates)) {
        if (!key || typeof val !== 'object' || !val) continue
        const item = val as { page?: string; section?: string; title?: unknown; content?: unknown; image_url?: unknown }
        const row: Record<string, string> = {
          key,
          page: item.page || 'general',
          section: item.section || 'general',
          ...sentFields(item),
          updated_at: now,
          updated_by: updatedBy,
        }
        const signature = CONTENT_FIELDS.filter(f => f in row).join(',')
        groups.set(signature, [...(groups.get(signature) ?? []), row])
        count++
      }

      for (const rows of groups.values()) {
        const { error: batchErr } = await admin
          .from('site_content')
          .upsert(rows, { onConflict: 'key' })
        if (batchErr) throw batchErr
      }

      revalidateTag('site-content', 'max')

      return NextResponse.json({ success: true, count })
    }

    // Single item update fallback
    const { key, page, section } = body

    if (!key || !page) {
      return NextResponse.json({ error: 'Sleutel en pagina zijn verplicht' }, { status: 400 })
    }

    const { error: upsertErr } = await admin
      .from('site_content')
      .upsert({
        key,
        page,
        section: section || 'general',
        ...sentFields(body),
        updated_at: now,
        updated_by: updatedBy,
      }, { onConflict: 'key' })

    if (upsertErr) throw upsertErr

    // Cache revalidatie voor instant live updates op de publieke site
    revalidateTag('site-content', 'max')

    return NextResponse.json({ success: true, key })

  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Fout bij opslaan site content'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
