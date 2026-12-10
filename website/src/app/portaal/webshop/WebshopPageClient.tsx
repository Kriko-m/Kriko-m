'use client'

import { useState, useEffect, useCallback } from 'react'
import { Settings } from '@/lib/types'
import CopyButton from '@/components/CopyButton'
import ConfirmDialog from '../_components/ConfirmDialog'
import PortaalToast, { ToastState } from '../_components/PortaalToast'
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
  const [openActionMenuId, setOpenActionMenuId] = useState<string | null>(null)
  const [openStatusMenuId, setOpenStatusMenuId] = useState<string | null>(null)

  // Shop Products State (Direct geïnitialiseerd via SSR voor 0ms laadtijd!)
  const [shopProducts, setShopProducts] = useState<ShopProduct[]>(() => initialShopProducts.map(withNormalizedStock))
  // Voorraad zoals ze in de database stond bij laden / laatste opslag. Het verschil met
  // shopProducts[].stock = de wijzigingen die de beheerder nog niet opsloeg.
  const [stockBaseline, setStockBaseline] = useState<Record<string, StockMap>>(() => stockBaselineFrom(initialShopProducts))
  const [selectedProductId, setSelectedProductId] = useState<string | null>(
    initialShopProducts.length > 0 ? initialShopProducts[0].id : null
  )
  const [savingProduct, setSavingProduct] = useState(false)
  const [uploadingProductPhoto, setUploadingProductPhoto] = useState(false)
  const [confirmDialog, setConfirmDialog] = useState<{ title?: string; message: string; confirmLabel?: string; danger?: boolean; onConfirm: () => void } | null>(null)

  // PortaalToast laat de melding zelf verdwijnen: hier geen eigen timer (die wiste nieuwere meldingen).
  const showNotification = useCallback((type: ToastState['type'], text: string) => {
    setFlashMessage({ type, text })
  }, [])

  // Close open action menu or status menu on outside click
  useEffect(() => {
    if (!openActionMenuId && !openStatusMenuId) return
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement
      if (!target.closest('.order-action-menu-container')) {
        setOpenActionMenuId(null)
      }
      if (!target.closest('.order-status-menu-container')) {
        setOpenStatusMenuId(null)
      }
    }
    window.addEventListener('click', handleClickOutside)
    return () => window.removeEventListener('click', handleClickOutside)
  }, [openActionMenuId, openStatusMenuId])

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
      if (fresh.length > 0) setSelectedProductId(prev => prev ?? fresh[0].id)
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
    setOpenActionMenuId(null)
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

  async function handleSaveSettings() {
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
      showNotification('success', 'Webshop instellingen succesvol opgeslagen!')
    } catch (err: unknown) {
      showNotification('error', err instanceof Error ? err.message : 'Fout bij opslaan')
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
      setSelectedProductId(newProduct.id)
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
          setShopProducts(prev => {
            const next = prev.filter(p => p.id !== id)
            if (next.length > 0) setSelectedProductId(next[0].id)
            return next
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
  const [stockFilter, setStockFilter] = useState<'all' | 'kledij' | 'kentekens'>('all')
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

  // State for expanded completed orders
  const [expandedCompletedIds, setExpandedCompletedIds] = useState<string[]>([])

  const toggleCompletedOrderExpand = (orderId: string) => {
    setExpandedCompletedIds(prev =>
      prev.includes(orderId) ? prev.filter(id => id !== orderId) : [...prev, orderId]
    )
  }

  // Split orders into active and completed
  const activeOrders = orders.filter(o => normalizeStatus(o.status) !== 'afgehaald')
  const completedOrders = orders.filter(o => normalizeStatus(o.status) === 'afgehaald')

  const renderOrderCard = (ord: AdminOrder, isCompletedSection = false) => {
    const curStatus = normalizeStatus(ord.status)
    const isCash = ord.payment_method === 'cash'
    const orderRef = ord.order_ref || (ord.order_number ? `KM-${String(ord.order_number).padStart(4, '0')}` : `KM-${ord.id.slice(0, 6)}`)
    const itemsList = Array.isArray(ord.items) ? ord.items : []

    const isCompleted = curStatus === 'afgehaald'
    const isPaid = curStatus === 'betaald'
    const isExpanded = !isCompletedSection || expandedCompletedIds.includes(ord.id)

    // Inklapbare rij voor Behandelde Bestellingen wanneer ingeklapt
    if (isCompletedSection && !isExpanded) {
      return (
        <div
          key={ord.id}
          onClick={() => toggleCompletedOrderExpand(ord.id)}
          style={{
            backgroundColor: '#FFFFFF',
            border: '1.5px solid #E2E8F0',
            borderRadius: 14,
            padding: '14px 20px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.02)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            cursor: 'pointer',
            transition: 'all 0.15s ease',
          }}
          onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#F8FAFC')}
          onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = '#FFFFFF')}
        >
          {/* Linkerkant: Code — Naam + Datum */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <span style={{ fontSize: '1.1rem', fontWeight: 900, color: '#162544', fontFamily: 'var(--font-heading, Nunito, sans-serif)' }}>
              {orderRef} — {ord.customer_name}
            </span>
            <span style={{ fontSize: '0.8rem', color: '#94A3B8', fontWeight: 500 }}>
              {ord.created_at ? new Date(ord.created_at).toLocaleString('nl-BE', { dateStyle: 'medium', timeStyle: 'short' }) : ''}
            </span>
          </div>

          {/* Rechterkant: Prijs + Chevron */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <strong style={{ fontSize: '1.05rem', fontWeight: 900, color: '#650B19', fontFamily: 'var(--font-heading, Nunito, sans-serif)' }}>
              {formatPrice(ord.total || 0)}
            </strong>
            <div style={{
              width: 28,
              height: 28,
              borderRadius: 6,
              backgroundColor: '#F1F5F9',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#475569',
              fontSize: '0.75rem',
            }}>
              <i className="fa-solid fa-chevron-down"></i>
            </div>
          </div>
        </div>
      )
    }

    let badgeBg = '#FEE2E2'
    let badgeColor = '#991B1B'
    let badgeBorder = '#FCA5A5'
    let currentLabel = isCash ? 'Niet opgehaald' : 'Niet betaald'

    if (isCompleted) {
      badgeBg = '#DCFCE7'
      badgeColor = '#15803D'
      badgeBorder = '#86EFAC'
      currentLabel = 'Opgehaald'
    } else if (isPaid) {
      badgeBg = '#EBF0F9'
      badgeColor = '#1E3A8A'
      badgeBorder = '#CBD5E1'
      currentLabel = 'Betaald'
    }

    const statusOptions = isCash
      ? [
          { value: 'niet_betaald' as const, label: 'Niet opgehaald', dotColor: '#DC2626', activeBg: '#FEF2F2', activeColor: '#991B1B' },
          { value: 'afgehaald' as const, label: 'Opgehaald', dotColor: '#16A34A', activeBg: '#F0FDF4', activeColor: '#15803D' },
        ]
      : [
          { value: 'niet_betaald' as const, label: 'Niet betaald', dotColor: '#DC2626', activeBg: '#FEF2F2', activeColor: '#991B1B' },
          { value: 'betaald' as const, label: 'Betaald', dotColor: '#2563EB', activeBg: '#EBF0F9', activeColor: '#1E3A8A' },
          { value: 'afgehaald' as const, label: 'Opgehaald', dotColor: '#16A34A', activeBg: '#F0FDF4', activeColor: '#15803D' },
        ]

    return (
      <div
        key={ord.id}
        style={{
          backgroundColor: '#FFFFFF',
          border: '1.5px solid #E2E8F0',
          borderRadius: 16,
          padding: '18px 22px',
          boxShadow: '0 2px 8px rgba(0,0,0,0.02)',
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
          position: 'relative',
        }}
      >
        {/* 1. TITEL: Code KM-xxxx — Naam van de persoon (met dunne divider onderaan) */}
        <div
          onClick={isCompletedSection ? () => toggleCompletedOrderExpand(ord.id) : undefined}
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 10,
            cursor: isCompletedSection ? 'pointer' : 'default',
            userSelect: 'none',
            borderBottom: '1px solid #F1F5F9',
            paddingBottom: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
            <span style={{ fontSize: '1.2rem', fontWeight: 900, color: '#162544', fontFamily: 'var(--font-heading, Nunito, sans-serif)' }}>
              {orderRef} — {ord.customer_name}
            </span>
            <span style={{ fontSize: '0.8rem', color: '#94A3B8', fontWeight: 500 }}>
              {ord.created_at ? new Date(ord.created_at).toLocaleString('nl-BE', { dateStyle: 'medium', timeStyle: 'short' }) : ''}
            </span>
          </div>

          {/* Rechter acties: Chevron omhoog + 3-puntjes menu */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {isCompletedSection && (
              <div
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 6,
                  backgroundColor: '#F1F5F9',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#475569',
                  fontSize: '0.75rem',
                }}
              >
                <i className="fa-solid fa-chevron-up"></i>
              </div>
            )}

            {/* 3-puntjes optiemenu */}
            <div
              className="order-action-menu-container"
              style={{ position: 'relative' }}
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => setOpenActionMenuId(openActionMenuId === ord.id ? null : ord.id)}
                title="Opties"
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 6,
                  backgroundColor: openActionMenuId === ord.id ? '#E2E8F0' : 'transparent',
                  border: '1px solid #E2E8F0',
                  color: '#64748B',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '0.85rem',
                }}
              >
                <i className="fa-solid fa-ellipsis-vertical"></i>
              </button>

            {openActionMenuId === ord.id && (
              <div
                style={{
                  position: 'absolute',
                  top: 'calc(100% + 4px)',
                  right: 0,
                  width: 180,
                  backgroundColor: '#FFFFFF',
                  borderRadius: 10,
                  boxShadow: '0 8px 24px rgba(0,0,0,0.15)',
                  border: '1px solid #CBD5E1',
                  zIndex: 50,
                  padding: 4,
                }}
              >
                <button
                  type="button"
                  onClick={() => handleOrderDelete(ord.id, orderRef)}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '7px 10px',
                    borderRadius: 6,
                    border: 'none',
                    backgroundColor: 'transparent',
                    color: '#DC2626',
                    fontWeight: 700,
                    fontSize: '0.82rem',
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#FDF0F2')}
                  onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                >
                  <i className="fa-solid fa-trash" style={{ fontSize: '0.78rem' }}></i>
                  <span>Bestelling Verwijderen</span>
                </button>
              </div>
            )}
            </div>
          </div>
        </div>

        {/* 2. CONTACTGEGEVENS (Direct onder de titel) */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap', fontSize: '0.88rem', color: '#475569' }}>
          {ord.phone && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <i className="fa-solid fa-phone" style={{ color: '#166534', fontSize: '0.85rem' }}></i>
              <a
                href={`tel:${ord.phone.replace(/\s+/g, '')}`}
                style={{ color: '#162544', fontWeight: 700, textDecoration: 'none' }}
              >
                {ord.phone}
              </a>
              <a
                href={getWhatsAppUrl(ord.phone, orderRef)}
                target="_blank"
                rel="noopener noreferrer"
                title="Stuur WhatsApp bericht"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  fontSize: '0.78rem',
                  padding: '2px 7px',
                  borderRadius: 6,
                  backgroundColor: '#25D366',
                  color: '#FFFFFF',
                  textDecoration: 'none',
                  fontWeight: 700,
                  marginLeft: 4,
                }}
              >
                <i className="fa-brands fa-whatsapp"></i>
                <span>WhatsApp</span>
              </a>
            </div>
          )}

          {ord.email ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <i className="fa-solid fa-envelope" style={{ color: '#64748B', fontSize: '0.85rem' }}></i>
              <CopyButton text={ord.email} variant="inline">
                {ord.email}
              </CopyButton>
            </div>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#94A3B8', fontSize: '0.82rem', fontStyle: 'italic' }}>
              <i className="fa-solid fa-envelope-open" style={{ fontSize: '0.85rem' }}></i>
              <span>Geen e-mailadres opgegeven</span>
            </div>
          )}

          {ord.child_name && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#475569' }}>
              <i className="fa-solid fa-child" style={{ color: '#64748B', fontSize: '0.85rem' }}></i>
              <span>Voor lid: <strong>{ord.child_name}</strong> {ord.child_tak ? `(${ord.child_tak})` : ''}</span>
            </div>
          )}
        </div>

        {/* 3. APARTE SECTIE VOOR HET GELD & DE BESTELLING */}
        <div style={{
          backgroundColor: '#F8FAFC',
          borderRadius: 12,
          border: '1.5px solid #E2E8F0',
          padding: '14px 18px',
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
        }}>
          {/* Header van het geldblok: Betaalmethode + Custom Status Dropdown Popover */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, borderBottom: '1px solid #E2E8F0', paddingBottom: 10 }}>
            
            {/* Betaalmethode (Overschrijving of Cash) */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {isCash ? (
                <span style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '4px 10px',
                  borderRadius: 8,
                  fontSize: '0.8rem',
                  fontWeight: 800,
                  backgroundColor: '#EEF5F1',
                  color: '#166534',
                  border: '1px solid #C2D9C9',
                }}>
                  <i className="fa-solid fa-money-bill-wave"></i>
                  <span>Contant / Cash</span>
                </span>
              ) : (
                <span style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '4px 10px',
                  borderRadius: 8,
                  fontSize: '0.8rem',
                  fontWeight: 800,
                  backgroundColor: '#EBF0F9',
                  color: '#1E3A8A',
                  border: '1px solid #CBD5E1',
                }}>
                  <i className="fa-solid fa-building-columns"></i>
                  <span>Bankoverschrijving</span>
                </span>
              )}
            </div>

            {/* Custom Status Dropdown Popover Menu */}
            <div className="order-status-menu-container" style={{ position: 'relative' }}>
              <button
                type="button"
                disabled={updatingOrderId === ord.id}
                onClick={() => setOpenStatusMenuId(openStatusMenuId === ord.id ? null : ord.id)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '4px 10px',
                  borderRadius: 8,
                  fontSize: '0.8rem',
                  fontWeight: 800,
                  cursor: updatingOrderId === ord.id ? 'wait' : 'pointer',
                  backgroundColor: badgeBg,
                  color: badgeColor,
                  border: `1px solid ${badgeBorder}`,
                  transition: 'all 0.15s ease',
                }}
              >
                {updatingOrderId === ord.id ? (
                  <>
                    <i className="fa-solid fa-spinner fa-spin" style={{ fontSize: '0.72rem' }}></i>
                    <span>Opslaan…</span>
                  </>
                ) : (
                  <>
                    <span style={{ width: 6, height: 6, borderRadius: '50%', backgroundColor: badgeColor }}></span>
                    <span>{currentLabel}</span>
                    <i
                      className="fa-solid fa-chevron-down"
                      style={{
                        fontSize: '0.62rem',
                        transition: 'transform 0.15s ease',
                        transform: openStatusMenuId === ord.id ? 'rotate(180deg)' : 'none',
                        marginLeft: 2,
                      }}
                    ></i>
                  </>
                )}
              </button>

              {openStatusMenuId === ord.id && (
                <div
                  style={{
                    position: 'absolute',
                    top: 'calc(100% + 5px)',
                    right: 0,
                    width: 170,
                    backgroundColor: '#FFFFFF',
                    borderRadius: 12,
                    boxShadow: '0 10px 26px rgba(0,0,0,0.12), 0 2px 6px rgba(0,0,0,0.04)',
                    border: '1px solid #CBD5E1',
                    zIndex: 60,
                    padding: 5,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 3,
                  }}
                >
                  {statusOptions.map((opt) => {
                    const isSelected = curStatus === opt.value
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          setOpenStatusMenuId(null)
                          if (!isSelected) handleStatusChange(ord.id, opt.value)
                        }}
                        style={{
                          width: '100%',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '8px 10px',
                          borderRadius: 8,
                          border: 'none',
                          backgroundColor: isSelected ? opt.activeBg : 'transparent',
                          color: isSelected ? opt.activeColor : '#334155',
                          fontWeight: isSelected ? 800 : 600,
                          fontSize: '0.82rem',
                          cursor: 'pointer',
                          textAlign: 'left',
                          transition: 'all 0.12s ease',
                        }}
                        onMouseEnter={(e) => {
                          if (!isSelected) e.currentTarget.style.backgroundColor = '#F8FAFC'
                        }}
                        onMouseLeave={(e) => {
                          if (!isSelected) e.currentTarget.style.backgroundColor = 'transparent'
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{ width: 8, height: 8, borderRadius: '50%', backgroundColor: opt.dotColor }}></span>
                          <span>{opt.label}</span>
                        </div>
                        {isSelected && <i className="fa-solid fa-check" style={{ fontSize: '0.75rem', color: opt.activeColor }}></i>}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>

          </div>

          {/* Bestelde Artikelen */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {itemsList.map((item: OrderItem, idx: number) => (
              <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.88rem' }}>
                <span style={{ color: '#162544', fontWeight: 600 }}>
                  <strong style={{ color: '#162544' }}>{item.quantity}×</strong> {item.name} {item.size && item.size !== '-' && item.size !== 'Standaard' ? <span style={{ color: '#64748B', fontSize: '0.82rem' }}>({item.size})</span> : ''}
                </span>
                <span style={{ fontWeight: 700, color: '#334155' }}>
                  {formatPrice(item.price * item.quantity)}
                </span>
              </div>
            ))}
          </div>

          {/* Eindtotaal */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1.5px solid #E2E8F0', paddingTop: 8 }}>
            <span style={{ fontSize: '0.86rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Eindtotaal
            </span>
            <strong style={{ fontSize: '1.15rem', fontWeight: 900, color: '#650B19', fontFamily: 'var(--font-heading, Nunito, sans-serif)' }}>
              {formatPrice(ord.total || 0)}
            </strong>
          </div>

        </div>

      </div>
    )
  }

  return (
    <div style={{ maxWidth: 1240, margin: '0 auto', width: '100%', padding: '24px 20px 48px' }} className="portaal-page-container">
      
      {/* Toast Notificatie (Portaalblauw) */}
      <PortaalToast toast={flashMessage} onClose={() => setFlashMessage(null)} />

      {/* ======================================================== */}
      {/* TAB 1: BESTELLINGEN                                     */}
      {/* ======================================================== */}
      {activeTab === 'bestellingen' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 28, width: '100%' }}>
          {orders.length === 0 ? (
            <div style={{ backgroundColor: '#ffffff', borderRadius: 24, border: '1px solid #CBD5E1', padding: '36px 32px', textAlign: 'center', color: '#64748B', boxShadow: '0 12px 32px rgba(0, 0, 0, 0.05)' }}>
              <strong style={{ display: 'block', fontSize: '1.05rem', color: '#162544', marginBottom: 6 }}>Er zijn nog geen bestellingen geplaatst.</strong>
              <span style={{ fontSize: '0.88rem' }}>Wanneer een koper een bestelling plaatst via de webshop, verschijnt deze hier direct in de lijst.</span>
            </div>
          ) : (
            <>
              {/* 1. RIJ: ACTIEVE BESTELLINGEN */}
              <div style={{ backgroundColor: '#ffffff', borderRadius: 24, border: '1px solid #CBD5E1', padding: '28px 32px', color: '#162544', boxShadow: '0 12px 32px rgba(0, 0, 0, 0.05)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20, borderBottom: '1.5px solid #F1F5F9', paddingBottom: 14 }}>
                  <div style={{ width: 34, height: 34, borderRadius: 10, backgroundColor: '#EBF0F9', color: '#243B6B', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1rem' }}>
                    <i className="fa-solid fa-clock"></i>
                  </div>
                  <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 900, color: '#162544', fontFamily: 'var(--font-heading, Nunito, sans-serif)' }}>
                    Actieve Bestellingen
                  </h2>
                </div>

                {activeOrders.length === 0 ? (
                  <div style={{ backgroundColor: '#F8FAFC', border: '1px dashed #CBD5E1', borderRadius: 14, padding: '24px 28px', color: '#64748B', fontSize: '0.9rem', textAlign: 'center' }}>
                    <i className="fa-solid fa-check" style={{ color: '#166534', marginRight: 8 }}></i>
                    Geen actieve bestellingen op dit moment. Alles is netjes afgehandeld!
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                    {activeOrders.map((ord) => renderOrderCard(ord, false))}
                  </div>
                )}
              </div>

              {/* 2. RIJ: BEHANDELDE BESTELLINGEN */}
              <div style={{ backgroundColor: '#ffffff', borderRadius: 24, border: '1px solid #CBD5E1', padding: '28px 32px', color: '#162544', boxShadow: '0 12px 32px rgba(0, 0, 0, 0.05)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20, borderBottom: '1.5px solid #F1F5F9', paddingBottom: 14 }}>
                  <div style={{ width: 34, height: 34, borderRadius: 10, backgroundColor: '#EEF5F1', color: '#166534', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1rem' }}>
                    <i className="fa-solid fa-circle-check"></i>
                  </div>
                  <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 900, color: '#162544', fontFamily: 'var(--font-heading, Nunito, sans-serif)' }}>
                    Behandelde Bestellingen
                  </h2>
                </div>

                {completedOrders.length === 0 ? (
                  <div style={{ backgroundColor: '#F8FAFC', border: '1px dashed #CBD5E1', borderRadius: 14, padding: '24px 28px', color: '#64748B', fontSize: '0.9rem', textAlign: 'center' }}>
                    Nog geen afgehaalde bestellingen in het archief.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {completedOrders.map((ord) => renderOrderCard(ord, true))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* Main Card Container voor Artikelen & Instellingen */}
      {activeTab !== 'bestellingen' && (
        <div style={{ backgroundColor: '#ffffff', borderRadius: 24, border: '1px solid #CBD5E1', padding: '28px 32px', color: '#162544', boxShadow: '0 12px 32px rgba(0, 0, 0, 0.05)', width: '100%' }}>
          
          {/* Header Title Bar (niet tonen op voorraad pagina) */}
          {activeTab !== 'stock' && (
            <div style={{ borderBottom: '2px solid #E2E8F0', paddingBottom: 16, marginBottom: 24 }}>
              <h1 style={{ margin: '0 0 4px', fontSize: '1.65rem', fontWeight: 900, color: '#162544', fontFamily: 'var(--font-heading, Nunito, sans-serif)', display: 'flex', alignItems: 'center', gap: 12 }}>
                <i className={`fa-solid ${activeTab === 'artikelen' ? 'fa-shirt' : 'fa-gear'}`} style={{ color: '#243B6B' }}></i>
                <span>
                  {activeTab === 'artikelen' ? 'Artikelen & Assortiment' : 'Webshop Instellingen'}
                </span>
              </h1>
              <p style={{ margin: 0, fontSize: '0.9rem', color: '#64748B' }}>
                {activeTab === 'artikelen'
                  ? 'Beheer artikelen, prijzen, foto\'s en volgorde van de webshop en uniformen.'
                  : 'Beheer de e-mailadressen voor bestellingsmeldingen en financiële opvolging.'}
              </p>
            </div>
          )}
        {/* TAB 2: ARTIKELEN & ASSORTIMENT                           */}
        {/* ======================================================== */}
        {activeTab === 'artikelen' && (
          <div>
              <div className="portaal-shop-beheer-grid">
                
                {/* Left sidebar product list */}
                <div style={{ backgroundColor: '#F8FAFC', borderRadius: 14, border: '1px solid #CBD5E1', padding: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <button
                    type="button"
                    onClick={handleProductAdd}
                    disabled={savingProduct}
                    style={{
                      padding: '10px 14px',
                      borderRadius: 8,
                      fontSize: '0.88rem',
                      fontWeight: 800,
                      backgroundColor: '#243B6B',
                      color: '#FFFFFF',
                      border: 'none',
                      cursor: 'pointer',
                      marginBottom: 8,
                      boxShadow: '0 2px 6px rgba(36,59,107,0.2)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 8,
                    }}
                  >
                    <i className="fa-solid fa-plus"></i>
                    <span>Nieuw Artikel Toevoegen</span>
                  </button>

                  <span style={{ fontSize: '0.75rem', fontWeight: 800, color: '#162544', textTransform: 'uppercase', padding: '4px 8px' }}>
                    Kledij
                  </span>
                  {(() => {
                    const kledijList = shopProducts
                      .filter(p => p.category !== 'kentekens')
                      .sort((a, b) => {
                        const diff = (a.sort_order ?? 0) - (b.sort_order ?? 0)
                        if (diff !== 0) return diff
                        return a.id.localeCompare(b.id)
                      })
                    return kledijList.map((p, idx) => (
                      <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 4, width: '100%' }}>
                        <button
                          type="button"
                          onClick={() => setSelectedProductId(p.id)}
                          style={{
                            flex: 1,
                            textAlign: 'left',
                            padding: '8px 10px',
                            borderRadius: 8,
                            fontSize: '0.84rem',
                            fontWeight: selectedProductId === p.id ? 800 : 600,
                            backgroundColor: selectedProductId === p.id ? '#243B6B' : '#fff',
                            color: selectedProductId === p.id ? '#fff' : '#162544',
                            border: '1px solid #CBD5E1',
                            cursor: 'pointer',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {p.active === false && (
                            <i className="fa-solid fa-eye-slash" title="Verborgen in de webwinkel" aria-label="Verborgen" style={{ marginRight: 6, opacity: 0.75 }} />
                          )}
                          {p.name}
                        </button>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, flexShrink: 0 }}>
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); handleMoveProduct(p.id, 'up', 'kledij') }}
                            disabled={idx === 0 || movingProductId === p.id}
                            title="Omhoog verplaatsen"
                            style={{
                              padding: '2px 5px',
                              fontSize: '0.6rem',
                              borderRadius: 4,
                              border: '1px solid #CBD5E1',
                              backgroundColor: '#fff',
                              color: idx === 0 ? '#CBD5E1' : '#162544',
                              cursor: idx === 0 ? 'default' : 'pointer',
                              lineHeight: 1,
                            }}
                          >
                            ▲
                          </button>
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); handleMoveProduct(p.id, 'down', 'kledij') }}
                            disabled={idx === kledijList.length - 1 || movingProductId === p.id}
                            title="Omlaag verplaatsen"
                            style={{
                              padding: '2px 5px',
                              fontSize: '0.6rem',
                              borderRadius: 4,
                              border: '1px solid #CBD5E1',
                              backgroundColor: '#fff',
                              color: idx === kledijList.length - 1 ? '#CBD5E1' : '#162544',
                              cursor: idx === kledijList.length - 1 ? 'default' : 'pointer',
                              lineHeight: 1,
                            }}
                          >
                            ▼
                          </button>
                        </div>
                      </div>
                    ))
                  })()}

                  <span style={{ fontSize: '0.75rem', fontWeight: 800, color: '#162544', textTransform: 'uppercase', padding: '12px 8px 4px' }}>
                    Kentekens
                  </span>
                  {(() => {
                    const kentekensList = shopProducts
                      .filter(p => p.category === 'kentekens')
                      .sort((a, b) => {
                        const diff = (a.sort_order ?? 0) - (b.sort_order ?? 0)
                        if (diff !== 0) return diff
                        return a.id.localeCompare(b.id)
                      })
                    return kentekensList.map((p, idx) => (
                      <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 4, width: '100%' }}>
                        <button
                          type="button"
                          onClick={() => setSelectedProductId(p.id)}
                          style={{
                            flex: 1,
                            textAlign: 'left',
                            padding: '8px 10px',
                            borderRadius: 8,
                            fontSize: '0.82rem',
                            fontWeight: selectedProductId === p.id ? 800 : 600,
                            backgroundColor: selectedProductId === p.id ? '#243B6B' : '#fff',
                            color: selectedProductId === p.id ? '#fff' : '#162544',
                            border: '1px solid #CBD5E1',
                            cursor: 'pointer',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {p.active === false && (
                            <i className="fa-solid fa-eye-slash" title="Verborgen in de webwinkel" aria-label="Verborgen" style={{ marginRight: 6, opacity: 0.75 }} />
                          )}
                          {p.name}
                        </button>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, flexShrink: 0 }}>
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); handleMoveProduct(p.id, 'up', 'kentekens') }}
                            disabled={idx === 0 || movingProductId === p.id}
                            title="Omhoog verplaatsen"
                            style={{
                              padding: '2px 5px',
                              fontSize: '0.6rem',
                              borderRadius: 4,
                              border: '1px solid #CBD5E1',
                              backgroundColor: '#fff',
                              color: idx === 0 ? '#CBD5E1' : '#162544',
                              cursor: idx === 0 ? 'default' : 'pointer',
                              lineHeight: 1,
                            }}
                          >
                            ▲
                          </button>
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); handleMoveProduct(p.id, 'down', 'kentekens') }}
                            disabled={idx === kentekensList.length - 1 || movingProductId === p.id}
                            title="Omlaag verplaatsen"
                            style={{
                              padding: '2px 5px',
                              fontSize: '0.6rem',
                              borderRadius: 4,
                              border: '1px solid #CBD5E1',
                              backgroundColor: '#fff',
                              color: idx === kentekensList.length - 1 ? '#CBD5E1' : '#162544',
                              cursor: idx === kentekensList.length - 1 ? 'default' : 'pointer',
                              lineHeight: 1,
                            }}
                          >
                            ▼
                          </button>
                        </div>
                      </div>
                    ))
                  })()}
                </div>

                {/* Right side product editor */}
                {(() => {
                  const product = shopProducts.find(p => p.id === selectedProductId)
                  if (!product) return <div style={{ color: '#64748B', padding: 20 }}>Selecteer een artikel uit de lijst links.</div>

                  const isKenteken = product.category === 'kentekens'
                  const isHidden = product.active === false

                  return (
                    <div style={{ backgroundColor: '#fff', borderRadius: 14, border: '1px solid #CBD5E1', padding: 20, display: 'flex', flexDirection: 'column', gap: 16 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', borderBottom: '1px solid #E2E8F0', paddingBottom: 12 }}>
                        <h4 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 900, color: '#162544', fontFamily: 'var(--font-heading, Nunito, sans-serif)' }}>
                          {product.name}
                        </h4>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        {/* Zichtbaarheid in de publieke webwinkel (kolom shop_products.active) */}
                        <button
                          type="button"
                          role="switch"
                          aria-checked={!isHidden}
                          onClick={() => handleToggleActive(product)}
                          disabled={savingProduct}
                          title={isHidden ? 'Klik om dit artikel in de webwinkel te tonen' : 'Klik om dit artikel te verbergen in de webwinkel'}
                          style={{
                            padding: '6px 12px',
                            borderRadius: 8,
                            backgroundColor: isHidden ? '#F1F5F9' : '#EEF5F1',
                            color: isHidden ? '#475569' : '#166534',
                            border: `1px solid ${isHidden ? '#CBD5E1' : '#A7D3B5'}`,
                            fontSize: '0.8rem',
                            fontWeight: 800,
                            cursor: savingProduct ? 'wait' : 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 6,
                          }}
                        >
                          <i className={`fa-solid ${isHidden ? 'fa-eye-slash' : 'fa-eye'}`}></i>
                          <span>{isHidden ? 'Verborgen in webwinkel' : 'Zichtbaar in webwinkel'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleProductDelete(product.id)}
                          style={{ padding: '6px 12px', borderRadius: 8, backgroundColor: '#FDF0F2', color: '#B91C1C', border: '1px solid #F8C8D4', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}
                        >
                          <i className="fa-solid fa-trash"></i>
                          <span>Verwijderen</span>
                        </button>
                        </div>
                      </div>

                      {isHidden && (
                        <div style={{ backgroundColor: '#F8FAFC', border: '1px dashed #CBD5E1', borderRadius: 10, padding: '10px 14px', fontSize: '0.84rem', color: '#475569', display: 'flex', alignItems: 'center', gap: 8 }}>
                          <i className="fa-solid fa-circle-info" style={{ color: '#243B6B' }}></i>
                          <span>Dit artikel is verborgen: ouders zien het niet in de webwinkel. Vul alles in, sla op en zet het daarna op &quot;Zichtbaar&quot;.</span>
                        </div>
                      )}

                      {/* Photo Preview & Upload */}
                      <div>
                        <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 800, color: '#162544', textTransform: 'uppercase', marginBottom: 8 }}>
                          Artikel Foto {isKenteken ? '(Vierkant 1:1)' : '(Rechthoekig 3:2)'}
                        </label>
                        <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
                          <div style={{
                            width: isKenteken ? 96 : 144,
                            height: 96,
                            borderRadius: isKenteken ? 10 : 12,
                            backgroundColor: '#E2E8F0',
                            border: '1px solid #CBD5E1',
                            overflow: 'hidden',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            position: 'relative',
                            flexShrink: 0,
                            transition: 'width 0.2s ease, border-radius 0.2s ease',
                          }}>
                            {product.image ? (
                              /* eslint-disable-next-line @next/next/no-img-element */
                              <img src={product.image} alt={product.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                            ) : (
                              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4, color: '#64748B' }}>
                                <i className={`fa-solid ${isKenteken ? 'fa-certificate' : 'fa-shirt'}`} style={{ fontSize: isKenteken ? '1.5rem' : '1.8rem', opacity: 0.4 }} />
                                <span style={{ fontSize: '0.72rem', fontWeight: 700 }}>Geen foto</span>
                              </div>
                            )}
                          </div>

                          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                            <label style={{
                              padding: '8px 14px',
                              borderRadius: 8,
                              backgroundColor: '#243B6B',
                              color: '#fff',
                              fontWeight: 800,
                              fontSize: '0.84rem',
                              cursor: uploadingProductPhoto ? 'wait' : 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 6,
                            }}>
                              <i className="fa-solid fa-upload"></i>
                              <span>{uploadingProductPhoto ? 'Foto verwerken…' : 'Nieuwe foto uploaden'}</span>
                              <input
                                type="file"
                                accept="image/*"
                                disabled={uploadingProductPhoto}
                                onChange={e => handleProductPhotoUpload(e, product)}
                                style={{ display: 'none' }}
                              />
                            </label>
                            
                            {product.image && (
                              <button
                                type="button"
                                onClick={() => handleRemoveProductPhoto(product)}
                                style={{
                                  padding: '7px 12px',
                                  borderRadius: 8,
                                  backgroundColor: '#FDF0F2',
                                  color: '#B91C1C',
                                  border: '1px solid #F8C8D4',
                                  fontWeight: 700,
                                  fontSize: '0.8rem',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: 6,
                                }}
                              >
                                <i className="fa-solid fa-trash-can"></i>
                                <span>Foto verwijderen</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Name, Category & Price */}
                      <div className="portaal-product-form-grid">
                        <div>
                          <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 800, color: '#162544', textTransform: 'uppercase', marginBottom: 4 }}>
                            Naam Artikel
                          </label>
                          <input
                            type="text"
                            value={product.name}
                            onChange={e => setShopProducts(prev => prev.map(p => p.id === product.id ? { ...p, name: e.target.value } : p))}
                            style={{ width: '100%', padding: '9px 12px', border: '1px solid #CBD5E1', borderRadius: 8, fontSize: '0.9rem', fontWeight: 700, color: '#162544' }}
                          />
                        </div>
                        <div>
                          <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 800, color: '#162544', textTransform: 'uppercase', marginBottom: 4 }}>
                            Sectie / Categorie
                          </label>
                          <select
                            value={product.category || 'kledij'}
                            onChange={e => setShopProducts(prev => prev.map(p => p.id === product.id ? { ...p, category: e.target.value } : p))}
                            style={{ width: '100%', padding: '9px 12px', border: '1px solid #CBD5E1', borderRadius: 8, fontSize: '0.88rem', fontWeight: 700, color: '#162544' }}
                          >
                            <option value="kledij">Kledij</option>
                            <option value="kentekens">Kentekens</option>
                          </select>
                        </div>
                        <div>
                          <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 800, color: '#162544', textTransform: 'uppercase', marginBottom: 4 }}>
                            Prijs (€)
                          </label>
                          <input
                            type="number"
                            step="1"
                            value={product.price}
                            onChange={e => setShopProducts(prev => prev.map(p => p.id === product.id ? { ...p, price: parseFloat(e.target.value) || 0 } : p))}
                            style={{ width: '100%', padding: '9px 12px', border: '1px solid #CBD5E1', borderRadius: 8, fontSize: '0.9rem', fontWeight: 700, color: '#162544' }}
                          />
                        </div>
                      </div>

                      {/* Description */}
                      <div>
                        <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 800, color: '#162544', textTransform: 'uppercase', marginBottom: 4 }}>
                          Omschrijving
                        </label>
                        <textarea
                          rows={3}
                          value={product.description || ''}
                          onChange={e => setShopProducts(prev => prev.map(p => p.id === product.id ? { ...p, description: e.target.value } : p))}
                          style={{ width: '100%', padding: '9px 12px', border: '1px solid #CBD5E1', borderRadius: 8, fontSize: '0.88rem', fontFamily: 'inherit', color: '#162544' }}
                        />
                      </div>

                      {/* Sizes (niet nodig bij kentekens) */}
                      {!isKenteken && (
                        <div>
                          <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 800, color: '#162544', textTransform: 'uppercase', marginBottom: 4 }}>
                            Beschikbare Maten (Gescheiden door komma)
                          </label>
                          <input
                            type="text"
                            value={typeof product.sizes === 'string' ? product.sizes : (Array.isArray(product.sizes) ? product.sizes.join(', ') : '')}
                            onChange={e => {
                              const val = e.target.value
                              setShopProducts(prev => prev.map(p => p.id === product.id ? { ...p, sizes: val } : p))
                            }}
                            placeholder="Bijv. S, M, L, XL of 6j, 8j, 10j"
                            style={{ width: '100%', padding: '9px 12px', border: '1px solid #CBD5E1', borderRadius: 8, fontSize: '0.88rem', fontWeight: 700, color: '#162544' }}
                          />
                        </div>
                      )}

                      {/* Save Button */}
                      <button
                        type="button"
                        onClick={() => handleProductSave(product)}
                        disabled={savingProduct}
                        style={{ padding: '12px 20px', borderRadius: 10, backgroundColor: '#243B6B', color: '#fff', fontWeight: 900, fontSize: '0.92rem', border: 'none', cursor: 'pointer', marginTop: 8, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}
                      >
                        <i className="fa-solid fa-floppy-disk"></i>
                        <span>{savingProduct ? 'Opslaan…' : `Artikel "${product.name}" Opslaan`}</span>
                      </button>
                    </div>
                  )
                })()}
              </div>
          </div>
        )}

        {/* ======================================================== */}
        {/* TAB: VOORRAAD & STOCKBEHEER                              */}
        {/* ======================================================== */}
        {activeTab === 'stock' && (
          <div>
            {(() => {
              const filteredStockProducts = shopProducts.filter(p => {
                if (stockFilter === 'kledij' && p.category === 'kentekens') return false
                if (stockFilter === 'kentekens' && p.category !== 'kentekens') return false
                if (stockSearchQuery) {
                  return p.name.toLowerCase().includes(stockSearchQuery.toLowerCase())
                }
                return true
              })

              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
                  {/* Filter balk */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, backgroundColor: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 14, padding: '12px 16px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '0.8rem', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', marginRight: 4 }}>Filter:</span>
                      <button
                        type="button"
                        onClick={() => setStockFilter('all')}
                        style={{
                          padding: '6px 14px',
                          borderRadius: 8,
                          fontSize: '0.82rem',
                          fontWeight: stockFilter === 'all' ? 800 : 600,
                          backgroundColor: stockFilter === 'all' ? '#243B6B' : '#FFFFFF',
                          color: stockFilter === 'all' ? '#FFFFFF' : '#334155',
                          border: '1px solid #CBD5E1',
                          cursor: 'pointer',
                        }}
                      >
                        Alles ({shopProducts.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setStockFilter('kledij')}
                        style={{
                          padding: '6px 14px',
                          borderRadius: 8,
                          fontSize: '0.82rem',
                          fontWeight: stockFilter === 'kledij' ? 800 : 600,
                          backgroundColor: stockFilter === 'kledij' ? '#243B6B' : '#FFFFFF',
                          color: stockFilter === 'kledij' ? '#FFFFFF' : '#334155',
                          border: '1px solid #CBD5E1',
                          cursor: 'pointer',
                        }}
                      >
                        Kledij ({shopProducts.filter(p => p.category !== 'kentekens').length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setStockFilter('kentekens')}
                        style={{
                          padding: '6px 14px',
                          borderRadius: 8,
                          fontSize: '0.82rem',
                          fontWeight: stockFilter === 'kentekens' ? 800 : 600,
                          backgroundColor: stockFilter === 'kentekens' ? '#243B6B' : '#FFFFFF',
                          color: stockFilter === 'kentekens' ? '#FFFFFF' : '#334155',
                          border: '1px solid #CBD5E1',
                          cursor: 'pointer',
                        }}
                      >
                        Kentekens ({shopProducts.filter(p => p.category === 'kentekens').length})
                      </button>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                      <div style={{ position: 'relative', width: 220 }}>
                        <input
                          type="text"
                          placeholder="Zoek artikel…"
                          value={stockSearchQuery}
                          onChange={e => setStockSearchQuery(e.target.value)}
                          style={{
                            width: '100%',
                            padding: '7px 12px 7px 32px',
                            borderRadius: 8,
                            border: '1px solid #CBD5E1',
                            fontSize: '0.84rem',
                            backgroundColor: '#FFFFFF',
                          }}
                        />
                        <i className="fa-solid fa-magnifying-glass" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: '#94A3B8', fontSize: '0.78rem' }}></i>
                        {stockSearchQuery && (
                          <button
                            type="button"
                            onClick={() => setStockSearchQuery('')}
                            style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', border: 'none', background: 'transparent', color: '#94A3B8', cursor: 'pointer', fontSize: '0.8rem' }}
                          >
                            ✕
                          </button>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={handleSaveAllStock}
                        disabled={savingAllStock}
                        title="Sla alle gewijzigde voorraden in 1 keer op"
                        style={{
                          padding: '7px 14px',
                          borderRadius: 8,
                          backgroundColor: '#166534',
                          color: '#FFFFFF',
                          fontSize: '0.82rem',
                          fontWeight: 800,
                          border: 'none',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                          boxShadow: '0 2px 4px rgba(22,101,52,0.18)',
                        }}
                      >
                        <i className={`fa-solid ${savingAllStock ? 'fa-spinner fa-spin' : 'fa-check-double'}`}></i>
                        <span>{savingAllStock ? 'Opslaan…' : dirtyStockCount > 0 ? `Alles Opslaan (${dirtyStockCount})` : 'Alles Opslaan'}</span>
                      </button>
                    </div>
                  </div>

                  {/* 3 Kolommen Grid gelijk de webshop */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))',
                      gap: 20,
                      width: '100%',
                      alignItems: 'start',
                    }}
                  >
                    {filteredStockProducts.length === 0 ? (
                      <div style={{ gridColumn: '1 / -1', padding: 40, textAlign: 'center', color: '#64748B', backgroundColor: '#F8FAFC', borderRadius: 14, border: '1px dashed #CBD5E1', fontWeight: 600 }}>
                        Geen artikelen gevonden voor de geselecteerde filter.
                      </div>
                    ) : (
                      filteredStockProducts.map(product => {
                        const isBadge = product.category === 'kentekens'
                        // Zelfde sleutelregel als de API die voorraad aftrekt (lib/shop-stock.ts)
                        const sizesList = stockKeysForProduct(product.sizes, isBadge)
                        const isDirty = isStockDirty(product)

                        return (
                          <div
                            key={product.id}
                            style={{
                              backgroundColor: '#FFFFFF',
                              borderRadius: 16,
                              border: `1.5px solid ${isDirty ? '#D97706' : '#CBD5E1'}`,
                              overflow: 'hidden',
                              display: 'flex',
                              flexDirection: 'column',
                              boxShadow: '0 2px 8px rgba(0,0,0,0.03)',
                            }}
                          >
                            {/* Header: compacte thumbnail links, titel en prijs (zoals kentekens op de webshop) */}
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 12,
                                padding: '12px 14px',
                                borderBottom: '1.5px solid #F1F5F9',
                                backgroundColor: '#FFFFFF',
                              }}
                            >
                              <div
                                style={{
                                  width: 54,
                                  height: 54,
                                  borderRadius: 10,
                                  backgroundColor: '#F8FAFC',
                                  border: '1px solid #CBD5E1',
                                  position: 'relative',
                                  flexShrink: 0,
                                  overflow: 'hidden',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                }}
                              >
                                {product.image ? (
                                  /* eslint-disable-next-line @next/next/no-img-element */
                                  <img
                                    src={product.image}
                                    alt={product.name}
                                    style={{
                                      width: '100%',
                                      height: '100%',
                                      objectFit: isBadge ? 'contain' : 'cover',
                                    }}
                                  />
                                ) : (
                                  <i className={`fa-solid ${isBadge ? 'fa-certificate' : 'fa-shirt'}`} style={{ color: '#94A3B8', fontSize: '1.4rem' }}></i>
                                )}
                              </div>

                              <div style={{ flex: 1, minWidth: 0 }}>
                                <h3
                                  style={{
                                    margin: '0 0 2px',
                                    fontSize: '0.96rem',
                                    fontWeight: 900,
                                    color: '#162544',
                                    fontFamily: 'var(--font-heading, Nunito, sans-serif)',
                                    whiteSpace: 'nowrap',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    lineHeight: 1.25,
                                  }}
                                  title={product.name}
                                >
                                  {product.name}
                                </h3>
                                <div style={{ fontSize: '0.82rem', color: '#64748B', fontWeight: 600 }}>
                                  {formatPrice(product.price)}
                                  {product.active === false && (
                                    <span title="Verborgen in de webwinkel" style={{ marginLeft: 8, fontSize: '0.74rem', color: '#475569' }}>
                                      <i className="fa-solid fa-eye-slash" style={{ marginRight: 4 }}></i>Verborgen
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            {/* Maten & Aantallen: regeltje per regel */}
                            <div style={{ padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 6, flex: 1 }}>
                              {sizesList.map(sz => {
                                const qty = readStock(product.stock, sz)
                                const label = sz === DEFAULT_STOCK_KEY ? 'Voorraad' : `Maat ${sz}`
                                const isOutOfStock = qty === 0
                                const isLowStock = qty > 0 && qty < 6

                                // Enkel het stock cijfer en de omkadering krijgt kleur!
                                const stockColor = isOutOfStock ? '#DC2626' : isLowStock ? '#D97706' : '#16A34A'
                                const stockBorder = isOutOfStock ? '#F87171' : isLowStock ? '#FBBF24' : '#86EFAC'
                                const stockBg = isOutOfStock ? '#FEF2F2' : isLowStock ? '#FFFBEB' : '#F0FDF4'

                                return (
                                  <div
                                    key={sz}
                                    style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'space-between',
                                      padding: '4px 6px',
                                      borderRadius: 8,
                                      backgroundColor: '#FFFFFF',
                                      border: '1px solid #F1F5F9',
                                    }}
                                  >
                                    <span style={{ fontSize: '0.86rem', fontWeight: 700, color: '#162544' }}>
                                      {label}
                                    </span>

                                    {/* Stepper + Cijfer */}
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
                                      <button
                                        type="button"
                                        onClick={() => handleStockValueChange(product.id, sz, 'dec')}
                                        disabled={qty <= 0}
                                        title="Verminder met 1"
                                        style={{
                                          width: 26,
                                          height: 26,
                                          borderRadius: 6,
                                          border: '1px solid #CBD5E1',
                                          backgroundColor: '#FFFFFF',
                                          color: qty <= 0 ? '#CBD5E1' : '#162544',
                                          fontWeight: 900,
                                          fontSize: '0.9rem',
                                          cursor: qty <= 0 ? 'default' : 'pointer',
                                          display: 'flex',
                                          alignItems: 'center',
                                          justifyContent: 'center',
                                          lineHeight: 1,
                                        }}
                                      >
                                        −
                                      </button>
                                      <input
                                        type="number"
                                        min={0}
                                        value={qty}
                                        onChange={e => handleStockValueChange(product.id, sz, parseInt(e.target.value) || 0)}
                                        style={{
                                          width: 48,
                                          textAlign: 'center',
                                          padding: '3px 2px',
                                          borderRadius: 6,
                                          border: `1.5px solid ${stockBorder}`,
                                          fontSize: '0.92rem',
                                          fontWeight: 900,
                                          color: stockColor,
                                          backgroundColor: stockBg,
                                        }}
                                      />
                                      <button
                                        type="button"
                                        onClick={() => handleStockValueChange(product.id, sz, 'inc')}
                                        title="Vermeerder met 1"
                                        style={{
                                          width: 26,
                                          height: 26,
                                          borderRadius: 6,
                                          border: '1px solid #CBD5E1',
                                          backgroundColor: '#FFFFFF',
                                          color: '#162544',
                                          fontWeight: 900,
                                          fontSize: '0.9rem',
                                          cursor: 'pointer',
                                          display: 'flex',
                                          alignItems: 'center',
                                          justifyContent: 'center',
                                          lineHeight: 1,
                                        }}
                                      >
                                        +
                                      </button>
                                    </div>
                                  </div>
                                )
                              })}
                            </div>

                            {/* Opslaan per artikel knop */}
                            <div style={{ padding: '8px 14px 12px', borderTop: '1px solid #F1F5F9', backgroundColor: '#FAFAFA' }}>
                              <button
                                type="button"
                                onClick={() => handleSaveStock(product)}
                                disabled={savingStockId === product.id}
                                style={{
                                  width: '100%',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  gap: 6,
                                  padding: '7px 12px',
                                  borderRadius: 8,
                                  backgroundColor: '#243B6B',
                                  color: '#FFFFFF',
                                  fontWeight: 800,
                                  fontSize: '0.82rem',
                                  border: 'none',
                                  cursor: 'pointer',
                                  boxShadow: '0 2px 5px rgba(36,59,107,0.15)',
                                }}
                              >
                                <i className={`fa-solid ${savingStockId === product.id ? 'fa-spinner fa-spin' : 'fa-floppy-disk'}`}></i>
                                <span>{savingStockId === product.id ? 'Opslaan…' : isDirty ? 'Wijziging Opslaan' : 'Voorraad Opslaan'}</span>
                              </button>
                            </div>
                          </div>
                        )
                      })
                    )}
                  </div>
                </div>
              )
            })()}
          </div>
        )}

        {/* ======================================================== */}
        {/* TAB 3: WEBSHOP INSTELLINGEN                              */}
        {/* ======================================================== */}
        {activeTab === 'instellingen' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20, maxWidth: 740 }}>
            
            {/* 1. Bevestigingsmail naar koper */}
            <div style={{
              backgroundColor: '#F8FAFC',
              borderRadius: 16,
              border: enableCustomerEmail ? '1.5px solid #CBD5E1' : '1.5px solid #E2E8F0',
              padding: '22px 26px',
              transition: 'all 0.2s ease',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8, gap: 14 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <div style={{
                    width: 36,
                    height: 36,
                    borderRadius: 10,
                    backgroundColor: enableCustomerEmail ? '#EBF0F9' : '#E2E8F0',
                    color: enableCustomerEmail ? '#243B6B' : '#64748B',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '1rem',
                    transition: 'all 0.2s ease',
                  }}>
                    <i className="fa-solid fa-envelope-circle-check"></i>
                  </div>
                  <div>
                    <strong style={{ fontSize: '1.08rem', color: '#162544', display: 'block', lineHeight: 1.2 }}>
                      Bevestigingsmail naar Koper
                    </strong>
                    <span style={{
                      fontSize: '0.72rem',
                      fontWeight: 800,
                      textTransform: 'uppercase',
                      letterSpacing: '0.04em',
                      color: enableCustomerEmail ? '#15803D' : '#991B1B',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      marginTop: 2,
                    }}>
                      <span style={{ width: 6, height: 6, borderRadius: '50%', backgroundColor: enableCustomerEmail ? '#16A34A' : '#DC2626' }}></span>
                      {enableCustomerEmail ? 'Ingeschakeld' : 'Uitgeschakeld'}
                    </span>
                  </div>
                </div>

                {/* iOS-style toggle switch */}
                <button
                  type="button"
                  role="switch"
                  aria-checked={enableCustomerEmail}
                  onClick={() => setEnableCustomerEmail(prev => !prev)}
                  title={enableCustomerEmail ? 'Klik om uit te schakelen' : 'Klik om in te schakelen'}
                  style={{
                    width: 50,
                    height: 28,
                    borderRadius: 14,
                    backgroundColor: enableCustomerEmail ? '#166534' : '#CBD5E1',
                    border: 'none',
                    cursor: 'pointer',
                    position: 'relative',
                    transition: 'background-color 0.2s ease',
                    padding: 2,
                    display: 'inline-flex',
                    alignItems: 'center',
                    flexShrink: 0,
                    boxShadow: enableCustomerEmail ? '0 2px 6px rgba(22, 101, 52, 0.3)' : 'none',
                  }}
                >
                  <span
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: '50%',
                      backgroundColor: '#FFFFFF',
                      boxShadow: '0 2px 4px rgba(0,0,0,0.2)',
                      transform: enableCustomerEmail ? 'translateX(22px)' : 'translateX(0px)',
                      transition: 'transform 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
                      display: 'block',
                    }}
                  />
                </button>
              </div>

              <p style={{ margin: '0 0 12px', fontSize: '0.86rem', color: '#64748B', lineHeight: 1.5 }}>
                Verstuurt automatisch een bestelbevestiging met de gestructureerde mededeling (KM-XXXX) en besteldetails naar het e-mailadres van de koper.
              </p>

              {!enableCustomerEmail && (
                <div style={{
                  padding: '10px 14px',
                  borderRadius: 10,
                  backgroundColor: '#FEF2F2',
                  border: '1px solid #FECACA',
                  color: '#991B1B',
                  fontSize: '0.84rem',
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                }}>
                  <i className="fa-solid fa-triangle-exclamation"></i>
                  <span>Kopers ontvangen geen automatische bevestigingsmail bij het afronden van een bestelling.</span>
                </div>
              )}
            </div>

            {/* 2. Financieel e-mailadres */}
            <div style={{
              backgroundColor: '#F8FAFC',
              borderRadius: 16,
              border: enableFinancialEmail ? '1.5px solid #CBD5E1' : '1.5px solid #E2E8F0',
              padding: '22px 26px',
              transition: 'all 0.2s ease',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8, gap: 14 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <div style={{
                    width: 36,
                    height: 36,
                    borderRadius: 10,
                    backgroundColor: enableFinancialEmail ? '#EEF5F1' : '#E2E8F0',
                    color: enableFinancialEmail ? '#166534' : '#64748B',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '1rem',
                    transition: 'all 0.2s ease',
                  }}>
                    <i className="fa-solid fa-file-invoice-dollar"></i>
                  </div>
                  <div>
                    <strong style={{ fontSize: '1.08rem', color: '#162544', display: 'block', lineHeight: 1.2 }}>
                      Financiële Notificatiemail
                    </strong>
                    <span style={{
                      fontSize: '0.72rem',
                      fontWeight: 800,
                      textTransform: 'uppercase',
                      letterSpacing: '0.04em',
                      color: enableFinancialEmail ? '#15803D' : '#991B1B',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      marginTop: 2,
                    }}>
                      <span style={{ width: 6, height: 6, borderRadius: '50%', backgroundColor: enableFinancialEmail ? '#16A34A' : '#DC2626' }}></span>
                      {enableFinancialEmail ? 'Ingeschakeld' : 'Uitgeschakeld'}
                    </span>
                  </div>
                </div>

                {/* iOS-style toggle switch */}
                <button
                  type="button"
                  role="switch"
                  aria-checked={enableFinancialEmail}
                  onClick={() => setEnableFinancialEmail(prev => !prev)}
                  title={enableFinancialEmail ? 'Klik om uit te schakelen' : 'Klik om in te schakelen'}
                  style={{
                    width: 50,
                    height: 28,
                    borderRadius: 14,
                    backgroundColor: enableFinancialEmail ? '#166534' : '#CBD5E1',
                    border: 'none',
                    cursor: 'pointer',
                    position: 'relative',
                    transition: 'background-color 0.2s ease',
                    padding: 2,
                    display: 'inline-flex',
                    alignItems: 'center',
                    flexShrink: 0,
                    boxShadow: enableFinancialEmail ? '0 2px 6px rgba(22, 101, 52, 0.3)' : 'none',
                  }}
                >
                  <span
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: '50%',
                      backgroundColor: '#FFFFFF',
                      boxShadow: '0 2px 4px rgba(0,0,0,0.2)',
                      transform: enableFinancialEmail ? 'translateX(22px)' : 'translateX(0px)',
                      transition: 'transform 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
                      display: 'block',
                    }}
                  />
                </button>
              </div>

              <p style={{ margin: '0 0 16px', fontSize: '0.86rem', color: '#64748B', lineHeight: 1.5 }}>
                Ontvangt automatisch een e-mailbericht wanneer een bestelling via overschrijving geplaatst wordt, zodat de bankoverschrijving gecontroleerd en geverifieerd kan worden.
              </p>

              <div>
                <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 800, color: '#162544', textTransform: 'uppercase', marginBottom: 6 }}>
                  E-mailadres Financieel Verantwoordelijke
                </label>
                <input
                  type="email"
                  value={webshopFinancialEmail}
                  onChange={e => setWebshopFinancialEmail(e.target.value)}
                  placeholder="financieel@kriko-m.be"
                  disabled={!enableFinancialEmail}
                  style={{
                    width: '100%',
                    maxWidth: 500,
                    padding: '10px 14px',
                    border: '1.5px solid #CBD5E1',
                    borderRadius: 8,
                    fontSize: '0.92rem',
                    fontWeight: 700,
                    color: '#162544',
                    backgroundColor: enableFinancialEmail ? '#FFFFFF' : '#F1F5F9',
                    cursor: enableFinancialEmail ? 'text' : 'not-allowed',
                    opacity: enableFinancialEmail ? 1 : 0.65,
                  }}
                />
              </div>

              {!enableFinancialEmail && (
                <div style={{
                  marginTop: 12,
                  padding: '10px 14px',
                  borderRadius: 10,
                  backgroundColor: '#FEF2F2',
                  border: '1px solid #FECACA',
                  color: '#991B1B',
                  fontSize: '0.84rem',
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                }}>
                  <i className="fa-solid fa-triangle-exclamation"></i>
                  <span>Er wordt geen notificatie gestuurd naar de financiële verantwoordelijke bij nieuwe bestellingen.</span>
                </div>
              )}
            </div>

            {/* 3. Webshopverantwoordelijke e-mailadres */}
            <div style={{
              backgroundColor: '#F8FAFC',
              borderRadius: 16,
              border: enableTeamEmail ? '1.5px solid #CBD5E1' : '1.5px solid #E2E8F0',
              padding: '22px 26px',
              transition: 'all 0.2s ease',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8, gap: 14 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <div style={{
                    width: 36,
                    height: 36,
                    borderRadius: 10,
                    backgroundColor: enableTeamEmail ? '#EBF0F9' : '#E2E8F0',
                    color: enableTeamEmail ? '#243B6B' : '#64748B',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '1rem',
                    transition: 'all 0.2s ease',
                  }}>
                    <i className="fa-solid fa-envelope"></i>
                  </div>
                  <div>
                    <strong style={{ fontSize: '1.08rem', color: '#162544', display: 'block', lineHeight: 1.2 }}>
                      Notificatiemail Webshopteam
                    </strong>
                    <span style={{
                      fontSize: '0.72rem',
                      fontWeight: 800,
                      textTransform: 'uppercase',
                      letterSpacing: '0.04em',
                      color: enableTeamEmail ? '#15803D' : '#991B1B',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      marginTop: 2,
                    }}>
                      <span style={{ width: 6, height: 6, borderRadius: '50%', backgroundColor: enableTeamEmail ? '#16A34A' : '#DC2626' }}></span>
                      {enableTeamEmail ? 'Ingeschakeld' : 'Uitgeschakeld'}
                    </span>
                  </div>
                </div>

                {/* iOS-style toggle switch */}
                <button
                  type="button"
                  role="switch"
                  aria-checked={enableTeamEmail}
                  onClick={() => setEnableTeamEmail(prev => !prev)}
                  title={enableTeamEmail ? 'Klik om uit te schakelen' : 'Klik om in te schakelen'}
                  style={{
                    width: 50,
                    height: 28,
                    borderRadius: 14,
                    backgroundColor: enableTeamEmail ? '#166534' : '#CBD5E1',
                    border: 'none',
                    cursor: 'pointer',
                    position: 'relative',
                    transition: 'background-color 0.2s ease',
                    padding: 2,
                    display: 'inline-flex',
                    alignItems: 'center',
                    flexShrink: 0,
                    boxShadow: enableTeamEmail ? '0 2px 6px rgba(22, 101, 52, 0.3)' : 'none',
                  }}
                >
                  <span
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: '50%',
                      backgroundColor: '#FFFFFF',
                      boxShadow: '0 2px 4px rgba(0,0,0,0.2)',
                      transform: enableTeamEmail ? 'translateX(22px)' : 'translateX(0px)',
                      transition: 'transform 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
                      display: 'block',
                    }}
                  />
                </button>
              </div>

              <p style={{ margin: '0 0 16px', fontSize: '0.86rem', color: '#64748B', lineHeight: 1.5 }}>
                Dit e-mailadres (webshop / uniformverantwoordelijke) ontvangt een notificatie bij elke nieuwe bestelling om artikelen klaar te leggen.
              </p>

              <div>
                <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 800, color: '#162544', textTransform: 'uppercase', marginBottom: 6 }}>
                  E-mailadres Webshopverantwoordelijke
                </label>
                <input
                  type="email"
                  value={webshopEmail}
                  onChange={e => setWebshopEmail(e.target.value)}
                  placeholder="bestellingen@kriko-m.be"
                  disabled={!enableTeamEmail}
                  style={{
                    width: '100%',
                    maxWidth: 500,
                    padding: '10px 14px',
                    border: '1.5px solid #CBD5E1',
                    borderRadius: 8,
                    fontSize: '0.92rem',
                    fontWeight: 700,
                    color: '#162544',
                    backgroundColor: enableTeamEmail ? '#FFFFFF' : '#F1F5F9',
                    cursor: enableTeamEmail ? 'text' : 'not-allowed',
                    opacity: enableTeamEmail ? 1 : 0.65,
                  }}
                />
              </div>

              <div style={{ marginTop: 16 }}>
                <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 800, color: '#162544', textTransform: 'uppercase', marginBottom: 6 }}>
                  Telefoonnummer / GSM Uniformverantwoordelijke
                </label>
                <input
                  type="tel"
                  value={webshopPhone}
                  onChange={e => setWebshopPhone(e.target.value)}
                  placeholder="bv. 0470 12 34 56"
                  style={{
                    width: '100%',
                    maxWidth: 500,
                    padding: '10px 14px',
                    border: '1.5px solid #CBD5E1',
                    borderRadius: 8,
                    fontSize: '0.92rem',
                    fontWeight: 700,
                    color: '#162544',
                    backgroundColor: '#FFFFFF',
                  }}
                />
                <span style={{ fontSize: '0.8rem', color: '#64748B', marginTop: 4, display: 'block' }}>
                  Dit nummer wordt getoond op de bestelbevestiging, de PDF en in de e-mail naar de koper voor vragen rond de afhaling van uniformen.
                </span>
              </div>

              {!enableTeamEmail && (
                <div style={{
                  marginTop: 12,
                  padding: '10px 14px',
                  borderRadius: 10,
                  backgroundColor: '#FEF2F2',
                  border: '1px solid #FECACA',
                  color: '#991B1B',
                  fontSize: '0.84rem',
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                }}>
                  <i className="fa-solid fa-triangle-exclamation"></i>
                  <span>Het webshopteam ontvangt geen automatische notificatiemail bij nieuwe bestellingen.</span>
                </div>
              )}
            </div>

            {/* 4. Rekeningnummer & Betaalgegevens (Overschrijvingen) */}
            <div style={{
              backgroundColor: '#F8FAFC',
              borderRadius: 16,
              border: '1.5px solid #CBD5E1',
              padding: '22px 26px',
              transition: 'all 0.2s ease',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8, gap: 14 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <div style={{
                    width: 36,
                    height: 36,
                    borderRadius: 10,
                    backgroundColor: '#EBF0F9',
                    color: '#243B6B',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '1rem',
                  }}>
                    <i className="fa-solid fa-building-columns"></i>
                  </div>
                  <div>
                    <strong style={{ fontSize: '1.08rem', color: '#162544', display: 'block', lineHeight: 1.2 }}>
                      Rekeningnummer Overschrijvingen (IBAN)
                    </strong>
                    <span style={{
                      fontSize: '0.72rem',
                      fontWeight: 800,
                      textTransform: 'uppercase',
                      letterSpacing: '0.04em',
                      color: isGroepsleiding ? '#15803D' : '#64748B',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      marginTop: 2,
                    }}>
                      <span style={{ width: 6, height: 6, borderRadius: '50%', backgroundColor: isGroepsleiding ? '#16A34A' : '#94A3B8' }}></span>
                      {isGroepsleiding ? 'Beheer door Groepsleiding' : 'Alleen-lezen (Groepsleiding)'}
                    </span>
                  </div>
                </div>
              </div>

              <p style={{ margin: '0 0 16px', fontSize: '0.86rem', color: '#64748B', lineHeight: 1.5 }}>
                Naar dit bankrekeningnummer schrijven kopers het bedrag over bij een webshopbestelling. Dit nummer wordt automatisch vermeld in de bevestigingsmail, de bestel-PDF en op de website.
              </p>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 800, color: '#162544', textTransform: 'uppercase', marginBottom: 6 }}>
                    Rekeningnummer (IBAN)
                  </label>
                  <input
                    type="text"
                    value={bankIban}
                    onChange={e => setBankIban(e.target.value)}
                    placeholder="BE59 7360 6413 2626"
                    disabled={!isGroepsleiding}
                    style={{
                      width: '100%',
                      maxWidth: 500,
                      padding: '10px 14px',
                      border: '1.5px solid #CBD5E1',
                      borderRadius: 8,
                      fontSize: '0.95rem',
                      fontFamily: 'monospace',
                      fontWeight: 700,
                      letterSpacing: '0.05em',
                      color: '#162544',
                      backgroundColor: isGroepsleiding ? '#FFFFFF' : '#F1F5F9',
                      cursor: isGroepsleiding ? 'text' : 'not-allowed',
                      opacity: isGroepsleiding ? 1 : 0.7,
                    }}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 800, color: '#162544', textTransform: 'uppercase', marginBottom: 6 }}>
                    Naam Rekeninghouder / Begunstigde
                  </label>
                  <input
                    type="text"
                    value={bankHolder}
                    onChange={e => setBankHolder(e.target.value)}
                    placeholder="Scouts Kriko-M vzw"
                    disabled={!isGroepsleiding}
                    style={{
                      width: '100%',
                      maxWidth: 500,
                      padding: '10px 14px',
                      border: '1.5px solid #CBD5E1',
                      borderRadius: 8,
                      fontSize: '0.92rem',
                      fontWeight: 700,
                      color: '#162544',
                      backgroundColor: isGroepsleiding ? '#FFFFFF' : '#F1F5F9',
                      cursor: isGroepsleiding ? 'text' : 'not-allowed',
                      opacity: isGroepsleiding ? 1 : 0.7,
                    }}
                  />
                  <span style={{ fontSize: '0.8rem', color: '#64748B', marginTop: 4, display: 'block' }}>
                    De officiële benaming van de rekening (bv. &ldquo;Scouts Kriko-M vzw&rdquo;).
                  </span>
                </div>
              </div>

              {!isGroepsleiding && (
                <div style={{
                  marginTop: 14,
                  padding: '10px 14px',
                  borderRadius: 10,
                  backgroundColor: '#F1F5F9',
                  border: '1px solid #CBD5E1',
                  color: '#475569',
                  fontSize: '0.84rem',
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                }}>
                  <i className="fa-solid fa-lock" style={{ color: '#64748B' }}></i>
                  <span>Het bankrekeningnummer kan enkel gewijzigd worden door accounts met de rol Groepsleiding.</span>
                </div>
              )}
            </div>

            {/* Save Button */}
            <div style={{ marginTop: 8 }}>
              <button
                type="button"
                onClick={handleSaveSettings}
                disabled={savingSettings}
                style={{
                  padding: '13px 28px',
                  borderRadius: 12,
                  backgroundColor: '#243B6B',
                  color: '#FFFFFF',
                  border: 'none',
                  fontWeight: 900,
                  fontSize: '0.95rem',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 10,
                  boxShadow: '0 4px 14px rgba(36, 59, 107, 0.25)',
                  transition: 'all 0.2s ease',
                }}
                className="action-card-hover"
              >
                <i className="fa-solid fa-floppy-disk"></i>
                <span>{savingSettings ? 'Opslaan…' : 'Instellingen Opslaan'}</span>
              </button>
            </div>

          </div>
        )}

      </div>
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
    </div>
  )
}
