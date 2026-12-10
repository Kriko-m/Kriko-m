import { NextResponse } from 'next/server'
import { revalidateTag } from 'next/cache'
import { createAdminClient } from '@/lib/supabase'
import { requireGroepsleiding } from '@/lib/auth'
import { removeReplacedFiles } from '@/lib/storage-cleanup'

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
    const verified = await requireGroepsleiding()
    if (!verified) {
      return NextResponse.json({ error: 'Geen rechten (enkel groepsleiding)' }, { status: 403 })
    }

    const body = await req.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Ongeldig verzoek' }, { status: 400 })
    }
    const admin = createAdminClient()

    // Huidige foto's van de betrokken blokken, om vervangen bestanden NA het
    // opslaan op te ruimen.
    async function currentImages(keys: string[]): Promise<Map<string, string | null>> {
      if (keys.length === 0) return new Map()
      const { data } = await admin.from('site_content').select('key, image_url').in('key', keys)
      return new Map((data ?? []).map(row => [row.key as string, (row.image_url as string | null) ?? null]))
    }
    function replacedImages(before: Map<string, string | null>, after: Map<string, string | null | undefined>): string[] {
      const out: string[] = []
      for (const [key, newUrl] of after) {
        const oldUrl = before.get(key)
        if (newUrl !== undefined && oldUrl && oldUrl !== newUrl) out.push(oldUrl)
      }
      return out
    }
    const now = new Date().toISOString()
    const updatedBy = verified.email || verified.id

    // Invoer normaliseren: batch { updates: { [key]: {...} } } of één item { key, page, ... }.
    const isBatch = Boolean(body.updates && typeof body.updates === 'object')
    const entries: Array<[string, unknown]> = isBatch
      ? Object.entries(body.updates as Record<string, unknown>)
      : [[typeof body.key === 'string' ? body.key : '', body]]

    if (!isBatch && (!body.key || !body.page)) {
      return NextResponse.json({ error: 'Sleutel en pagina zijn verplicht' }, { status: 400 })
    }
    if (entries.length > 100) {
      return NextResponse.json({ error: 'Te veel wijzigingen in één keer' }, { status: 400 })
    }

    const LIMITS = { title: 500, content: 20000, image_url: 1000 } as const
    const rows: Array<Record<string, unknown> & { key: string }> = []
    for (const [key, val] of entries) {
      if (!key || key.length > 120 || typeof val !== 'object' || !val) continue
      const item = val as Record<string, unknown>
      // Enkel meegegeven velden overschrijven: een blok waarvan enkel de tekst
      // wijzigde, mag zijn foto niet verliezen (en omgekeerd).
      const row: Record<string, unknown> & { key: string } = {
        key,
        page: typeof item.page === 'string' && item.page ? item.page.slice(0, 60) : 'general',
        section: typeof item.section === 'string' && item.section ? item.section.slice(0, 60) : 'general',
        updated_at: now,
        updated_by: updatedBy,
      }
      for (const field of ['title', 'content', 'image_url'] as const) {
        const v = item[field]
        if (v === undefined) continue
        if (v !== null && typeof v !== 'string') {
          return NextResponse.json({ error: `Ongeldige waarde voor ${field}` }, { status: 400 })
        }
        if (typeof v === 'string' && v.length > LIMITS[field]) {
          return NextResponse.json({ error: `${field} is te lang` }, { status: 400 })
        }
        row[field] = v
      }
      rows.push(row)
    }

    const before = await currentImages(rows.map(r => r.key))
    // Per rij upserten: PostgREST past dan enkel de meegegeven kolommen aan.
    for (const row of rows) {
      const { error: upsertErr } = await admin.from('site_content').upsert(row, { onConflict: 'key' })
      if (upsertErr) throw upsertErr
    }

    // Pas NA het opslaan: vervangen foto's opruimen.
    await removeReplacedFiles(
      replacedImages(before, new Map(rows.map(r => [r.key, r.image_url as string | null | undefined])))
    )

    // Cache revalidatie voor live updates op de publieke site
    revalidateTag('site-content', 'max')

    return isBatch
      ? NextResponse.json({ success: true, count: rows.length })
      : NextResponse.json({ success: true, key: rows[0]?.key })

  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Fout bij opslaan site content'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
