import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase'
import { Product, OrderItem } from '@/lib/types'
import { normalizeSettings } from '@/lib/db'
import { sendOrderConfirmation, sendWebshopOrderNotification, sendFinancialOrderNotification } from '@/lib/email'
import { checkRateLimit } from '@/lib/rate-limit'

// Eenvoudige mededeling en bestelnummer (bijv. KM-0001)
function generateCommunication(orderNumber: number): string {
  return `KM-${String(orderNumber).padStart(4, '0')}`
}

const MAX_CART_LINES = 30
const MAX_QTY_PER_LINE = 50
const MAX_ID_LENGTH = 100
const MAX_SIZE_LENGTH = 40

// Is de gekozen maat geldig voor dit product? Kentekens en artikelen zonder
// maten worden altijd als 'Standaard' besteld (zie KentekenCard/ShopProductCard).
function isValidSize(product: Product, size: string): boolean {
  const sizes = Array.isArray(product.sizes) ? product.sizes.filter(s => typeof s === 'string') : []
  if (sizes.includes(size)) return true
  return size === 'Standaard' && (sizes.length === 0 || product.category === 'kentekens')
}

// Optioneel tekstveld: enkel strings, getrimd, met maximale lengte. null = ongeldig.
function optionalText(value: unknown, maxLength: number): string | null {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed.length <= maxLength ? trimmed : null
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null)
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: 'Ongeldig verzoek.' }, { status: 400 })
    }
    const { customer_name, child_name, child_tak, phone, email, cart, kriko_hp_verify, _sec_token, payment_method } = body

    // 1. Slimme honeypot check tegen geautomatiseerde web-crawlers
    if (typeof kriko_hp_verify === 'string' && kriko_hp_verify.trim() !== '') {
      return NextResponse.json({ error: 'Ongeldig verzoek.' }, { status: 400 })
    }

    // 2. Script-timing check (verplicht token = tijdstip waarop het formulier geladen werd).
    //    Een negatief verschil (klok van het toestel loopt voor) wordt aanvaard.
    const tokenTime = Number(_sec_token)
    if (_sec_token === undefined || _sec_token === null || !Number.isFinite(tokenTime) || tokenTime <= 0) {
      return NextResponse.json({ error: 'Ongeldig verzoek. Herlaad de pagina en probeer opnieuw.' }, { status: 400 })
    }
    const elapsed = Date.now() - tokenTime
    if (elapsed >= 0 && elapsed < 250) {
      return NextResponse.json({ error: 'Verzoek te snel verwerkt. Probeer het opnieuw.' }, { status: 400 })
    }

    // Basis-validatie: Naam + Telefoonnummer verplicht, E-mailadres optioneel
    const trimmedName = typeof customer_name === 'string' ? customer_name.trim() : ''
    const trimmedPhone = typeof phone === 'string' ? phone.trim() : ''
    const trimmedEmail = typeof email === 'string' ? email.trim() : ''
    const childName = optionalText(child_name, 120)
    const childTak = optionalText(child_tak, 40)

    if (!trimmedName) {
      return NextResponse.json({ error: 'Vul je naam in.' }, { status: 400 })
    }
    if (!trimmedPhone) {
      return NextResponse.json({ error: 'Vul een telefoonnummer in zodat de uniformverantwoordelijke contact kan opnemen.' }, { status: 400 })
    }
    if (trimmedName.length > 120 || trimmedPhone.length > 50 || trimmedEmail.length > 160 || childName === null || childTak === null) {
      return NextResponse.json({ error: 'Een van de velden is te lang of ongeldig.' }, { status: 400 })
    }
    if (trimmedEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(trimmedEmail)) {
      return NextResponse.json({ error: 'Vul een geldig e-mailadres in of laat het veld leeg.' }, { status: 400 })
    }
    if (!Array.isArray(cart) || cart.length === 0) {
      return NextResponse.json({ error: 'Je winkelmandje is leeg.' }, { status: 400 })
    }
    if (cart.length > MAX_CART_LINES) {
      return NextResponse.json({ error: `Je winkelmandje bevat te veel verschillende artikelen (max. ${MAX_CART_LINES}).` }, { status: 400 })
    }

    const paymentMethod: 'overschrijving' | 'cash' = payment_method === 'cash' ? 'cash' : 'overschrijving'

    // 3. Rate limiting (elke bestelling verstuurt e-mails)
    if (!(await checkRateLimit(req, 'orders'))) {
      return NextResponse.json(
        { error: 'Er werden vanaf deze verbinding net al enkele bestellingen geplaatst. Wacht een kwartiertje en probeer opnieuw, of neem contact met ons op.' },
        { status: 429 }
      )
    }

    const supabase = createAdminClient()

    // Bank- en instellingsgegevens ophalen
    const { data: rawSettings } = await supabase
      .from('settings')
      .select('*')
      .single()
    const settings = normalizeSettings(rawSettings)
    // Geen hardgecodeerde fallbacks: deze gegevens komen uit de settings-tabel.
    const bankIban = settings?.bank_iban || ''
    const bankHolder = settings?.bank_holder || ''
    const webshopEmail = settings?.webshop_email || settings?.contact_email || ''
    const webshopPhone = settings?.webshop_phone || ''
    const webshopFinancialEmail = settings?.webshop_financial_email || ''
    const enableCustomerEmail = settings?.webshop_enable_customer_email !== false
    const enableTeamEmail = settings?.webshop_enable_team_email !== false
    const enableFinancialEmail = settings?.webshop_enable_financial_email !== false

    // Catalogus ophalen: prijs, naam en maten komen ALTIJD uit de database.
    const { data: products, error: productsError } = await supabase
      .from('shop_products')
      .select('id, name, price, sizes, active, category')
    if (productsError) throw productsError
    const catalogue = new Map<string, Product>((products as Product[] ?? []).map((p: Product) => [p.id, p]))

    // Mandje valideren: onbekende, inactieve of ongeldige artikelen weigeren.
    const validatedCart: OrderItem[] = []
    let total = 0
    for (const item of cart) {
      if (!item || typeof item !== 'object') {
        return NextResponse.json({ error: 'Je winkelmandje bevat een ongeldig artikel.' }, { status: 400 })
      }
      const id = typeof item.id === 'string' ? item.id : ''
      const size = typeof item.size === 'string' && item.size.trim() ? item.size.trim() : 'Standaard'
      const qty = Number(item.quantity)
      const prod = id && id.length <= MAX_ID_LENGTH ? catalogue.get(id) : undefined

      if (!prod || !prod.active) {
        return NextResponse.json(
          { error: 'Een artikel in je winkelmandje is niet meer beschikbaar. Verwijder het uit je mandje en probeer opnieuw.' },
          { status: 400 }
        )
      }
      if (size.length > MAX_SIZE_LENGTH || !isValidSize(prod, size)) {
        return NextResponse.json(
          { error: `De gekozen maat voor "${prod.name}" bestaat niet (meer). Kies opnieuw een maat.` },
          { status: 400 }
        )
      }
      if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY_PER_LINE) {
        return NextResponse.json(
          { error: `Ongeldig aantal voor "${prod.name}" (1 tot ${MAX_QTY_PER_LINE}).` },
          { status: 400 }
        )
      }
      const price = Number(prod.price)
      if (!Number.isFinite(price) || price < 0) {
        return NextResponse.json({ error: `"${prod.name}" heeft geen geldige prijs. Neem contact met ons op.` }, { status: 400 })
      }

      validatedCart.push({ id: prod.id, name: prod.name, size, price, quantity: qty })
      total += price * qty
    }

    total = Math.round(total * 100) / 100

    // Bestelling aanmaken
    let inserted: { id: string; order_number?: number; order_ref?: string } | null = null
    let insertError: Error | { message?: string } | null = null

    const orderPayload: Record<string, unknown> = {
      status: 'niet_betaald',
      payment_method: paymentMethod,
      customer_name: trimmedName,
      child_name: childName,
      child_tak: childTak,
      phone: trimmedPhone,
      email: trimmedEmail,
      items: validatedCart,
      total,
      communication: '',
    }

    // Poging 1: Standaard insert met phone en status niet_betaald
    const firstAttempt = await supabase
      .from('orders')
      .insert(orderPayload)
      .select('id, order_number, order_ref')
      .single()

    if (firstAttempt.error) {
      const errMsg = firstAttempt.error.message || ''
      // Indien kolom 'phone' nog niet bestaat vóór de SQL-migratie:
      const withoutPhone = { ...orderPayload }
      delete withoutPhone.phone

      // Indien status 'niet_betaald' constraint nog niet gemigreerd is:
      const fallbackStatus = errMsg.includes('orders_status_check') ? 'pending' : 'niet_betaald'

      const fallbackAttempt = await supabase
        .from('orders')
        .insert({
          ...withoutPhone,
          status: fallbackStatus,
        })
        .select('id, order_number, order_ref')
        .single()
      
      inserted = fallbackAttempt.data
      insertError = fallbackAttempt.error
    } else {
      inserted = firstAttempt.data
      insertError = firstAttempt.error
    }

    if (insertError || !inserted) throw insertError ?? new Error('Insert mislukt')

    // Eenvoudige gestructureerde mededeling en order referentie KM-0001
    const orderNum = inserted.order_number || Math.floor(1000 + Math.random() * 9000)
    const communication = generateCommunication(orderNum)
    const orderRef = communication

    const { error: updateError } = await supabase
      .from('orders')
      .update({ communication })
      .eq('id', inserted.id)

    if (updateError) {
      console.warn('Kon communication niet updaten op order:', updateError)
    }

    // E-mails parallel verzenden via Promise.allSettled om server-reactietijd bij traag internet te minimaliseren
    const emailPromises: Promise<unknown>[] = []

    // 1. E-mail naar koper (ENKEL indien e-mailadres is ingevuld)
    if (enableCustomerEmail && trimmedEmail) {
      emailPromises.push(
        sendOrderConfirmation({
          to: trimmedEmail,
          orderRef,
          customerName: trimmedName,
          phone: trimmedPhone,
          items: validatedCart,
          total,
          communication,
          bankIban,
          bankHolder,
          paymentMethod,
          webshopEmail,
          webshopPhone,
        }).catch((mailErr) => {
          console.error('Koper bevestigingsmail mislukt:', mailErr)
        })
      )
    }

    // 2. Notificatiemail naar uniform- en webwinkelverantwoordelijke
    if (enableTeamEmail && webshopEmail) {
      emailPromises.push(
        sendWebshopOrderNotification({
          to: webshopEmail,
          orderRef,
          customerName: trimmedName,
          phone: trimmedPhone,
          email: trimmedEmail,
          items: validatedCart,
          total,
          communication,
          bankIban,
          bankHolder,
          paymentMethod,
        }).catch((orderMailErr) => {
          console.error('Notificatiemail mislukt:', orderMailErr)
        })
      )
    }

    // 3. Notificatiemail naar financieel verantwoordelijke (enkel bij overschrijving)
    if (enableFinancialEmail && paymentMethod === 'overschrijving' && webshopFinancialEmail) {
      emailPromises.push(
        sendFinancialOrderNotification({
          to: webshopFinancialEmail,
          orderRef,
          customerName: trimmedName,
          phone: trimmedPhone,
          email: trimmedEmail,
          items: validatedCart,
          total,
          communication,
          bankIban,
          bankHolder,
        }).catch((finMailErr) => {
          console.error('Financiële notificatiemail mislukt:', finMailErr)
        })
      )
    }

    if (emailPromises.length > 0) {
      await Promise.allSettled(emailPromises)
    }

    return NextResponse.json({
      order_ref: orderRef,
      communication,
      total,
      items: validatedCart,
      bank_iban: bankIban,
      bank_holder: bankHolder,
      webshop_email: webshopEmail,
      webshop_phone: webshopPhone,
      payment_method: paymentMethod,
      customer_name: trimmedName,
      phone: trimmedPhone,
      email: trimmedEmail,
    })
  } catch (err) {
    console.error('Orders API error:', err)
    return NextResponse.json({ error: 'Server error. Probeer het opnieuw.' }, { status: 500 })
  }
}
