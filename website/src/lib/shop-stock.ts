// Voorraad van webshopartikelen: kolom `shop_products.stock` (JSONB) = { [maat]: aantal }.
//
// Eén regel voor de sleutel, gedeeld door het portaal (Voorraad-tab) en de API die
// voorraad aftrekt/terugzet als een bestelling "afgehaald" wordt:
//   - artikel met maten  → de maat zelf ("S", "7/8 jaar (128 cm)", …)
//   - artikel zonder maat (kentekens, das, …) → 'default'
// Vroeger gebruikte het portaal ook "Standaard" of "-" als sleutel, terwijl de API op
// 'default' aftrok. normalizeStock() voegt die oude sleutels samen in 'default'.

export type StockMap = Record<string, number>

export const DEFAULT_STOCK_KEY = 'default'

/** Maatnamen die "geen maat" betekenen. */
const NO_SIZE_VALUES = new Set(['', '-', 'standaard', 'default'])

/** Oude sleutels die vroeger voor "geen maat" gebruikt werden. */
const LEGACY_DEFAULT_KEYS = ['Standaard', '-']

export function stockKeyForSize(size?: string | null): string {
  const s = String(size ?? '').trim()
  return NO_SIZE_VALUES.has(s.toLowerCase()) ? DEFAULT_STOCK_KEY : s
}

function toQty(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0
}

/**
 * Maakt van een ruwe stock-waarde een nette map met gehele getallen ≥ 0.
 * Oude "geen maat"-sleutels ('Standaard', '-') worden opgeteld bij 'default' en verwijderd.
 * (Een aftrek op 'default' werd vroeger op 0 afgekapt, dus de oude sleutel bevat het
 * aantal dat de beheerder zag; 'default' bevat hooguit wat er teruggezet werd.)
 */
export function normalizeStock(raw: unknown): StockMap {
  const out: StockMap = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    out[key] = toQty(value)
  }
  for (const legacy of LEGACY_DEFAULT_KEYS) {
    if (legacy in out) {
      out[DEFAULT_STOCK_KEY] = (out[DEFAULT_STOCK_KEY] ?? 0) + out[legacy]
      delete out[legacy]
    }
  }
  return out
}

/** Huidige voorraad voor één sleutel (0 als ze ontbreekt). */
export function readStock(stock: StockMap | undefined | null, key: string): number {
  return stock?.[key] ?? 0
}

/** Nieuwe map waarin de voorraad van `size` met `delta` verandert (nooit onder 0). */
export function adjustStock(raw: unknown, size: string | null | undefined, delta: number): StockMap {
  const stock = normalizeStock(raw)
  const key = stockKeyForSize(size)
  stock[key] = Math.max(0, readStock(stock, key) + delta)
  return stock
}

/** Sleutels waarvan de voorraad in `edited` anders is dan in `baseline`. */
export function changedStockKeys(baseline: StockMap, edited: StockMap): string[] {
  const keys = new Set([...Object.keys(baseline), ...Object.keys(edited)])
  return [...keys].filter(k => readStock(baseline, k) !== readStock(edited, k))
}

/**
 * Past de wijzigingen van de beheerder (edited − baseline) toe op de voorraad zoals die NU
 * in de database staat. Zo overschrijft "Opslaan" geen aftrek die intussen gebeurde
 * (bv. een bestelling die op "afgehaald" gezet werd terwijl de Voorraad-tab openstond).
 */
export function mergeStockEdits(current: unknown, baseline: StockMap, edited: StockMap): StockMap {
  const merged = normalizeStock(current)
  for (const key of changedStockKeys(baseline, edited)) {
    const delta = readStock(edited, key) - readStock(baseline, key)
    merged[key] = Math.max(0, readStock(merged, key) + delta)
  }
  return merged
}

/** Lijst van voorraadsleutels voor een artikel, in de volgorde van zijn maten. */
export function stockKeysForProduct(sizes: string[] | string | null | undefined, isBadge: boolean): string[] {
  if (isBadge) return [DEFAULT_STOCK_KEY]
  const list = Array.isArray(sizes)
    ? sizes
    : typeof sizes === 'string'
      ? sizes.split(',')
      : []
  const keys = list.map(s => s.trim()).filter(Boolean).map(s => stockKeyForSize(s))
  const unique = [...new Set(keys)]
  return unique.length > 0 ? unique : [DEFAULT_STOCK_KEY]
}
