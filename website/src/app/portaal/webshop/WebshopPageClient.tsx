'use client'

import { useState, useCallback, useMemo } from 'react'
import { Settings } from '@/lib/types'
import CopyButton from '@/components/CopyButton'
import ConfirmDialog from '../_components/ConfirmDialog'
import PortaalToast, { ToastState } from '../_components/PortaalToast'
import { EmptyState, IconLabel, PopoverMenu, PortaalModal, SaveBar, Tabs, TopbarActions } from '../_components/ui'
import { formatPrice } from '@/lib/utils'
import {
  type StockMap,
  normalizeStock,
  readStock,
  changedStockKeys,
  mergeStockEdits,
  stockKeysForProduct,
  DEFAULT_STOCK_KEY,
} from '@/lib/shop-stock'

interface OrderItem {
  name: string
  price: number
  quantity: number
  size?: string
}

interface AdminOrder {
  id: string
  order_ref?: string
  order_number?: number
  customer_name: string
  child_name?: string
  child_tak?: string
  phone?: string
  email?: string
  items: OrderItem[]
  total: number
  status?: string
  payment_method?: 'overschrijving' | 'cash'
  created_at?: string
}

interface ShopProduct {
  id: string
  name: string
  price: number
  category: string
  sizes?: string[] | string
  description?: string
  image?: string
  sort_order?: number
  stock?: StockMap
  active?: boolean
}

interface Props {
  initialSettings: Settings
  role?: string
  activeTab: 'bestellingen' | 'artikelen' | 'stock' | 'instellingen'
  initialOrders?: AdminOrder[]
  initialShopProducts?: ShopProduct[]
  initialStatus?: string
}

type OrderStatus = 'niet_betaald' | 'betaald' | 'afgehaald'
type OrderFilter = 'open' | OrderStatus | 'alle'

/** Datum/tijd altijd in Belgische tijd (server en browser geven zo dezelfde tekst). */
function formatOrderDate(iso?: string): string {
  if (!iso) return ''
  return new Date(iso).toLocaleString('nl-BE', { timeZone: 'Europe/Brussels', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

function orderRefOf(ord: AdminOrder): string {
  return ord.order_ref || (ord.order_number ? `KM-${String(ord.order_number).padStart(4, '0')}` : `KM-${ord.id.slice(0, 6)}`)
}

function statusLabel(status: OrderStatus, isCash: boolean): string {
  if (status === 'afgehaald') return 'Afgehaald'
  if (status === 'betaald') return 'Betaald'
  return isCash ? 'Nog af te halen' : 'Niet betaald'
}

const STATUS_BADGE: Record<OrderStatus, string> = {
  niet_betaald: 'p-badge--danger',
  betaald: 'p-badge--info',
  afgehaald: 'p-badge--success',
}

function sizeLabel(key: string): string {
  return key === DEFAULT_STOCK_KEY ? 'Stuk' : key
}

/** Korte maat voor het voorraadvakje: "7/8 jaar (128 cm)" wordt "7/8 jaar". */
function shortSize(key: string): string {
  return sizeLabel(key).replace(/\s*\(.*\)\s*$/, '')
}

function getWhatsAppUrl(phone: string, orderRef?: string): string {
  let clean = phone.replace(/[^0-9+]/g, '')
  if (clean.startsWith('+')) clean = clean.slice(1)
  if (clean.startsWith('0032')) clean = '32' + clean.slice(4)
  else if (clean.startsWith('0')) clean = '32' + clean.slice(1)
  else if (!clean.startsWith('32') && clean.length <= 10) clean = '32' + clean

  const msg = orderRef
    ? `Hallo! Ik contacteer je namens Scouts Kriko-M i.v.m. je bestelling (${orderRef}).`
    : `Hallo! Ik contacteer je namens Scouts Kriko-M.`
  const encoded = encodeURIComponent(msg)

  // Altijd wa.me: werkt op gsm (opent de app) én op computer (WhatsApp Desktop/Web).
  // Geen detectie van het toestel tijdens het renderen: dat gaf een hydration mismatch
  // waardoor gsm's de web.whatsapp.com-link van de server hielden.
  return `https://wa.me/${clean}?text=${encoded}`
}

function sortShopProducts(list: ShopProduct[]): ShopProduct[] {
  return [...list].sort((a, b) => {
    const aIsBadge = a.category === 'kentekens'
    const bIsBadge = b.category === 'kentekens'
    if (aIsBadge !== bIsBadge) return aIsBadge ? 1 : -1
    const diff = (a.sort_order ?? 0) - (b.sort_order ?? 0)
    if (diff !== 0) return diff
    return a.id.localeCompare(b.id)
  })
}

/** Voorraad netjes maken (oude sleutels 'Standaard'/'-' → 'default'). */
function withNormalizedStock(p: ShopProduct): ShopProduct {
  return { ...p, stock: normalizeStock(p.stock) }
}

function stockBaselineFrom(list: ShopProduct[]): Record<string, StockMap> {
  return Object.fromEntries(list.map(p => [p.id, normalizeStock(p.stock)]))
}

function normalizeStatus(status?: string): 'niet_betaald' | 'betaald' | 'afgehaald' {
  if (!status) return 'niet_betaald'
  if (status === 'betaald' || status === 'paid') return 'betaald'
  if (status === 'afgehaald' || status === 'completed') return 'afgehaald'
  return 'niet_betaald'
}

export default function WebshopPageClient({
  initialSettings,
  role = '',
  activeTab,
  initialOrders = [],
  initialShopProducts = [],
  initialStatus,
}: Props) {
  const isGroepsleiding = role === 'admin' || role === 'groepsleiding'

  // Settings State
  const [webshopEmail, setWebshopEmail] = useState(initialSettings?.webshop_email || '')
  const [webshopPhone, setWebshopPhone] = useState(initialSettings?.webshop_phone || '')
  const [webshopFinancialEmail, setWebshopFinancialEmail] = useState(initialSettings?.webshop_financial_email || '')
  const [enableCustomerEmail, setEnableCustomerEmail] = useState(initialSettings?.webshop_enable_customer_email !== false)
  const [enableFinancialEmail, setEnableFinancialEmail] = useState(initialSettings?.webshop_enable_financial_email !== false)
  const [enableTeamEmail, setEnableTeamEmail] = useState(initialSettings?.webshop_enable_team_email !== false)
  const [bankIban, setBankIban] = useState(initialSettings?.bank_iban || 'BE59 7360 6413 2626')
  const [bankHolder, setBankHolder] = useState(initialSettings?.bank_holder || 'Scouts Kriko-M vzw')
  const [savingSettings, setSavingSettings] = useState(false)
  const [flashMessage, setFlashMessage] = useState<ToastState | null>(null)

  // Orders State (Direct geïnitialiseerd via SSR voor 0ms laadtijd!)
  const [orders, setOrders] = useState<AdminOrder[]>(initialOrders)
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null)

  // Shop Products State (Direct geïnitialiseerd via SSR voor 0ms laadtijd!)
  const [shopProducts, setShopProducts] = useState<ShopProduct[]>(() => initialShopProducts.map(withNormalizedStock))
  // Voorraad zoals ze in de database stond bij laden / laatste opslag. Het verschil met
  // shopProducts[].stock = de wijzigingen die de beheerder nog niet opsloeg.
  const [stockBaseline, setStockBaseline] = useState<Record<string, StockMap>>(() => stockBaselineFrom(initialShopProducts))
  const [savingProduct, setSavingProduct] = useState(false)
  const [uploadingProductPhoto, setUploadingProductPhoto] = useState(false)
  // Product dat open staat in het detailvenster
  const [editingProductId, setEditingProductId] = useState<string | null>(null)
  const [confirmDialog, setConfirmDialog] = useState<{ title?: string; message: string; confirmLabel?: string; danger?: boolean; onConfirm: () => void } | null>(null)

  // PortaalToast laat de melding zelf verdwijnen: hier geen eigen timer (die wiste nieuwere meldingen).
  const showNotification = useCallback((type: ToastState['type'], text: string) => {
    setFlashMessage({ type, text })
  }, [])

  // De server-componenten geven bestellingen en artikelen altijd mee (initialOrders /
  // initialShopProducts); hier wordt enkel opnieuw opgehaald na een mislukte wijziging.
  async function loadShopProductsFromServer(): Promise<ShopProduct[]> {
    const res = await fetch('/api/admin/shop-products', { cache: 'no-store' })
    if (!res.ok) throw new Error('Artikelen ophalen mislukt')
    const data = await res.json()
    if (!Array.isArray(data)) throw new Error('Artikelen ophalen mislukt')
    return data as ShopProduct[]
  }

  async function reloadShopProducts() {
    try {
      const fresh = sortShopProducts(await loadShopProductsFromServer())
      setShopProducts(fresh.map(withNormalizedStock))
      setStockBaseline(stockBaselineFrom(fresh))
    } catch (err) {
      console.error(err)
    }
  }

  // Optimistic status update: UI verandert onmiddellijk (0ms), server update in de achtergrond
  async function handleStatusChange(orderId: string, newStatus: 'niet_betaald' | 'betaald' | 'afgehaald') {
    const previousOrders = [...orders]
    setOrders(prev => prev.map(o => o.id === orderId ? { ...o, status: newStatus } : o))
    setUpdatingOrderId(orderId)

    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), 8000)

    try {
      const res = await fetch(`/api/admin/orders/${orderId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: newStatus }),
        signal: controller.signal,
      })
      clearTimeout(timeoutId)
      if (!res.ok) throw new Error('Status bijwerken mislukt')
    } catch (err: unknown) {
      clearTimeout(timeoutId)
      // Rollback naar vorige staat indien fout
      setOrders(previousOrders)
      showNotification('error', err instanceof Error ? err.message : 'Fout bij wijzigen status')
    } finally {
      clearTimeout(timeoutId)
      setUpdatingOrderId(null)
    }
  }

  function handleOrderDelete(orderId: string, orderRef: string) {
    setConfirmDialog({
      title: 'Bestelling verwijderen',
      message: `Weet je zeker dat je bestelling ${orderRef} wilt verwijderen? Dit kan niet ongedaan worden gemaakt.`,
      confirmLabel: 'Verwijderen',
      danger: true,
      onConfirm: async () => {
        setConfirmDialog(null)
        setUpdatingOrderId(orderId)
        try {
          const res = await fetch(`/api/admin/orders/${orderId}`, { method: 'DELETE' })
          if (!res.ok) throw new Error('Verwijderen mislukt')
          setOrders(prev => prev.filter(o => o.id !== orderId))
          showNotification('success', `Bestelling ${orderRef} verwijderd!`)
        } catch (err: unknown) {
          showNotification('error', err instanceof Error ? err.message : 'Fout bij verwijderen bestelling')
        } finally {
          setUpdatingOrderId(null)
        }
      },
    })
  }

  async function handleSaveSettings(): Promise<boolean> {
    setSavingSettings(true)
    try {
      const payload: Record<string, unknown> = {
        webshop_email: webshopEmail.trim(),
        webshop_phone: webshopPhone.trim(),
        webshop_financial_email: webshopFinancialEmail.trim(),
        webshop_enable_customer_email: enableCustomerEmail,
        webshop_enable_financial_email: enableFinancialEmail,
        webshop_enable_team_email: enableTeamEmail,
      }
      if (isGroepsleiding) {
        payload.bank_iban = bankIban.trim()
        payload.bank_holder = bankHolder.trim()
      }

      const res = await fetch('/api/admin/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      if (!res.ok) throw new Error('Opslaan van instellingen mislukt')
      showNotification('success', 'Webshop-instellingen opgeslagen.')
      return true
    } catch (err: unknown) {
      showNotification('error', err instanceof Error ? err.message : 'Fout bij opslaan')
      return false
    } finally {
      setSavingSettings(false)
    }
  }

  async function handleProductSave(productToSave: ShopProduct) {
    setSavingProduct(true)
    try {
      const isBadge = productToSave.category === 'kentekens'
      const parsedSizes = isBadge
        ? ['Standaard']
        : typeof productToSave.sizes === 'string'
          ? productToSave.sizes.split(',').map(s => s.trim()).filter(Boolean)
          : productToSave.sizes

      const res = await fetch('/api/admin/shop-products', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: productToSave.id,
          name: productToSave.name,
          price: productToSave.price,
          category: productToSave.category,
          sizes: parsedSizes,
          description: productToSave.description,
          image: productToSave.image,
          sort_order: productToSave.sort_order,
          // Geen `stock` meesturen: voorraad wordt enkel in de Voorraad-tab beheerd. Anders
          // overschreef een artikel opslaan de voorraad die intussen afgetrokken werd.
        }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.error || 'Opslaan mislukt')
      }
      const updatedProduct = await res.json() as ShopProduct
      setShopProducts(prev => prev.map(p => (p.id === updatedProduct.id ? withNormalizedStock(updatedProduct) : p)))
      setStockBaseline(prev => ({ ...prev, [updatedProduct.id]: normalizeStock(updatedProduct.stock) }))
      showNotification('success', `Artikel "${productToSave.name}" opgeslagen!`)
    } catch (err: unknown) {
      showNotification('error', err instanceof Error ? err.message : 'Fout bij opslaan')
    } finally {
      setSavingProduct(false)
    }
  }

  async function handleProductAdd() {
    setSavingProduct(true)
    try {
      const res = await fetch('/api/admin/shop-products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Nieuw Artikel',
          price: 15,
          category: 'kledij',
          sizes: ['S', 'M', 'L', 'XL'],
          description: '',
          // Nieuw artikel start verborgen: het verschijnt pas in de webwinkel als iemand
          // het bewust zichtbaar zet (na naam, prijs, maten en foto invullen).
          active: false,
        }),
      })
      if (!res.ok) throw new Error('Artikel aanmaken mislukt')
      let newProduct = await res.json() as ShopProduct
      if (newProduct.active !== false) {
        // Vangnet zolang de API `active` bij aanmaken negeert: meteen verbergen.
        const hideRes = await fetch('/api/admin/shop-products', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: newProduct.id, active: false }),
        })
        if (hideRes.ok) newProduct = await hideRes.json() as ShopProduct
        else showNotification('error', 'Let op: het nieuwe artikel kon niet verborgen worden en staat zichtbaar in de webwinkel.')
      }
      setShopProducts(prev => [withNormalizedStock(newProduct), ...prev])
      setStockBaseline(prev => ({ ...prev, [newProduct.id]: normalizeStock(newProduct.stock) }))
      setEditingProductId(newProduct.id)
      if (newProduct.active === false) {
        showNotification('success', 'Nieuw artikel toegevoegd. Het is nog verborgen in de webwinkel: zet het zichtbaar zodra het klaar is.')
      }
    } catch (err: unknown) {
      showNotification('error', err instanceof Error ? err.message : 'Fout bij toevoegen')
    } finally {
      setSavingProduct(false)
    }
  }

  async function handleToggleActive(product: ShopProduct) {
    const nextActive = product.active === false
    setSavingProduct(true)
    try {
      const res = await fetch('/api/admin/shop-products', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: product.id, active: nextActive }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.error || 'Wijzigen zichtbaarheid mislukt')
      }
      const updated = await res.json() as ShopProduct
      // Enkel `active` overnemen: niet-opgeslagen tekstwijzigingen in de editor blijven staan.
      setShopProducts(prev => prev.map(p => (p.id === product.id ? { ...p, active: updated.active } : p)))
      showNotification('success', updated.active === false
        ? `"${product.name}" is verborgen in de webwinkel.`
        : `"${product.name}" staat nu zichtbaar in de webwinkel.`)
    } catch (err: unknown) {
      showNotification('error', err instanceof Error ? err.message : 'Fout bij wijzigen zichtbaarheid')
    } finally {
      setSavingProduct(false)
    }
  }

  function handleProductDelete(id: string) {
    setConfirmDialog({
      title: 'Artikel verwijderen',
      message: 'Weet je zeker dat je dit artikel wilt verwijderen uit de webshop?',
      confirmLabel: 'Verwijderen',
      danger: true,
      onConfirm: async () => {
        setConfirmDialog(null)
        setSavingProduct(true)
        try {
          const res = await fetch(`/api/admin/shop-products?id=${id}`, { method: 'DELETE' })
          if (!res.ok) throw new Error('Verwijderen mislukt')
          setEditingProductId(null)
          setShopProducts(prev => {
            return prev.filter(p => p.id !== id)
          })
          showNotification('success', 'Artikel succesvol verwijderd uit de webshop!')
        } catch (err: unknown) {
          showNotification('error', err instanceof Error ? err.message : 'Fout bij verwijderen')
        } finally {
          setSavingProduct(false)
        }
      },
    })
  }

  async function handleProductPhotoUpload(e: React.ChangeEvent<HTMLInputElement>, product: ShopProduct) {
    const file = e.target.files?.[0]
    if (!file) return

    setUploadingProductPhoto(true)
    try {
      const formData = new FormData()
      formData.append('file', file)
      formData.append('type', 'shop-product-foto')
      formData.append('productId', product.id)
      if (product.image) formData.append('oldUrl', product.image)

      const res = await fetch('/api/admin/upload', { method: 'POST', body: formData })
      if (!res.ok) throw new Error('Uploaden foto mislukt')
      const data = await res.json()
      if (data.url) {
        await handleProductSave({ ...product, image: data.url })
      }
    } catch (err: unknown) {
      showNotification('error', err instanceof Error ? err.message : 'Fout bij uploaden foto')
    } finally {
      setUploadingProductPhoto(false)
    }
  }

  function handleRemoveProductPhoto(product: ShopProduct) {
    setConfirmDialog({
      title: 'Artikel foto verwijderen',
      message: 'Weet je zeker dat je deze artikel foto wilt verwijderen?',
      confirmLabel: 'Foto verwijderen',
      danger: true,
      onConfirm: async () => {
        setConfirmDialog(null)
        await handleProductSave({ ...product, image: '' })
      },
    })
  }

  // Stock & Sortering State & Handlers
  const [savingStockId, setSavingStockId] = useState<string | null>(null)
  const [stockSearchQuery, setStockSearchQuery] = useState('')
  const [movingProductId, setMovingProductId] = useState<string | null>(null)
  const [savingAllStock, setSavingAllStock] = useState(false)

  async function handleMoveProduct(productId: string, direction: 'up' | 'down', category: 'kledij' | 'kentekens') {
    const isBadgeCategory = category === 'kentekens'
    const categoryList = shopProducts
      .filter(p => isBadgeCategory ? p.category === 'kentekens' : p.category !== 'kentekens')
      .sort((a, b) => {
        const diff = (a.sort_order ?? 0) - (b.sort_order ?? 0)
        if (diff !== 0) return diff
        return a.id.localeCompare(b.id)
      })

    const currentIndex = categoryList.findIndex(p => p.id === productId)
    if (currentIndex === -1) return
    const targetIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1
    if (targetIndex < 0 || targetIndex >= categoryList.length) return

    setMovingProductId(productId)

    // Reorder array deterministically
    const reordered = [...categoryList]
    const [movedItem] = reordered.splice(currentIndex, 1)
    reordered.splice(targetIndex, 0, movedItem)

    // Assign sequential non-colliding order numbers (1..N for kledij, 100..M for kentekens)
    const baseOffset = isBadgeCategory ? 100 : 1
    const updates: { id: string; sort_order: number }[] = []
    const updatedOrderMap = new Map<string, number>()

    reordered.forEach((p, idx) => {
      const newOrder = baseOffset + idx
      updatedOrderMap.set(p.id, newOrder)
      if (p.sort_order !== newOrder) {
        updates.push({ id: p.id, sort_order: newOrder })
      }
    })

    // Instant optimistic update in local state
    setShopProducts(prev => sortShopProducts(prev.map(p => {
      if (updatedOrderMap.has(p.id)) {
        return { ...p, sort_order: updatedOrderMap.get(p.id)! }
      }
      return p
    })))

    try {
      if (updates.length > 0) {
        const res = await fetch('/api/admin/shop-products', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(updates),
        })
        if (!res.ok) throw new Error('Volgorde opslaan mislukt')
      }
    } catch (err) {
      console.error('Fout bij ordenen:', err)
      showNotification('error', 'De nieuwe volgorde kon niet opgeslagen worden. De volgorde uit de database wordt opnieuw getoond.')
      await reloadShopProducts()
    } finally {
      setMovingProductId(null)
    }
  }

  function handleStockValueChange(productId: string, sizeKey: string, val: number | 'inc' | 'dec') {
    setShopProducts(prev => prev.map(p => {
      if (p.id !== productId) return p
      const stockObj = { ...(p.stock || {}) }
      const current = typeof stockObj[sizeKey] === 'number' ? stockObj[sizeKey] : (Number(stockObj[sizeKey]) || 0)
      let next = current
      if (val === 'inc') next = current + 1
      else if (val === 'dec') next = Math.max(0, current - 1)
      else next = Math.max(0, Math.floor(val))

      stockObj[sizeKey] = next
      return { ...p, stock: stockObj }
    }))
  }

  function isStockDirty(p: ShopProduct): boolean {
    return changedStockKeys(stockBaseline[p.id] ?? {}, p.stock ?? {}).length > 0
  }
  const dirtyStockCount = shopProducts.filter(isStockDirty).length

  /**
   * Slaat de voorraad op van de gegeven artikels, maar enkel wat de beheerder wijzigde.
   * Vlak voor het opslaan halen we de actuele voorraad op en tellen we de wijziging
   * (nieuw − oorspronkelijk) daarbij op. Zo blijft een aftrek door een bestelling die
   * intussen op "afgehaald" kwam behouden.
   * Geeft terug hoeveel artikels opgeslagen werden en of er intussen iets veranderd was
   * in de database (adjusted), of null bij een fout (de foutmelding is dan al getoond).
   */
  async function saveStockChanges(productIds: string[]): Promise<{ saved: number; adjusted: boolean } | null> {
    const dirty = shopProducts.filter(p => productIds.includes(p.id) && isStockDirty(p))
    if (dirty.length === 0) return { saved: 0, adjusted: false }

    try {
      const fresh = await loadShopProductsFromServer()
      const freshById = new Map(fresh.map(p => [p.id, p]))

      const payload: { id: string; stock: StockMap }[] = []
      let adjustedForServerChanges = false
      for (const p of dirty) {
        const server = freshById.get(p.id)
        if (!server) continue // intussen verwijderd
        const edited = normalizeStock(p.stock)
        const merged = mergeStockEdits(server.stock, stockBaseline[p.id] ?? {}, edited)
        if (changedStockKeys(edited, merged).length > 0) adjustedForServerChanges = true
        payload.push({ id: p.id, stock: merged })
      }
      if (payload.length === 0) throw new Error('Deze artikels bestaan niet meer. Herlaad de pagina.')

      const res = await fetch('/api/admin/shop-products', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.error || 'Opslaan voorraad mislukt')
      }

      // Lokale stand gelijkzetten met wat nu in de database staat. Artikels met wijzigingen
      // die (nog) niet opgeslagen werden, houden hun wijzigingen.
      const savedById = new Map(payload.map(u => [u.id, u.stock]))
      const savedIds = new Set(savedById.keys())
      const untouched = (p: ShopProduct) => !savedIds.has(p.id) && !isStockDirty(p)
      setShopProducts(prev => prev.map(p => {
        if (savedById.has(p.id)) return { ...p, stock: savedById.get(p.id) }
        const server = freshById.get(p.id)
        return server && untouched(p) ? { ...p, stock: normalizeStock(server.stock) } : p
      }))
      setStockBaseline(prev => {
        const next = { ...prev }
        for (const p of shopProducts) {
          if (savedById.has(p.id)) next[p.id] = savedById.get(p.id)!
          else if (freshById.has(p.id) && untouched(p)) next[p.id] = normalizeStock(freshById.get(p.id)!.stock)
        }
        return next
      })

      return { saved: payload.length, adjusted: adjustedForServerChanges }
    } catch (err: unknown) {
      showNotification('error', err instanceof Error ? err.message : 'Fout bij opslaan voorraad')
      return null
    }
  }

  const ADJUSTED_NOTE = ' Bestellingen die intussen afgehaald of teruggezet werden, zijn meegerekend.'

  async function handleSaveStock(product: ShopProduct) {
    if (!isStockDirty(product)) {
      showNotification('info', `Geen wijzigingen in de voorraad van "${product.name}".`)
      return
    }
    setSavingStockId(product.id)
    try {
      const result = await saveStockChanges([product.id])
      if (result && result.saved > 0) {
        showNotification('success', `Voorraad voor "${product.name}" opgeslagen!${result.adjusted ? ADJUSTED_NOTE : ''}`)
      }
    } finally {
      setSavingStockId(null)
    }
  }

  async function handleSaveAllStock() {
    if (dirtyStockCount === 0) {
      showNotification('info', 'Er zijn geen voorraadwijzigingen om op te slaan.')
      return
    }
    setSavingAllStock(true)
    try {
      const result = await saveStockChanges(shopProducts.map(p => p.id))
      if (result && result.saved > 0) {
        const n = result.saved
        showNotification('success', `Voorraad van ${n} ${n === 1 ? 'artikel' : 'artikels'} opgeslagen!${result.adjusted ? ADJUSTED_NOTE : ''}`)
      }
    } finally {
      setSavingAllStock(false)
    }
  }

  /** Niet-opgeslagen voorraadwijzigingen terugdraaien naar de laatst bewaarde stand. */
  function discardStockChanges() {
    setShopProducts(prev => prev.map(p => (isStockDirty(p) ? { ...p, stock: { ...(stockBaseline[p.id] ?? {}) } } : p)))
  }

  // ================================================================
  // BESTELLINGEN
  // ================================================================
  const [orderFilter, setOrderFilter] = useState<OrderFilter>(() => {
    const allowed: OrderFilter[] = ['open', 'niet_betaald', 'betaald', 'afgehaald', 'alle']
    return allowed.includes(initialStatus as OrderFilter) ? (initialStatus as OrderFilter) : 'open'
  })
  const [orderQuery, setOrderQuery] = useState('')
  const [expandedOrderIds, setExpandedOrderIds] = useState<string[]>([])

  const orderCounts = useMemo(() => {
    const c = { open: 0, niet_betaald: 0, betaald: 0, afgehaald: 0, alle: orders.length }
    for (const o of orders) {
      const st = normalizeStatus(o.status)
      c[st]++
      if (st !== 'afgehaald') c.open++
    }
    return c
  }, [orders])

  const visibleOrders = useMemo(() => {
    const q = orderQuery.trim().toLowerCase()
    return orders.filter(o => {
      const st = normalizeStatus(o.status)
      if (orderFilter === 'open' && st === 'afgehaald') return false
      if (orderFilter !== 'open' && orderFilter !== 'alle' && st !== orderFilter) return false
      if (!q) return true
      return [orderRefOf(o), o.customer_name, o.child_name, o.email, o.phone]
        .some(v => (v ?? '').toLowerCase().includes(q))
    })
  }, [orders, orderFilter, orderQuery])

  function changeOrderFilter(next: OrderFilter) {
    setOrderFilter(next)
    const url = new URL(window.location.href)
    if (next === 'open') url.searchParams.delete('status')
    else url.searchParams.set('status', next)
    window.history.replaceState(null, '', url)
  }

  function toggleOrder(id: string) {
    setExpandedOrderIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]))
  }

  function renderStatusMenu(ord: AdminOrder) {
    const cur = normalizeStatus(ord.status)
    const isCash = ord.payment_method === 'cash'
    const options: OrderStatus[] = isCash ? ['niet_betaald', 'afgehaald'] : ['niet_betaald', 'betaald', 'afgehaald']
    const busy = updatingOrderId === ord.id
    return (
      <PopoverMenu
        label={`Status van ${orderRefOf(ord)} wijzigen`}
        buttonClassName={`p-badge p-badge--btn ${STATUS_BADGE[cur]}`}
        trigger={busy
          ? <><i className="fa-solid fa-spinner fa-spin" /> Bezig…</>
          : <>{statusLabel(cur, isCash)} <i className="fa-solid fa-chevron-down" style={{ fontSize: '0.6rem' }} /></>}
      >
        {close => (
          <>
            {options.map(opt => (
              <button
                key={opt}
                type="button"
                className={`p-menu-item${opt === cur ? ' is-active' : ''}`}
                onClick={() => { close(); if (opt !== cur) handleStatusChange(ord.id, opt) }}
              >
                <span className={`p-status-dot p-status-dot--${opt}`} /> {statusLabel(opt, isCash)}
                {opt === cur && <i className="fa-solid fa-check" style={{ marginLeft: 'auto' }} />}
              </button>
            ))}
          </>
        )}
      </PopoverMenu>
    )
  }

  function renderOrder(ord: AdminOrder) {
    const ref = orderRefOf(ord)
    const isCash = ord.payment_method === 'cash'
    const items = Array.isArray(ord.items) ? ord.items : []
    const itemCount = items.reduce((n, it) => n + (it.quantity || 0), 0)
    const open = expandedOrderIds.includes(ord.id)
    return (
      <li key={ord.id} className={`p-order${open ? ' is-open' : ''}`}>
        <div className="p-order-head">
          <button type="button" className="p-order-toggle" onClick={() => toggleOrder(ord.id)} aria-expanded={open}>
            <span className="p-order-ref">{ref}</span>
            <span className="p-order-name">
              <strong className="p-truncate">{ord.customer_name}</strong>
              {ord.child_name && <span className="p-truncate">voor {ord.child_name}{ord.child_tak ? ` (${ord.child_tak})` : ''}</span>}
            </span>
            <span className="p-order-date">{formatOrderDate(ord.created_at)}</span>
            <span className="p-order-items">{itemCount} {itemCount === 1 ? 'stuk' : 'stuks'}</span>
            <span className="p-order-pay" title={isCash ? 'Cash of Payconiq bij afhalen' : 'Overschrijving'}>
              <i className={`fa-solid ${isCash ? 'fa-money-bill-wave' : 'fa-building-columns'}`} />
              <span className="p-hide-phone">{isCash ? 'Cash' : 'Overschrijving'}</span>
            </span>
            <strong className="p-order-total">{formatPrice(ord.total || 0)}</strong>
          </button>
          <div className="p-order-status">{renderStatusMenu(ord)}</div>
          <PopoverMenu label={`Acties voor ${ref}`}>
            {close => (
              <>
                {ord.phone && (
                  <a className="p-menu-item" href={`tel:${ord.phone.replace(/\s+/g, '')}`} onClick={close}>
                    <i className="fa-solid fa-phone" /> Bellen
                  </a>
                )}
                {ord.phone && (
                  <a className="p-menu-item" href={getWhatsAppUrl(ord.phone, ref)} target="_blank" rel="noopener noreferrer" onClick={close}>
                    <i className="fa-brands fa-whatsapp" /> WhatsApp
                  </a>
                )}
                {ord.email && (
                  <a className="p-menu-item" href={`mailto:${ord.email}?subject=${encodeURIComponent(`Bestelling ${ref}`)}`} onClick={close}>
                    <i className="fa-regular fa-envelope" /> E-mail sturen
                  </a>
                )}
                <button type="button" className="p-menu-item p-menu-item--danger" onClick={() => { close(); handleOrderDelete(ord.id, ref) }}>
                  <i className="fa-regular fa-trash-can" /> Verwijderen
                </button>
              </>
            )}
          </PopoverMenu>
        </div>
        {open && (
          <div className="p-order-body">
            <div className="p-order-contact">
              {ord.phone && (
                <span className="p-row">
                  <i className="fa-solid fa-phone" />
                  <a href={`tel:${ord.phone.replace(/\s+/g, '')}`}>{ord.phone}</a>
                  <a className="p-btn p-btn--sm p-btn--whatsapp" href={getWhatsAppUrl(ord.phone, ref)} target="_blank" rel="noopener noreferrer">
                    <i className="fa-brands fa-whatsapp" /> WhatsApp
                  </a>
                </span>
              )}
              {ord.email ? (
                <span className="p-row"><i className="fa-regular fa-envelope" /><CopyButton text={ord.email} variant="inline">{ord.email}</CopyButton></span>
              ) : (
                <span className="p-row p-muted"><i className="fa-regular fa-envelope" /> Geen e-mailadres</span>
              )}
              <span className="p-row p-muted">
                <i className={`fa-solid ${isCash ? 'fa-money-bill-wave' : 'fa-building-columns'}`} />
                {isCash ? 'Betaalt cash of met Payconiq bij afhalen' : `Overschrijving met mededeling ${ref}`}
              </span>
            </div>
            <table className="p-order-lines">
              <tbody>
                {items.map((it, idx) => (
                  <tr key={idx}>
                    <td className="is-num" style={{ width: 36 }}>{it.quantity}×</td>
                    <td>
                      {it.name}
                      {it.size && it.size !== '-' && it.size !== 'Standaard' && <span className="p-muted"> · {it.size}</span>}
                    </td>
                    <td className="is-num">{formatPrice(it.price * it.quantity)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td />
                  <td>Totaal</td>
                  <td className="is-num">{formatPrice(ord.total || 0)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </li>
    )
  }

  // ================================================================
  // PRODUCTEN (artikelen + voorraad)
  // ================================================================
  const productQuery = stockSearchQuery.trim().toLowerCase()
  const productGroups: { id: 'kledij' | 'kentekens'; label: string; list: ShopProduct[] }[] = ([
    { id: 'kledij', label: 'Kledij', list: shopProducts.filter(p => p.category !== 'kentekens') },
    { id: 'kentekens', label: 'Kentekens', list: shopProducts.filter(p => p.category === 'kentekens') },
  ] as const).map(g => ({
    ...g,
    list: [...g.list]
      .sort((a, b) => ((a.sort_order ?? 0) - (b.sort_order ?? 0)) || a.id.localeCompare(b.id))
      .filter(p => !productQuery || p.name.toLowerCase().includes(productQuery)),
  }))

  function stockClass(qty: number) {
    return qty === 0 ? ' is-out' : qty < 6 ? ' is-low' : ''
  }

  function renderStockInputs(product: ShopProduct, large = false) {
    const keys = stockKeysForProduct(product.sizes, product.category === 'kentekens')
    const baseline = stockBaseline[product.id] ?? {}
    return (
      <div className={`p-stock${large ? ' p-stock--large' : ''}`}>
        {keys.map(k => {
          const qty = readStock(product.stock, k)
          const changed = qty !== readStock(baseline, k)
          return (
            <label key={k} className={`p-stock-cell${stockClass(qty)}${changed ? ' is-changed' : ''}`} title={`${product.name} · ${sizeLabel(k)}`}>
              <span className="p-stock-size">{shortSize(k)}</span>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                value={qty}
                onFocus={e => e.target.select()}
                onChange={e => handleStockValueChange(product.id, k, parseInt(e.target.value, 10) || 0)}
                aria-label={`Voorraad ${product.name} ${sizeLabel(k)}`}
              />
            </label>
          )
        })}
      </div>
    )
  }

  function renderProductRow(product: ShopProduct, idx: number, group: { id: 'kledij' | 'kentekens'; list: ShopProduct[] }) {
    const keys = stockKeysForProduct(product.sizes, product.category === 'kentekens')
    const total = keys.reduce((n, k) => n + readStock(product.stock, k), 0)
    const hidden = product.active === false
    return (
      <li key={product.id} className={`p-product${hidden ? ' is-hidden' : ''}`}>
        <button type="button" className="p-product-main" onClick={() => setEditingProductId(product.id)} title="Product bewerken">
          <span className="p-product-thumb">
            {product.image
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={product.image} alt="" />
              : <i className={`fa-solid ${product.category === 'kentekens' ? 'fa-certificate' : 'fa-shirt'}`} />}
          </span>
          <span className="p-product-text">
            <strong className="p-truncate">{product.name}</strong>
            <span>
              {formatPrice(product.price)}
              {hidden && <span className="p-badge p-badge--neutral" style={{ marginLeft: 6 }}><i className="fa-solid fa-eye-slash" /> Verborgen</span>}
            </span>
          </span>
        </button>
        {renderStockInputs(product)}
        <span className={`p-product-total${stockClass(total)}`} title="Totale voorraad">{total}</span>
        <PopoverMenu label={`Acties voor ${product.name}`}>
          {close => (
            <>
              <button type="button" className="p-menu-item" onClick={() => { close(); setEditingProductId(product.id) }}>
                <i className="fa-solid fa-pen" /> Bewerken
              </button>
              <button type="button" className="p-menu-item" onClick={() => { close(); handleToggleActive(product) }} disabled={savingProduct}>
                <i className={`fa-solid ${hidden ? 'fa-eye' : 'fa-eye-slash'}`} /> {hidden ? 'Tonen in webwinkel' : 'Verbergen in webwinkel'}
              </button>
              <button type="button" className="p-menu-item" disabled={idx === 0 || movingProductId === product.id} onClick={() => { close(); handleMoveProduct(product.id, 'up', group.id) }}>
                <i className="fa-solid fa-arrow-up" /> Omhoog
              </button>
              <button type="button" className="p-menu-item" disabled={idx === group.list.length - 1 || movingProductId === product.id} onClick={() => { close(); handleMoveProduct(product.id, 'down', group.id) }}>
                <i className="fa-solid fa-arrow-down" /> Omlaag
              </button>
            </>
          )}
        </PopoverMenu>
      </li>
    )
  }

  const editingProduct = shopProducts.find(p => p.id === editingProductId) ?? null

  // ================================================================
  // WEBSHOP-INSTELLINGEN
  // ================================================================
  const settingsSnapshot = JSON.stringify([webshopEmail, webshopPhone, webshopFinancialEmail, enableCustomerEmail, enableFinancialEmail, enableTeamEmail, bankIban, bankHolder])
  const [savedSettingsSnapshot, setSavedSettingsSnapshot] = useState(settingsSnapshot)
  const settingsDirty = settingsSnapshot !== savedSettingsSnapshot

  function discardSettings() {
    const [e, ph, fe, c, f, t, iban, holder] = JSON.parse(savedSettingsSnapshot) as [string, string, string, boolean, boolean, boolean, string, string]
    setWebshopEmail(e); setWebshopPhone(ph); setWebshopFinancialEmail(fe)
    setEnableCustomerEmail(c); setEnableFinancialEmail(f); setEnableTeamEmail(t)
    setBankIban(iban); setBankHolder(holder)
  }

  async function saveSettings() {
    const snapshot = settingsSnapshot
    if (await handleSaveSettings()) setSavedSettingsSnapshot(snapshot)
  }

  function renderSwitchCard(opts: {
    icon: string
    title: string
    text: string
    checked: boolean
    onToggle: () => void
    offWarning: string
    children?: React.ReactNode
  }) {
    return (
      <section className="p-card p-section">
        <div className="p-switch-row">
          <span className="p-switch-icon"><i className={opts.icon} /></span>
          <div className="p-switch-text">
            <h2 className="p-section-title">{opts.title}</h2>
            <p className="p-section-sub">{opts.text}</p>
          </div>
          <button type="button" role="switch" aria-checked={opts.checked} aria-label={opts.title} className="p-switch" onClick={opts.onToggle}>
            <span />
          </button>
        </div>
        {opts.children}
        {!opts.checked && (
          <div className="p-alert p-alert--warning"><i className="fa-solid fa-triangle-exclamation" /><span>{opts.offWarning}</span></div>
        )}
      </section>
    )
  }

  return (
    <div className={`p-page${activeTab === 'instellingen' ? ' p-page--narrow' : ''}`}>
      {/* ======================== BESTELLINGEN ======================== */}
      {activeTab === 'bestellingen' && (
        <>
          <div className="p-toolbar">
            <Tabs
              label="Filter op status"
              value={orderFilter}
              onChange={changeOrderFilter}
              tabs={[
                { id: 'open', label: 'Open', count: orderCounts.open },
                { id: 'niet_betaald', label: 'Niet betaald', count: orderCounts.niet_betaald },
                { id: 'betaald', label: 'Betaald', count: orderCounts.betaald },
                { id: 'afgehaald', label: 'Afgehaald', count: orderCounts.afgehaald },
                { id: 'alle', label: 'Alle', count: orderCounts.alle },
              ]}
            />
            <div className="p-search" style={{ flex: '1 1 220px', maxWidth: 360 }}>
              <i className="fa-solid fa-magnifying-glass" aria-hidden="true" />
              <input
                className="p-input"
                type="search"
                value={orderQuery}
                onChange={e => setOrderQuery(e.target.value)}
                placeholder="Zoek op naam, KM-nummer…"
                aria-label="Zoeken in bestellingen"
              />
            </div>
          </div>

          {orders.length === 0 ? (
            <EmptyState icon="fa-solid fa-receipt" title="Nog geen bestellingen" text="Bestellingen uit de webwinkel verschijnen hier meteen." />
          ) : visibleOrders.length === 0 ? (
            <EmptyState
              icon={orderQuery ? 'fa-solid fa-magnifying-glass' : 'fa-solid fa-check'}
              title={orderQuery ? `Niets gevonden voor "${orderQuery}"` : orderFilter === 'open' ? 'Alles is afgehandeld' : 'Geen bestellingen met deze status'}
            />
          ) : (
            <ul className="p-card p-card--flush p-orders">
              <li className="p-order p-order--header" aria-hidden="true">
                <div className="p-order-head">
                  <span className="p-order-toggle">
                    <span className="p-order-ref">Nummer</span>
                    <span className="p-order-name">Naam</span>
                    <span className="p-order-date">Besteld</span>
                    <span className="p-order-items">Aantal</span>
                    <span className="p-order-pay">Betaling</span>
                    <span className="p-order-total">Totaal</span>
                  </span>
                  <span className="p-order-status">Status</span>
                  <span style={{ width: 32 }} />
                </div>
              </li>
              {visibleOrders.map(renderOrder)}
            </ul>
          )}
        </>
      )}

      {/* ======================== PRODUCTEN ======================== */}
      {(activeTab === 'artikelen' || activeTab === 'stock') && (
        <>
          <TopbarActions>
            <button type="button" className="p-btn p-btn--primary" onClick={handleProductAdd} disabled={savingProduct}>
              <IconLabel icon="fa-solid fa-plus" label="Product" />
            </button>
          </TopbarActions>

          <div className="p-toolbar">
            <div className="p-search" style={{ flex: '1 1 220px', maxWidth: 360 }}>
              <i className="fa-solid fa-magnifying-glass" aria-hidden="true" />
              <input
                className="p-input"
                type="search"
                value={stockSearchQuery}
                onChange={e => setStockSearchQuery(e.target.value)}
                placeholder="Zoek een product…"
                aria-label="Zoeken in producten"
              />
            </div>
            <span className="p-legend p-hide-phone">
              <span className="p-legend-dot is-out" /> uitverkocht
              <span className="p-legend-dot is-low" /> minder dan 6
            </span>
          </div>

          {productGroups.map(group => (
            <section key={group.id} className="p-section">
              <div className="p-section-head">
                <h2 className="p-section-title">{group.label} <span className="p-badge p-badge--neutral">{group.list.length}</span></h2>
              </div>
              {group.list.length === 0 ? (
                <p className="p-section-sub">{productQuery ? 'Geen producten gevonden.' : 'Nog geen producten.'}</p>
              ) : (
                <ul className="p-card p-card--flush p-products">
                  {group.list.map((product, idx) => renderProductRow(product, idx, group))}
                </ul>
              )}
            </section>
          ))}

          <SaveBar
            visible={dirtyStockCount > 0}
            text={`Voorraad van ${dirtyStockCount} ${dirtyStockCount === 1 ? 'product' : 'producten'} gewijzigd`}
            saving={savingAllStock}
            onSave={handleSaveAllStock}
            onCancel={discardStockChanges}
          />

          {editingProduct && (
            <ProductModal
              key={editingProduct.id}
              product={editingProduct}
              saving={savingProduct}
              uploadingPhoto={uploadingProductPhoto}
              stockEditor={renderStockInputs(editingProduct, true)}
              stockDirty={isStockDirty(editingProduct)}
              savingStock={savingStockId === editingProduct.id}
              onSaveStock={() => handleSaveStock(editingProduct)}
              onSave={draft => handleProductSave(draft)}
              onToggleActive={() => handleToggleActive(editingProduct)}
              onUploadPhoto={(e, draft) => handleProductPhotoUpload(e, draft)}
              onRemovePhoto={draft => handleRemoveProductPhoto(draft)}
              onDelete={() => handleProductDelete(editingProduct.id)}
              onClose={() => setEditingProductId(null)}
            />
          )}
        </>
      )}

      {/* ======================== INSTELLINGEN ======================== */}
      {activeTab === 'instellingen' && (
        <>
          {renderSwitchCard({
            icon: 'fa-solid fa-envelope-circle-check',
            title: 'Bevestigingsmail naar de koper',
            text: 'De koper krijgt een bevestiging met het bestelnummer (KM-…) en de betaalinfo.',
            checked: enableCustomerEmail,
            onToggle: () => setEnableCustomerEmail(v => !v),
            offWarning: 'Kopers krijgen geen bevestigingsmail.',
          })}
          {renderSwitchCard({
            icon: 'fa-solid fa-envelope',
            title: 'Melding naar het webshopteam',
            text: 'Bij elke nieuwe bestelling, om de artikelen klaar te leggen.',
            checked: enableTeamEmail,
            onToggle: () => setEnableTeamEmail(v => !v),
            offWarning: 'Het webshopteam krijgt geen melding van nieuwe bestellingen.',
            children: (
              <div className="p-form">
                <label className="p-field">
                  <span className="p-field-label">E-mailadres webshopteam</span>
                  <input className="p-input" type="email" value={webshopEmail} onChange={e => setWebshopEmail(e.target.value)} disabled={!enableTeamEmail} />
                </label>
                <label className="p-field">
                  <span className="p-field-label">Gsm uniformverantwoordelijke</span>
                  <input className="p-input" type="tel" inputMode="tel" value={webshopPhone} onChange={e => setWebshopPhone(e.target.value)} />
                  <span className="p-field-hint">Staat in de bevestiging voor vragen over het afhalen.</span>
                </label>
              </div>
            ),
          })}
          {renderSwitchCard({
            icon: 'fa-solid fa-file-invoice-dollar',
            title: 'Melding naar financieel',
            text: 'Bij een bestelling met overschrijving, om de betaling te controleren.',
            checked: enableFinancialEmail,
            onToggle: () => setEnableFinancialEmail(v => !v),
            offWarning: 'Financieel krijgt geen melding van nieuwe overschrijvingen.',
            children: (
              <label className="p-field">
                <span className="p-field-label">E-mailadres financieel</span>
                <input className="p-input" type="email" value={webshopFinancialEmail} onChange={e => setWebshopFinancialEmail(e.target.value)} disabled={!enableFinancialEmail} />
              </label>
            ),
          })}
          <section className="p-card p-section">
            <div className="p-switch-row">
              <span className="p-switch-icon"><i className="fa-solid fa-building-columns" /></span>
              <div className="p-switch-text">
                <h2 className="p-section-title">Rekeningnummer</h2>
                <p className="p-section-sub">Staat in de bevestigingsmail, de bestel-pdf en op de website.</p>
              </div>
              {!isGroepsleiding && <span className="p-badge p-badge--neutral"><i className="fa-solid fa-lock" /> Groepsleiding</span>}
            </div>
            <div className="p-form">
              <label className="p-field">
                <span className="p-field-label">IBAN</span>
                <input className="p-input" value={bankIban} onChange={e => setBankIban(e.target.value)} disabled={!isGroepsleiding} />
              </label>
              <label className="p-field">
                <span className="p-field-label">Begunstigde</span>
                <input className="p-input" value={bankHolder} onChange={e => setBankHolder(e.target.value)} disabled={!isGroepsleiding} />
              </label>
            </div>
          </section>
          <SaveBar visible={settingsDirty} saving={savingSettings} onSave={saveSettings} onCancel={discardSettings} />
        </>
      )}

      {confirmDialog && (
        <ConfirmDialog
          title={confirmDialog.title}
          message={confirmDialog.message}
          confirmLabel={confirmDialog.confirmLabel}
          danger={confirmDialog.danger}
          onConfirm={confirmDialog.onConfirm}
          onCancel={() => setConfirmDialog(null)}
        />
      )}
      <PortaalToast toast={flashMessage} onClose={() => setFlashMessage(null)} />
    </div>
  )
}

/** Detailvenster van een product: gegevens (met eigen concept) en voorraad. */
function ProductModal({
  product,
  saving,
  uploadingPhoto,
  stockEditor,
  stockDirty,
  savingStock,
  onSaveStock,
  onSave,
  onToggleActive,
  onUploadPhoto,
  onRemovePhoto,
  onDelete,
  onClose,
}: {
  product: ShopProduct
  saving: boolean
  uploadingPhoto: boolean
  stockEditor: React.ReactNode
  stockDirty: boolean
  savingStock: boolean
  onSaveStock: () => void
  onSave: (draft: ShopProduct) => Promise<void>
  onToggleActive: () => void
  onUploadPhoto: (e: React.ChangeEvent<HTMLInputElement>, draft: ShopProduct) => void
  onRemovePhoto: (draft: ShopProduct) => void
  onDelete: () => void
  onClose: () => void
}) {
  const [tab, setTab] = useState<'gegevens' | 'voorraad'>('gegevens')
  const [draft, setDraft] = useState<ShopProduct>(() => ({
    ...product,
    sizes: Array.isArray(product.sizes) ? product.sizes.join(', ') : (product.sizes ?? ''),
  }))
  const isBadge = draft.category === 'kentekens'
  const hidden = product.active === false
  // De foto wordt meteen opgeslagen: altijd die van het product zelf gebruiken.
  const withImage = { ...draft, image: product.image }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    await onSave(withImage)
  }

  return (
    <PortaalModal
      title={product.name || 'Product'}
      size="lg"
      onClose={onClose}
      headerExtra={<Tabs label="Onderdeel" value={tab} onChange={setTab} tabs={[{ id: 'gegevens', label: 'Gegevens' }, { id: 'voorraad', label: 'Voorraad' }]} />}
      footer={tab === 'gegevens' ? (
        <>
          <button type="button" className="p-btn p-btn--danger-ghost" onClick={onDelete}>
            <i className="fa-regular fa-trash-can" /> <span className="p-btn-label">Verwijderen</span>
          </button>
          <span className="p-modal-foot-spacer" />
          <button type="button" className="p-btn p-btn--ghost" onClick={onClose}>Sluiten</button>
          <button type="submit" form="product-form" className="p-btn p-btn--primary" disabled={saving}>{saving ? 'Bezig…' : 'Opslaan'}</button>
        </>
      ) : (
        <>
          <span className="p-modal-foot-spacer" />
          <button type="button" className="p-btn p-btn--ghost" onClick={onClose}>Sluiten</button>
          <button type="button" className="p-btn p-btn--primary" onClick={onSaveStock} disabled={savingStock || !stockDirty}>
            {savingStock ? 'Bezig…' : 'Voorraad opslaan'}
          </button>
        </>
      )}
    >
      {tab === 'gegevens' ? (
        <form id="product-form" onSubmit={submit} className="p-form">
          <div className="p-switch-row p-card" style={{ padding: 12 }}>
            <div className="p-switch-text">
              <strong>{hidden ? 'Verborgen in de webwinkel' : 'Zichtbaar in de webwinkel'}</strong>
              <span className="p-section-sub">{hidden ? 'Ouders zien dit product niet.' : 'Ouders kunnen dit product bestellen.'}</span>
            </div>
            <button type="button" role="switch" aria-checked={!hidden} aria-label="Zichtbaar in de webwinkel" className="p-switch" onClick={onToggleActive} disabled={saving}>
              <span />
            </button>
          </div>

          <div className="p-product-photo">
            <span className={`p-product-photo-img${isBadge ? ' is-square' : ''}`}>
              {product.image
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={product.image} alt="" />
                : <i className={`fa-solid ${isBadge ? 'fa-certificate' : 'fa-shirt'}`} />}
            </span>
            <div className="p-col" style={{ gap: 8 }}>
              <label className={`p-btn p-btn--secondary p-btn--sm${uploadingPhoto ? ' is-disabled' : ''}`}>
                <i className={uploadingPhoto ? 'fa-solid fa-spinner fa-spin' : 'fa-solid fa-upload'} />
                {uploadingPhoto ? 'Bezig…' : product.image ? 'Andere foto' : 'Foto toevoegen'}
                <input type="file" accept="image/*" hidden disabled={uploadingPhoto} onChange={e => onUploadPhoto(e, withImage)} />
              </label>
              {product.image && (
                <button type="button" className="p-btn p-btn--ghost p-btn--sm" onClick={() => onRemovePhoto(withImage)}>
                  <i className="fa-regular fa-trash-can" /> Foto verwijderen
                </button>
              )}
              <span className="p-field-hint">{isBadge ? 'Vierkant (1:1)' : 'Liggend (3:2)'}</span>
            </div>
          </div>

          <label className="p-field">
            <span className="p-field-label">Naam</span>
            <input className="p-input" required value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} />
          </label>
          <div className="p-form-row">
            <label className="p-field">
              <span className="p-field-label">Categorie</span>
              <select className="p-input" value={draft.category || 'kledij'} onChange={e => setDraft({ ...draft, category: e.target.value })}>
                <option value="kledij">Kledij</option>
                <option value="kentekens">Kentekens</option>
              </select>
            </label>
            <label className="p-field">
              <span className="p-field-label">Prijs (€)</span>
              <input className="p-input" type="number" inputMode="decimal" min={0} step="0.5" value={draft.price} onChange={e => setDraft({ ...draft, price: parseFloat(e.target.value) || 0 })} />
            </label>
          </div>
          {!isBadge && (
            <label className="p-field">
              <span className="p-field-label">Maten</span>
              <input className="p-input" value={typeof draft.sizes === 'string' ? draft.sizes : ''} onChange={e => setDraft({ ...draft, sizes: e.target.value })} placeholder="bv. S, M, L, XL of 6j, 8j, 10j" />
              <span className="p-field-hint">Gescheiden door komma&apos;s.</span>
            </label>
          )}
          <label className="p-field">
            <span className="p-field-label">Omschrijving</span>
            <textarea className="p-input" rows={3} value={draft.description || ''} onChange={e => setDraft({ ...draft, description: e.target.value })} />
          </label>
        </form>
      ) : (
        <div className="p-form">
          <p className="p-section-sub" style={{ margin: 0 }}>Aantal stuks per maat. Afgehaalde bestellingen worden automatisch afgetrokken.</p>
          {stockEditor}
        </div>
      )}
    </PortaalModal>
  )
}
