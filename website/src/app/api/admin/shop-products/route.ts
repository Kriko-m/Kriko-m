import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase'
import { requireWebshop } from '@/lib/auth'
import { revalidateTag } from 'next/cache'
import { removeReplacedFiles } from '@/lib/storage-cleanup'

// Productbeheer: enkel webshop + groepsleiding (requireWebshop).
// De publieke webwinkel leest producten server-side via lib/db, niet via deze route.

type Result<T> = { ok: true; value: T } | { ok: false; error: string }

const MAX_PRICE = 1000

function text(value: unknown, field: string, maxLength: number): Result<string> {
  if (typeof value !== 'string') return { ok: false, error: `${field} moet tekst zijn` }
  const trimmed = value.trim()
  if (trimmed.length > maxLength) return { ok: false, error: `${field} is te lang (max. ${maxLength} tekens)` }
  return { ok: true, value: trimmed }
}

function price(value: unknown): Result<number> {
  const n = Number(value)
  if (!Number.isFinite(n) || n < 0 || n > MAX_PRICE) return { ok: false, error: `Prijs moet tussen 0 en ${MAX_PRICE} liggen` }
  return { ok: true, value: Math.round(n * 100) / 100 }
}

function sizes(value: unknown): Result<string[]> {
  const list = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : null
  if (!list) return { ok: false, error: 'Maten moeten een lijst zijn' }
  const cleaned = list.map(v => (typeof v === 'string' ? v.trim() : '')).filter(Boolean)
  if (cleaned.length > 30 || cleaned.some(v => v.length > 40)) return { ok: false, error: 'Ongeldige maten' }
  return { ok: true, value: cleaned.length > 0 ? Array.from(new Set(cleaned)) : ['Standaard'] }
}

function stock(value: unknown): Result<Record<string, number>> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { ok: false, error: 'Voorraad moet een object zijn' }
  const entries = Object.entries(value as Record<string, unknown>)
  if (entries.length > 50) return { ok: false, error: 'Te veel voorraadregels' }
  const out: Record<string, number> = {}
  for (const [key, raw] of entries) {
    const n = Number(raw)
    if (key.length > 40 || !Number.isFinite(n) || n < 0 || n > 100000) {
      return { ok: false, error: `Ongeldige voorraad voor maat "${key.slice(0, 40)}"` }
    }
    out[key] = Math.floor(n)
  }
  return { ok: true, value: out }
}

function sortOrder(value: unknown): Result<number> {
  const n = Number(value)
  if (!Number.isInteger(n) || Math.abs(n) > 100000) return { ok: false, error: 'Ongeldige sorteervolgorde' }
  return { ok: true, value: n }
}

// Bouwt een update-object uit de toegelaten velden. Ongeldige waarden → fout.
function buildProductUpdate(body: Record<string, unknown>): Result<Record<string, unknown>> {
  const update: Record<string, unknown> = {}
  const checks: Array<[string, (v: unknown) => Result<unknown>]> = [
    ['name', v => text(v, 'Naam', 120)],
    ['price', price],
    ['description', v => text(v, 'Omschrijving', 2000)],
    ['image', v => text(v, 'Foto', 1000)],
    ['category', v => text(v, 'Categorie', 40)],
    ['sizes', sizes],
    ['sort_order', sortOrder],
    ['stock', stock],
  ]
  for (const [field, check] of checks) {
    if (body[field] === undefined) continue
    // null = leegmaken voor tekstvelden zonder verplichting, anders "niet meegegeven".
    if (body[field] === null) {
      if (field === 'description' || field === 'image') update[field] = ''
      continue
    }
    const result = check(body[field])
    if (!result.ok) return result
    update[field] = result.value
  }
  if (body.active !== undefined) update.active = Boolean(body.active)
  if ('name' in update && !update.name) return { ok: false, error: 'Naam is verplicht' }
  return { ok: true, value: update }
}

export async function GET() {
  const user = await requireWebshop()
  if (!user) return NextResponse.json({ error: 'Geen toegang' }, { status: 403 })

  try {
    const supabase = createAdminClient()
    const { data, error } = await supabase
      .from('shop_products')
      .select('*')
      .order('sort_order', { ascending: true })

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    return NextResponse.json(data ?? [])
  } catch (err) {
    console.error('Error fetching shop products:', err)
    return NextResponse.json({ error: 'Serverfout' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requireWebshop()
    if (!user) {
      return NextResponse.json({ error: 'Geen toegang' }, { status: 403 })
    }

    const body = await req.json().catch(() => null)
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: 'Ongeldig verzoek' }, { status: 400 })
    }
    if (!body.name || body.price === undefined) {
      return NextResponse.json({ error: 'Naam en prijs zijn verplicht' }, { status: 400 })
    }

    const built = buildProductUpdate(body)
    if (!built.ok) return NextResponse.json({ error: built.error }, { status: 400 })
    const fields = built.value

    const category = (fields.category as string) || 'kledij'
    const supabase = createAdminClient()
    const { data, error } = await supabase
      .from('shop_products')
      .insert({
        id: `item_${Date.now()}`,
        name: fields.name,
        price: fields.price,
        description: fields.description ?? '',
        category,
        sizes: fields.sizes ?? ['Standaard'],
        image: fields.image ?? '',
        // Een nieuw artikel staat standaard verborgen in de publieke webshop,
        // tot het expliciet actief gezet wordt.
        active: body.active === true,
        sort_order: fields.sort_order ?? (category === 'kentekens' ? 50 : 10),
        ...(fields.stock !== undefined ? { stock: fields.stock } : {}),
      })
      .select()
      .single()

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    revalidateTag('shop-products', 'max')

    return NextResponse.json(data)
  } catch (err) {
    console.error('Error creating shop product:', err)
    return NextResponse.json({ error: 'Serverfout bij toevoegen product' }, { status: 500 })
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await requireWebshop()
    if (!user) {
      return NextResponse.json({ error: 'Geen toegang' }, { status: 403 })
    }

    const body = await req.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Ongeldig verzoek' }, { status: 400 })
    }
    const supabase = createAdminClient()

    // Batch update (volgorde of voorraad). Enkel sort_order en stock zijn toegelaten.
    // Elk item wordt apart gerapporteerd; faalt er één, dan is het antwoord geen 2xx.
    if (Array.isArray(body)) {
      if (body.length > 200) {
        return NextResponse.json({ error: 'Te veel artikelen in één keer' }, { status: 400 })
      }
      const failed: Array<{ id: string; error: string }> = []
      let updated = 0

      for (const item of body) {
        const id = item && typeof item.id === 'string' ? item.id : ''
        if (!id) {
          failed.push({ id: '', error: 'Product ID ontbreekt' })
          continue
        }
        const built = buildProductUpdate({ sort_order: item.sort_order, stock: item.stock })
        if (!built.ok) {
          failed.push({ id, error: built.error })
          continue
        }
        if (Object.keys(built.value).length === 0) continue

        const { data, error } = await supabase
          .from('shop_products')
          .update(built.value)
          .eq('id', id)
          .select('id')
        if (error) failed.push({ id, error: error.message })
        else if (!data || data.length === 0) failed.push({ id, error: 'Artikel niet gevonden' })
        else updated++
      }

      if (updated > 0) revalidateTag('shop-products', 'max')

      if (failed.length > 0) {
        return NextResponse.json(
          { error: `${failed.length} artikel(s) konden niet opgeslagen worden.`, failed, updated },
          { status: 500 }
        )
      }
      return NextResponse.json({ success: true, updated })
    }

    const { id } = body
    if (!id || typeof id !== 'string') {
      return NextResponse.json({ error: 'Product ID is verplicht' }, { status: 400 })
    }

    const built = buildProductUpdate(body)
    if (!built.ok) return NextResponse.json({ error: built.error }, { status: 400 })
    const updateData = built.value
    if (Object.keys(updateData).length === 0) {
      return NextResponse.json({ error: 'Geen wijzigingen opgegeven' }, { status: 400 })
    }

    // Huidige foto onthouden om ze na een geslaagde wijziging op te ruimen.
    let oldImage: string | null = null
    if ('image' in updateData) {
      const { data: current } = await supabase.from('shop_products').select('image').eq('id', id).maybeSingle()
      oldImage = current?.image ?? null
    }

    const { data, error } = await supabase
      .from('shop_products')
      .update(updateData)
      .eq('id', id)
      .select()
      .single()

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    revalidateTag('shop-products', 'max')

    if (oldImage && oldImage !== data?.image) await removeReplacedFiles([oldImage])

    return NextResponse.json(data)
  } catch (err) {
    console.error('Error updating shop product:', err)
    return NextResponse.json({ error: 'Serverfout bij bijwerken product' }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const user = await requireWebshop()
    if (!user) {
      return NextResponse.json({ error: 'Geen toegang' }, { status: 403 })
    }

    const { searchParams } = new URL(req.url)
    const id = searchParams.get('id')

    if (!id) {
      return NextResponse.json({ error: 'Product ID is verplicht' }, { status: 400 })
    }

    const supabase = createAdminClient()
    const { data: deleted, error } = await supabase
      .from('shop_products')
      .delete()
      .eq('id', id)
      .select('image')

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    revalidateTag('shop-products', 'max')

    await removeReplacedFiles((deleted ?? []).map(row => row.image))

    return NextResponse.json({ success: true })
  } catch (err) {
    console.error('Error deleting shop product:', err)
    return NextResponse.json({ error: 'Serverfout bij verwijderen product' }, { status: 500 })
  }
}
