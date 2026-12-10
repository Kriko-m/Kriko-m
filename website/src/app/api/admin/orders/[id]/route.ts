import { NextRequest, NextResponse } from 'next/server'
import { revalidateTag } from 'next/cache'
import { createAdminClient } from '@/lib/supabase'
import { requireWebshop } from '@/lib/auth'
import { adjustStock, normalizeStock, type StockMap } from '@/lib/shop-stock'

const VALID_STATUSES = new Set(['niet_betaald', 'betaald', 'afgehaald', 'pending', 'waiting_approval', 'paid', 'completed', 'cancelled'])

interface OrderItemRecord {
  id?: string
  name?: string
  product_id?: string
  size?: string
  quantity?: number
}

interface OrderRecord {
  stock_deducted?: boolean
  items?: OrderItemRecord[]
  [key: string]: unknown
}

interface ProductStockRow {
  id: string
  name: string | null
  stock: unknown
}

type AdminClient = ReturnType<typeof createAdminClient>

/**
 * Trekt de artikels van een bestelling af van de voorraad (direction -1) of zet ze terug (+1).
 * Eén plek voor afgehaald / terugzetten / verwijderen. Per artikel wordt de voorraad één
 * keer geschreven, zodat twee maten van hetzelfde artikel elkaar niet overschrijven.
 * Fouten zijn niet fataal voor de statuswijziging: ze worden gelogd.
 */
async function applyOrderStock(admin: AdminClient, items: OrderItemRecord[], direction: 1 | -1): Promise<void> {
  const { data: products, error } = await admin.from('shop_products').select('id, name, stock')
  if (error || !products) {
    console.error('Voorraad: artikels ophalen mislukt:', error)
    return
  }

  const updated = new Map<string, StockMap>()
  for (const item of items) {
    const itemId = item.id || item.product_id
    const itemName = item.name?.trim().toLowerCase()
    const product = (products as ProductStockRow[]).find(
      p => (itemId && p.id === itemId) || (!!itemName && p.name?.trim().toLowerCase() === itemName)
    )
    if (!product) continue

    const current = updated.get(product.id) ?? normalizeStock(product.stock)
    const qty = Math.max(1, Math.floor(Number(item.quantity) || 1))
    updated.set(product.id, adjustStock(current, item.size, direction * qty))
  }

  for (const [productId, stock] of updated) {
    const { error: updateError } = await admin.from('shop_products').update({ stock }).eq('id', productId)
    if (updateError) console.error(`Voorraad bijwerken mislukt voor ${productId}:`, updateError)
  }
  if (updated.size > 0) revalidateTag('shop-products', 'max')
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await requireWebshop()
  if (!user) return NextResponse.json({ error: 'Geen toegang' }, { status: 403 })

  const { id } = await params
  const { status } = await req.json()
  if (!VALID_STATUSES.has(status)) return NextResponse.json({ error: 'Ongeldige status' }, { status: 400 })

  const admin = createAdminClient()

  // 1. Haal de huidige order op om te controleren of de status verandert
  let orderData: OrderRecord | null = null
  try {
    const { data } = await admin.from('orders').select('*').eq('id', id).single()
    orderData = (data as unknown as OrderRecord) || null
  } catch {}

  const { error } = await admin.from('orders').update({ status }).eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const isCompleting = status === 'afgehaald' || status === 'completed'
  const items = orderData && Array.isArray(orderData.items) ? orderData.items : null

  try {
    if (isCompleting && orderData && !orderData.stock_deducted && items) {
      // A. Naar 'afgehaald' en voorraad nog niet afgetrokken → aftrekken
      await applyOrderStock(admin, items, -1)
      await admin.from('orders').update({ stock_deducted: true }).eq('id', id)
    } else if (!isCompleting && orderData?.stock_deducted && items) {
      // B. Terug van 'afgehaald' en voorraad was afgetrokken → terugzetten
      await applyOrderStock(admin, items, 1)
      await admin.from('orders').update({ stock_deducted: false }).eq('id', id)
    }
  } catch (stockErr) {
    console.error('Niet-fatale fout bij bijwerken voorraad:', stockErr)
  }

  return NextResponse.json({ ok: true })
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await requireWebshop()
  if (!user) return NextResponse.json({ error: 'Geen toegang' }, { status: 403 })

  const { id } = await params
  const admin = createAdminClient()

  // Herstel de voorraad als de verwijderde bestelling al afgetrokken was
  try {
    const { data: orderData } = await admin.from('orders').select('*').eq('id', id).single()
    const order = orderData as OrderRecord | null
    if (order?.stock_deducted && Array.isArray(order.items)) {
      await applyOrderStock(admin, order.items, 1)
    }
  } catch (err) {
    console.warn('Fout bij herstellen voorraad na orderverwijdering:', err)
  }

  const { error } = await admin.from('orders').delete().eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}
