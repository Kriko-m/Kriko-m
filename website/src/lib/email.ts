import { Resend } from 'resend'
import jsPDF from 'jspdf'
import { OrderItem } from '@/lib/types'

// Resend-client. Wordt alleen server-side gebruikt (API routes).
// RESEND_API_KEY moet gezet zijn; RESEND_FROM moet een geverifieerd afzenderdomein zijn.
const FROM_WEBSHOP = process.env.RESEND_FROM || 'Scouts Kriko-M Webshop <bestellingen@kriko-m.be>'
const FROM_CONTACT = process.env.RESEND_FROM_CONTACT || process.env.RESEND_FROM || 'Scouts Kriko-M <groepsleiding@kriko-m.be>'
const BCC = process.env.RESEND_BCC || ''

function getClient(): Resend | null {
  const key = process.env.RESEND_API_KEY
  if (!key) return null
  return new Resend(key)
}

import { formatPrice as euro } from './utils'
// HTML-escape voor tekst EN attribuutwaarden (href="..."): ook aanhalingstekens.
const esc = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')

// Telefoonnummer voor een tel:-link: enkel cijfers en een eventuele leidende +.
const telHref = (phone: string) => {
  const trimmed = phone.trim()
  return (trimmed.startsWith('+') ? '+' : '') + trimmed.replace(/[^0-9]/g, '')
}

interface OrderConfirmationParams {
  to: string
  orderRef: string
  customerName: string
  phone?: string
  items: OrderItem[]
  total: number
  communication: string
  bankIban: string
  bankHolder: string
  paymentMethod?: 'overschrijving' | 'cash'
  webshopEmail?: string
  webshopPhone?: string
}

export function createOrderPdfBuffer(params: OrderConfirmationParams): Buffer {
  const { orderRef, customerName, phone, items, total, communication, bankIban, bankHolder, paymentMethod = 'overschrijving', webshopPhone } = params
  const isCash = paymentMethod === 'cash'

  const doc = new jsPDF({ unit: 'pt', format: 'a4' })
  const pageWidth = doc.internal.pageSize.getWidth()

  // Header bar
  doc.setFillColor(22, 37, 68) // #162544
  doc.rect(0, 0, pageWidth, 85, 'F')

  doc.setTextColor(255, 255, 255)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(18)
  doc.text('Scouts Kriko-M — Besteloverzicht', 40, 36)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(11)
  doc.text(`Bestelnummer: ${orderRef}`, 40, 54)
  doc.text(`Klant: ${customerName}${phone ? `  |  Tel: ${phone}` : ''}`, 40, 70)

  let y = 110

  // Box 1: Betalingsinformatie
  doc.setFillColor(240, 236, 228) // #F0ECE4
  doc.roundedRect(40, y, pageWidth - 80, isCash ? 85 : 120, 6, 6, 'F')

  doc.setTextColor(22, 37, 68)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(13)
  doc.text('Betalingsinformatie', 56, y + 24)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10)
  doc.setTextColor(50, 50, 50)

  if (isCash) {
    doc.text('Betaalmethode: Betaling bij afhaling (Cash / Payconiq)', 56, y + 44)
    doc.text(`Te betalen bedrag bij afhaling: ${euro(total)} (gepaste hoeveelheid cash vereist)`, 56, y + 62)
    y += 105
  } else {
    doc.text('Betaalmethode: Handmatige bankoverschrijving', 56, y + 44)
    doc.text(`Begunstigde: ${bankHolder}`, 56, y + 60)
    doc.text(`IBAN: ${bankIban}`, 56, y + 76)
    doc.text(`Mededeling bij overschrijving: ${communication || orderRef}`, 56, y + 92)
    doc.setFont('helvetica', 'bold')
    doc.text(`Te overschrijven bedrag: ${euro(total)}`, 56, y + 108)
    y += 140
  }

  // Box 2: Bestelde artikelen
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(13)
  doc.setTextColor(22, 37, 68)
  doc.text('Bestelde artikelen', 40, y + 10)
  y += 24

  // Table header
  doc.setFillColor(235, 240, 249)
  doc.rect(40, y, pageWidth - 80, 22, 'F')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10)
  doc.setTextColor(22, 37, 68)
  doc.text('Aantal & Artikel', 50, y + 15)
  doc.text('Maat', pageWidth - 200, y + 15)
  doc.text('Totaal', pageWidth - 50, y + 15, { align: 'right' })
  y += 22

  // Table rows
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10)
  doc.setTextColor(40, 40, 40)

  items.forEach((item) => {
    const itemPrice = typeof item.price === 'number' && !isNaN(item.price) ? item.price : (Number(item.price) || 0)
    const itemQty = typeof item.quantity === 'number' && !isNaN(item.quantity) ? item.quantity : (Number(item.quantity) || 1)

    doc.text(`${itemQty}x ${item.name}`, 50, y + 16)
    doc.text(`${item.size || 'Standaard'}`, pageWidth - 200, y + 16)
    doc.text(euro(itemPrice * itemQty), pageWidth - 50, y + 16, { align: 'right' })

    doc.setDrawColor(230, 230, 230)
    doc.line(40, y + 22, pageWidth - 40, y + 22)
    y += 22
  })

  // Total row
  y += 10
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(12)
  doc.setTextColor(101, 11, 25) // #650B19
  doc.text('Totaalbedrag:', 50, y + 12)
  doc.text(euro(total), pageWidth - 50, y + 12, { align: 'right' })

  // Footer notes
  y += 45
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.setTextColor(100, 100, 100)
  if (webshopPhone) {
    doc.text(`Afhaling wordt rechtstreeks besproken met de uniformverantwoordelijke (tel: ${webshopPhone}).`, 40, y)
  } else {
    doc.text('Afhaling wordt rechtstreeks besproken met de uniformverantwoordelijke.', 40, y)
  }
  doc.text('Scouts Kriko-M vzw | Industriepark-Noord 33, 9100 Sint-Niklaas | groepsleiding@kriko-m.be', 40, y + 16)

  const arrayBuffer = doc.output('arraybuffer')
  return Buffer.from(arrayBuffer)
}

export async function sendOrderConfirmation(params: OrderConfirmationParams) {
  const resend = getClient()
  if (!resend) {
    console.warn('RESEND_API_KEY ontbreekt in environment variables; bevestigingsmail niet verstuurd.')
    return
  }

  const { to, orderRef, customerName, items, total, communication, bankIban, bankHolder, paymentMethod = 'overschrijving', webshopPhone } = params

  const isCash = paymentMethod === 'cash'

  const itemRows = items
    .map(
      (i) => `<tr>
        <td style="padding:8px 0;border-bottom:1px solid #E5DFD5;"><strong>${i.quantity}×</strong> ${esc(i.name)} <span style="color:#666;">(Maat: ${esc(i.size)})</span></td>
        <td style="padding:8px 0;border-bottom:1px solid #E5DFD5;text-align:right;white-space:nowrap;font-weight:600;">${euro(i.price * i.quantity)}</td>
      </tr>`
    )
    .join('')

  const paymentBlockHtml = isCash
    ? `<div style="background:#EEF5F1;border:1.5px solid #C2D9C9;border-radius:10px;padding:16px 20px;margin-top:18px;">
        <h3 style="margin:0 0 6px;font-size:15px;color:#1A3D2A;font-weight:bold;">Betaling bij afhaling (Cash / Payconiq)</h3>
        <p style="margin:0 0 10px;font-size:13px;color:#1A3D2A;line-height:1.5;">
          Je hebt gekozen om te betalen bij afhaling via Payconiq of cash. <strong>Let op:</strong> bij een contante betaling vragen we vriendelijk doch uitdrukkelijk om steeds een <strong>gepaste hoeveelheid cash</strong> mee te brengen.
        </p>
        <div style="background:#FFFFFF;border:1px solid #C2D9C9;border-radius:8px;padding:10px 14px;display:flex;justify-content:space-between;align-items:center;">
          <span style="font-size:13px;color:#1A3D2A;font-weight:600;">Te betalen bedrag bij afhaling:</span>
          <strong style="font-size:16px;color:#1A3D2A;">${euro(total)}</strong>
        </div>
      </div>`
    : `<div style="background:#F0ECE4;border:1.5px solid #E2E8F0;border-radius:10px;padding:16px 20px;margin-top:18px;">
        <h3 style="margin:0 0 10px;font-size:15px;color:#162544;font-weight:bold;">Betalingsinstructies Bankoverschrijving</h3>
        <table style="width:100%;border-collapse:collapse;font-size:13px;">
          <tr><td style="padding:4px 0;color:#666;width:120px;">Begunstigde:</td><td style="padding:4px 0;font-weight:bold;color:#162544;">${esc(bankHolder)}</td></tr>
          <tr><td style="padding:4px 0;color:#666;">IBAN:</td><td style="padding:4px 0;font-family:monospace;font-weight:bold;color:#162544;letter-spacing:0.05em;">${esc(bankIban)}</td></tr>
          <tr><td style="padding:4px 0;color:#666;">Bedrag:</td><td style="padding:4px 0;font-weight:bold;font-size:15px;color:#162544;">${euro(total)}</td></tr>
          <tr><td style="padding:4px 0;color:#666;">Mededeling:</td><td style="padding:4px 0;font-family:monospace;font-weight:bold;font-size:15px;color:#162544;letter-spacing:0.05em;">${esc(communication)}</td></tr>
        </table>
      </div>`

  const html = `<!doctype html><html><body style="margin:0;background:#F0ECE4;font-family:Arial,Helvetica,sans-serif;color:#2b2b2b;">
    <div style="max-width:580px;margin:0 auto;padding:24px;">
      <div style="background:#162544;color:#fff;padding:20px 24px;border-radius:12px 12px 0 0;">
        <h1 style="margin:0;font-size:20px;">Bedankt voor je bestelling</h1>
        <p style="margin:6px 0 0;opacity:.9;font-size:14px;">Bestelnummer: <strong>${esc(orderRef)}</strong></p>
      </div>
      <div style="background:#fff;padding:24px;border-radius:0 0 12px 12px;box-shadow:0 2px 8px rgba(0,0,0,0.05);">
        <p style="margin:0 0 14px;font-size:15px;">Beste ${esc(customerName)},</p>
        <p style="margin:0 0 18px;line-height:1.5;font-size:14px;color:#444;">
          We hebben je bestelling goed ontvangen. ${isCash ? 'Je betaalt bij afhaling via Payconiq of cash (steeds een gepaste hoeveelheid cash voorzien).' : 'Gelieve het totaalbedrag over te schrijven met onderstaande gegevens.'}
        </p>

        <h3 style="margin:0 0 8px;font-size:14px;color:#162544;text-transform:uppercase;letter-spacing:0.04em;">Bestelde Artikelen</h3>
        <table style="width:100%;border-collapse:collapse;margin-bottom:16px;font-size:14px;">
          ${itemRows}
          <tr>
            <td style="padding:12px 0 0;font-weight:bold;font-size:15px;color:#162544;">Totaalbedrag:</td>
            <td style="padding:12px 0 0;text-align:right;font-weight:bold;font-size:16px;color:#650B19;">${euro(total)}</td>
          </tr>
        </table>

        ${paymentBlockHtml}

        <div style="background:#FAF6EE;border:1px solid #EADECC;border-radius:8px;padding:14px 18px;margin-top:20px;">
          <strong style="color:#162544;font-size:14px;display:block;margin-bottom:4px;">Afhaling van je bestelling</strong>
          <p style="margin:0;font-size:13px;color:#444;line-height:1.5;">
            Bestelde artikelen worden niet per post verzonden, maar persoonlijk overhandigd aan onze lokalen. Onze uniformverantwoordelijke neemt binnenkort via bericht (WhatsApp / SMS) of telefonisch contact met je op om een geschikt afhaalmoment af te spreken.
          </p>
          ${webshopPhone ? `<p style="margin:10px 0 0;font-size:13px;color:#1A3D2A;"><strong>Vragen over de afhaling?</strong> Contacteer onze uniformverantwoordelijke op <a href="tel:${esc(telHref(webshopPhone))}" style="color:#650B19;font-weight:bold;text-decoration:underline;">${esc(webshopPhone)}</a>.</p>` : ''}
        </div>
        
        <div style="margin:20px 0 0;padding-top:16px;border-top:1px solid #eee;font-size:13px;color:#888;line-height:1.4;">
          Stevige linkerhand,<br/>
          <strong>Scouts Kriko-M vzw</strong><br/>
          Industriepark-Noord 33, 9100 Sint-Niklaas
        </div>
      </div>
    </div>
  </body></html>`

  const paymentTextLines = isCash
    ? [
        `Betalingsmethode: Betaling bij afhaling (Cash / Payconiq)`,
        `Gelieve bij cash betaling steeds de gepaste hoeveelheid cash (${euro(total)}) mee te brengen.`,
      ]
    : [
        `Betalingsmethode: Handmatige bankoverschrijving`,
        `Begunstigde: ${bankHolder}`,
        `IBAN: ${bankIban}`,
        `Bedrag: ${euro(total)}`,
        `Mededeling bij overschrijving: ${communication}`,
      ]

  const text = [
    `Bedankt voor je bestelling (${orderRef})!`,
    ``,
    `Beste ${customerName},`,
    `We hebben je bestelling succesvol ontvangen.`,
    ``,
    `Bestelde artikelen:`,
    ...items.map((i) => `- ${i.quantity}x ${i.name} (Maat: ${i.size}): ${euro(i.price * i.quantity)}`),
    ``,
    `Totaalbedrag: ${euro(total)}`,
    ``,
    ...paymentTextLines,
    ``,
    `Afhaling: De afhaling van je bestelling wordt rechtstreeks besproken met de uniformverantwoordelijke.${webshopPhone ? ` Zij nemen contact met je op via ${webshopPhone} (ook bereikbaar voor vragen).` : ''}`,
    ``,
    `Stevige linkerhand,`,
    `Scouts Kriko-M vzw`,
  ].join('\n')

  let pdfAttachment = undefined
  try {
    const pdfBuffer = createOrderPdfBuffer(params)
    pdfAttachment = [
      {
        filename: `Bestelling_${orderRef}.pdf`,
        content: pdfBuffer,
      },
    ]
  } catch (pdfErr) {
    console.warn('Kon PDF-bijlage niet genereren voor e-mail:', pdfErr)
  }

  const res = await resend.emails.send({
    from: FROM_WEBSHOP,
    to,
    ...(BCC ? { bcc: BCC.split(',').map((s) => s.trim()).filter(Boolean) } : {}),
    subject: `Bevestiging bestelling ${orderRef} — Scouts Kriko-M`,
    html,
    text,
    ...(pdfAttachment ? { attachments: pdfAttachment } : {}),
  })

  if (res.error) {
    console.error('Resend fout bij verzenden bestelbevestiging:', res.error)
  }
}

interface WebshopOrderNotificationParams {
  to: string
  orderRef: string
  customerName: string
  phone?: string
  email?: string
  items: OrderItem[]
  total: number
  communication: string
  bankIban: string
  bankHolder: string
  paymentMethod?: 'overschrijving' | 'cash'
}

export async function sendWebshopOrderNotification(params: WebshopOrderNotificationParams) {
  const resend = getClient()
  if (!resend) {
    console.warn('RESEND_API_KEY ontbreekt; notificatiemail niet verstuurd.')
    return
  }

  const { to, orderRef, customerName, phone, email, items, total, paymentMethod = 'overschrijving' } = params
  const isCash = paymentMethod === 'cash'
  const cleanPhone = phone ? phone.trim() : ''
  const waPhone = cleanPhone.replace(/[^0-9]/g, '')

  const itemRows = items
    .map(
      (i) => `<tr>
        <td style="padding:8px;border-bottom:1px solid #eee;"><strong>${i.quantity}×</strong> ${esc(i.name)}</td>
        <td style="padding:8px;border-bottom:1px solid #eee;">${esc(i.size)}</td>
        <td style="padding:8px;border-bottom:1px solid #eee;text-align:right;">${euro(i.price)}</td>
        <td style="padding:8px;border-bottom:1px solid #eee;text-align:right;font-weight:bold;">${euro(i.price * i.quantity)}</td>
      </tr>`
    )
    .join('')

  const html = `<!doctype html><html><body style="margin:0;background:#F0ECE4;font-family:Arial,Helvetica,sans-serif;color:#2b2b2b;">
    <div style="max-width:600px;margin:0 auto;padding:24px;">
      <div style="background:#162544;color:#fff;padding:20px 24px;border-radius:12px 12px 0 0;">
        <h1 style="margin:0;font-size:20px;">Nieuwe Bestelling Webwinkel</h1>
        <p style="margin:6px 0 0;opacity:.9;font-size:14px;">Bestelnummer: <strong>${esc(orderRef)}</strong></p>
      </div>
      <div style="background:#fff;padding:24px;border-radius:0 0 12px 12px;box-shadow:0 2px 8px rgba(0,0,0,0.05);">
        <p style="margin:0 0 16px;font-size:15px;line-height:1.5;">
          Beste uniform- en webwinkelverantwoordelijke,<br/><br/>
          Er is een nieuwe bestelling geplaatst via de webwinkel van Scouts Kriko-M.
        </p>

        <div style="background:#F0ECE4;border-radius:10px;padding:16px 18px;margin-bottom:20px;">
          <h3 style="margin:0 0 10px;font-size:15px;color:#162544;">Gegevens Koper &amp; Contact</h3>
          <table style="width:100%;border-collapse:collapse;font-size:14px;">
            <tr><td style="padding:4px 0;color:#666;width:140px;">Naam koper:</td><td style="padding:4px 0;font-weight:bold;color:#162544;">${esc(customerName)}</td></tr>
            <tr>
              <td style="padding:4px 0;color:#666;">Telefoonnummer:</td>
              <td style="padding:4px 0;font-weight:bold;">
                ${cleanPhone ? `<a href="tel:${esc(telHref(cleanPhone))}" style="color:#162544;text-decoration:underline;">${esc(cleanPhone)}</a> &nbsp;&bull;&nbsp; <a href="https://wa.me/${waPhone}" target="_blank" style="color:#25D366;font-weight:bold;text-decoration:none;">WhatsApp</a>` : '<span style="color:#888;">(Niet ingevuld)</span>'}
              </td>
            </tr>
            <tr>
              <td style="padding:4px 0;color:#666;">E-mailadres:</td>
              <td style="padding:4px 0;">${email ? `<a href="mailto:${esc(email)}" style="color:#162544;">${esc(email)}</a>` : '<span style="color:#888;">(Geen e-mailadres opgegeven &mdash; koper downloadt PDF)</span>'}</td>
            </tr>
            <tr><td style="padding:4px 0;color:#666;">Betaalmethode:</td><td style="padding:4px 0;font-weight:bold;color:${isCash ? '#166534' : '#1E3A8A'};">${isCash ? 'Betaling bij afhaling (Cash / Payconiq)' : 'Overschrijving'}</td></tr>
            <tr><td style="padding:4px 0;color:#666;">Totaalbedrag:</td><td style="padding:4px 0;font-weight:bold;font-size:16px;color:#650B19;">${euro(total)}</td></tr>
          </table>
        </div>

        <h3 style="margin:0 0 12px;font-size:15px;color:#162544;">Bestelde Artikelen</h3>
        <table style="width:100%;border-collapse:collapse;font-size:14px;margin-bottom:20px;">
          <thead>
            <tr style="background:#f8f9fa;text-align:left;">
              <th style="padding:8px;border-bottom:2px solid #ddd;">Artikel</th>
              <th style="padding:8px;border-bottom:2px solid #ddd;">Maat</th>
              <th style="padding:8px;border-bottom:2px solid #ddd;text-align:right;">Stukprijs</th>
              <th style="padding:8px;border-bottom:2px solid #ddd;text-align:right;">Subtotaal</th>
            </tr>
          </thead>
          <tbody>
            ${itemRows}
            <tr>
              <td colspan="3" style="padding:12px 8px 0;font-weight:bold;text-align:right;">Totaalbedrag:</td>
              <td style="padding:12px 8px 0;text-align:right;font-weight:bold;font-size:16px;color:#650B19;">${euro(total)}</td>
            </tr>
          </tbody>
        </table>

        <div style="background:#EBF0F9;border:1px solid #CBD5E1;border-radius:8px;padding:12px 16px;font-size:13px;color:#162544;line-height:1.5;">
          <strong>Actie vereist:</strong> Neem contact op met de koper via bericht (SMS of WhatsApp: <strong>${esc(cleanPhone)}</strong>) om de afhaling af te spreken.
        </div>
      </div>
    </div>
  </body></html>`

  const text = [
    `Nieuwe Webwinkel Bestelling (${orderRef})`,
    ``,
    `Naam koper: ${customerName}`,
    `Telefoonnummer: ${cleanPhone}`,
    `E-mailadres: ${email || '(Geen)'}`,
    `Betaalmethode: ${isCash ? 'Betaling bij afhaling (Cash / Payconiq)' : 'Overschrijving'}`,
    `Totaalbedrag: ${euro(total)}`,
    ``,
    `Bestelde artikelen:`,
    ...items.map((i) => `- ${i.quantity}x ${i.name} (${i.size}): ${euro(i.price * i.quantity)}`),
    ``,
    `Neem contact op via bericht (SMS/WhatsApp op ${cleanPhone}) om de afhaling af te spreken.`,
  ].join('\n')

  const res = await resend.emails.send({
    from: FROM_WEBSHOP,
    to,
    subject: `Nieuwe Webwinkel Bestelling ${orderRef} — ${customerName} (${cleanPhone})`,
    html,
    text,
  })

  if (res.error) {
    console.error('Resend fout bij verzenden bestelnotificatie naar webshop:', res.error)
  }
}

interface FinancialOrderNotificationParams {
  to: string
  orderRef: string
  customerName: string
  phone?: string
  email?: string
  items: OrderItem[]
  total: number
  communication: string
  bankIban: string
  bankHolder: string
}

export async function sendFinancialOrderNotification(params: FinancialOrderNotificationParams) {
  const resend = getClient()
  if (!resend) {
    console.warn('RESEND_API_KEY ontbreekt; financiële notificatiemail niet verstuurd.')
    return
  }

  const { to, orderRef, customerName, phone, email, items, total, communication } = params
  const cleanPhone = phone ? phone.trim() : ''

  const itemRows = items
    .map(
      (i) => `<tr>
        <td style="padding:6px 0;border-bottom:1px solid #eee;">${i.quantity}× ${esc(i.name)} <span style="color:#888;">(${esc(i.size)})</span></td>
        <td style="padding:6px 0;border-bottom:1px solid #eee;text-align:right;white-space:nowrap;">${euro(i.price * i.quantity)}</td>
      </tr>`
    )
    .join('')

  const html = `<!doctype html><html><body style="margin:0;background:#F0ECE4;font-family:Arial,Helvetica,sans-serif;color:#2b2b2b;">
    <div style="max-width:580px;margin:0 auto;padding:24px;">
      <div style="background:#162544;color:#fff;padding:20px 24px;border-radius:12px 12px 0 0;">
        <h1 style="margin:0;font-size:20px;">Webwinkel Bestelling via Overschrijving</h1>
        <p style="margin:6px 0 0;opacity:.9;font-size:14px;">Bestelnummer: <strong>${esc(orderRef)}</strong></p>
      </div>
      <div style="background:#fff;padding:24px;border-radius:0 0 12px 12px;box-shadow:0 2px 8px rgba(0,0,0,0.05);">
        <p style="margin:0 0 16px;font-size:15px;line-height:1.5;">
          Beste financieel verantwoordelijke,<br/><br/>
          Er is een nieuwe bestelling geplaatst via overschrijving in de webwinkel van Scouts Kriko-M.
        </p>

        <div style="background:#F0ECE4;border-radius:10px;padding:16px 18px;margin-bottom:20px;">
          <h3 style="margin:0 0 10px;font-size:15px;color:#162544;">Overschrijvingsgegevens</h3>
          <table style="width:100%;border-collapse:collapse;font-size:14px;">
            <tr><td style="padding:4px 0;color:#666;width:140px;">Koper:</td><td style="padding:4px 0;font-weight:bold;color:#162544;">${esc(customerName)} ${cleanPhone ? `(${esc(cleanPhone)})` : ''}</td></tr>
            ${email ? `<tr><td style="padding:4px 0;color:#666;">E-mailadres:</td><td style="padding:4px 0;">${esc(email)}</td></tr>` : ''}
            <tr><td style="padding:4px 0;color:#666;">Te ontvangen bedrag:</td><td style="padding:4px 0;font-weight:bold;font-size:16px;color:#650B19;">${euro(total)}</td></tr>
            <tr><td style="padding:4px 0;color:#666;">Mededeling:</td><td style="padding:4px 0;font-weight:bold;font-family:monospace;font-size:15px;color:#162544;letter-spacing:0.05em;">${esc(communication)}</td></tr>
          </table>
        </div>

        <h3 style="margin:0 0 10px;font-size:14px;color:#162544;">Bestelde Artikelen</h3>
        <table style="width:100%;border-collapse:collapse;margin-bottom:20px;font-size:14px;">${itemRows}</table>

        <div style="background:#EBF0F9;border:1px solid #CBD5E1;border-radius:8px;padding:12px 16px;font-size:13px;color:#162544;line-height:1.4;">
          Controleer de bankrekening op ontvangst van de overschrijving. Zodra het bedrag ontvangen is, kan de status in het leidingsportaal worden aangepast naar <strong>Betaald</strong>.
        </div>
      </div>
    </div>
  </body></html>`

  const text = [
    `Webwinkel Bestelling via Overschrijving (${orderRef})`,
    ``,
    `Beste financieel verantwoordelijke,`,
    `Er is een nieuwe bestelling geplaatst via overschrijving:`,
    ``,
    `Koper: ${customerName} ${cleanPhone ? `(${cleanPhone})` : ''}`,
    email ? `E-mail: ${email}` : '',
    `Te ontvangen bedrag: ${euro(total)}`,
    `Mededeling: ${communication}`,
    ``,
    `Bestelde artikelen:`,
    ...items.map((i) => `- ${i.quantity}x ${i.name} (${i.size}): ${euro(i.price * i.quantity)}`),
    ``,
    `Gelieve de bankrekening te controleren en de status in het portaal aan te passen naar Betaald zodra ontvangen.`,
  ].filter(Boolean).join('\n')

  const res = await resend.emails.send({
    from: FROM_WEBSHOP,
    to,
    subject: `Nieuwe bestelling overschrijving: ${orderRef} (${euro(total)}) — ${customerName}`,
    html,
    text,
  })

  if (res.error) {
    console.error('Resend fout bij verzenden financiële notificatie:', res.error)
  }
}

interface ContactFormNotificationParams {
  to?: string
  name: string
  email: string
  subject?: string
  message: string
}

export async function sendContactFormNotification(params: ContactFormNotificationParams) {
  const resend = getClient()
  if (!resend) {
    console.warn('⚠️ RESEND_API_KEY ontbreekt in environment variables; contactmail niet verstuurd.')
    return { ok: false, error: 'RESEND_API_KEY ontbreekt' }
  }

  const { name, email, subject, message } = params
  const to = params.to || 'groepsleiding@kriko-m.be'
  const emailSubject = subject?.trim()
    ? `[Contactformulier] ${subject.trim()} — ${name}`
    : `Nieuw bericht via het contactformulier — ${name}`

  const html = `<!doctype html><html><body style="margin:0;background:#F0ECE4;font-family:Arial,Helvetica,sans-serif;color:#2b2b2b;">
    <div style="max-width:600px;margin:0 auto;padding:24px;">
      <div style="background:#650B19;color:#fff;padding:20px 24px;border-radius:12px 12px 0 0;">
        <h1 style="margin:0;font-size:20px;">Nieuw Contactbericht</h1>
        <p style="margin:6px 0 0;opacity:.9;font-size:14px;">Ontvangen via het contactformulier op de website</p>
      </div>
      <div style="background:#fff;padding:24px;border-radius:0 0 12px 12px;box-shadow:0 2px 8px rgba(0,0,0,0.05);">
        <div style="background:#F0ECE4;border-radius:10px;padding:16px 18px;margin-bottom:20px;">
          <h3 style="margin:0 0 10px;font-size:15px;color:#650B19;">Afzender</h3>
          <table style="width:100%;border-collapse:collapse;font-size:14px;">
            <tr><td style="padding:4px 0;color:#666;width:120px;">Naam:</td><td style="padding:4px 0;font-weight:bold;">${esc(name)}</td></tr>
            <tr><td style="padding:4px 0;color:#666;">E-mailadres:</td><td style="padding:4px 0;"><a href="mailto:${esc(email)}" style="color:#650B19;font-weight:bold;">${esc(email)}</a></td></tr>
            ${subject?.trim() ? `<tr><td style="padding:4px 0;color:#666;">Onderwerp:</td><td style="padding:4px 0;font-weight:bold;">${esc(subject.trim())}</td></tr>` : ''}
          </table>
        </div>

        <h3 style="margin:0 0 10px;font-size:15px;color:#650B19;">Bericht</h3>
        <div style="background:#FAF8F5;border:1px solid #E5DFD5;border-radius:8px;padding:16px;white-space:pre-wrap;line-height:1.6;font-size:14px;color:#2B2B2B;">${esc(message)}</div>

        <p style="margin:24px 0 0;font-size:13px;color:#777;line-height:1.5;">
          Je kan direct op deze e-mail antwoorden om contact op te nemen met <strong>${esc(name)}</strong> (<a href="mailto:${esc(email)}" style="color:#650B19;">${esc(email)}</a>).
        </p>
      </div>
    </div>
  </body></html>`

  const text = [
    `Nieuw bericht via het contactformulier van Scouts Kriko-M`,
    ``,
    `Naam: ${name}`,
    `E-mailadres: ${email}`,
    ...(subject?.trim() ? [`Onderwerp: ${subject.trim()}`] : []),
    ``,
    `Bericht:`,
    message,
    ``,
    `---`,
    `Beantwoord deze e-mail om rechtstreeks te antwoorden naar ${email}.`,
  ].join('\n')

  const res = await resend.emails.send({
    from: FROM_CONTACT,
    to,
    replyTo: email,
    subject: emailSubject,
    html,
    text,
  })

  if (res.error) {
    console.error('⚠️ Resend fout bij verzenden contactmail:', res.error)
    return { ok: false, error: res.error }
  } else {
    console.log('✅ Contactformulier e-mail succesvol verzonden van', FROM_CONTACT, 'naar:', to, 'ID:', res.data?.id)
    return { ok: true, data: res.data }
  }
}


/* ─── Evenementen: bevestiging van een inschrijving ─────────────────── */

interface EventRegistrationConfirmationParams {
  to: string
  eventTitle: string
  formTitle: string
  eventWhen: string
  eventLocation: string
  reference: string
  voornaam: string
  naam: string
  lines: { name: string; quantity: number; price: number }[]
  answers: { label: string; value: string }[]
  total: number
  paymentChoice: 'overschrijving' | 'ter_plaatse'
  bankIban: string
  bankHolder: string
  /** Tekstblokken onder "Na het inschrijven" in het formulier. */
  afterTexts: { title: string; text: string }[]
  pageUrl: string
  /** Andere open formulieren van hetzelfde evenement (bv. Kubb-toernooi bij de BBQ). */
  otherForms?: { title: string; url: string }[]
}

export async function sendEventRegistrationConfirmation(params: EventRegistrationConfirmationParams) {
  const resend = getClient()
  if (!resend) {
    console.warn('RESEND_API_KEY ontbreekt; bevestigingsmail voor de inschrijving niet verstuurd.')
    return { ok: false }
  }

  const {
    to, eventTitle, formTitle, eventWhen, eventLocation, reference, voornaam, naam, lines, answers,
    total, paymentChoice, bankIban, bankHolder, afterTexts, pageUrl, otherForms = [],
  } = params
  const extras = afterTexts.filter(t => t.title.trim() || t.text.trim())
  const onSite = paymentChoice === 'ter_plaatse'
  const filledAnswers = answers.filter(a => a.value.trim())

  const lineRows = lines.map(l => `<tr>
      <td style="padding:8px 0;border-bottom:1px solid #E5DFD5;"><strong>${l.quantity}&times;</strong> ${esc(l.name)}</td>
      <td style="padding:8px 0;border-bottom:1px solid #E5DFD5;text-align:right;white-space:nowrap;font-weight:600;">${l.price > 0 ? euro(l.price * l.quantity) : ''}</td>
    </tr>`).join('')

  const paymentHtml = total <= 0
    ? ''
    : onSite
      ? `<div style="background:#EEF5F1;border:1.5px solid #C2D9C9;border-radius:10px;padding:16px 20px;margin-top:18px;">
          <h3 style="margin:0 0 6px;font-size:15px;color:#1A3D2A;">Betalen aan de kassa</h3>
          <p style="margin:0;font-size:13px;color:#1A3D2A;line-height:1.5;">Je betaalt <strong>${euro(total)}</strong> bij aankomst aan de kassa (cash of Payconiq). Liever toch vooraf overschrijven? Dat kan nog altijd met de gegevens hieronder.</p>
          <p style="margin:10px 0 0;font-size:13px;color:#1A3D2A;">IBAN <strong style="font-family:monospace;">${esc(bankIban)}</strong> &middot; mededeling <strong style="font-family:monospace;">${esc(reference)}</strong></p>
        </div>`
      : `<div style="background:#F0ECE4;border:1.5px solid #E2E8F0;border-radius:10px;padding:16px 20px;margin-top:18px;">
          <h3 style="margin:0 0 10px;font-size:15px;color:#162544;">Betalen via overschrijving</h3>
          <table style="width:100%;border-collapse:collapse;font-size:13px;">
            ${bankHolder ? `<tr><td style="padding:4px 0;color:#666;width:120px;">Begunstigde:</td><td style="padding:4px 0;font-weight:bold;color:#162544;">${esc(bankHolder)}</td></tr>` : ''}
            <tr><td style="padding:4px 0;color:#666;width:120px;">IBAN:</td><td style="padding:4px 0;font-family:monospace;font-weight:bold;color:#162544;letter-spacing:0.05em;">${esc(bankIban)}</td></tr>
            <tr><td style="padding:4px 0;color:#666;">Bedrag:</td><td style="padding:4px 0;font-weight:bold;font-size:15px;color:#162544;">${euro(total)}</td></tr>
            <tr><td style="padding:4px 0;color:#666;">Mededeling:</td><td style="padding:4px 0;font-family:monospace;font-weight:bold;font-size:15px;color:#162544;letter-spacing:0.05em;">${esc(reference)}</td></tr>
          </table>
          <p style="margin:10px 0 0;font-size:12px;color:#666;">Vermeld zeker de mededeling, zo vinden we je betaling meteen terug. Niet betaald voor het evenement? Dan betaal je gewoon aan de kassa.</p>
        </div>`

  const html = `<!doctype html><html><body style="margin:0;background:#F0ECE4;font-family:Arial,Helvetica,sans-serif;color:#2b2b2b;">
    <div style="max-width:580px;margin:0 auto;padding:24px;">
      <div style="background:#650B19;color:#fff;padding:20px 24px;border-radius:12px 12px 0 0;">
        <h1 style="margin:0;font-size:20px;">Je bent ingeschreven!</h1>
        <p style="margin:6px 0 0;opacity:.9;font-size:14px;">${esc(eventTitle)}${eventWhen ? ` &middot; ${esc(eventWhen)}` : ''}</p>
      </div>
      <div style="background:#fff;padding:24px;border-radius:0 0 12px 12px;box-shadow:0 2px 8px rgba(0,0,0,0.05);">
        <p style="margin:0 0 14px;font-size:15px;">Dag ${esc(voornaam)},</p>
        <p style="margin:0 0 18px;line-height:1.5;font-size:14px;color:#444;">
          We hebben je inschrijving voor <strong>${esc(formTitle)}</strong> goed ontvangen op naam van <strong>${esc(`${voornaam} ${naam}`)}</strong>.
          Je inschrijvingsnummer is <strong style="font-family:monospace;">${esc(reference)}</strong>.
        </p>

        ${lines.length || total > 0 ? `<h3 style="margin:0 0 8px;font-size:14px;color:#162544;text-transform:uppercase;letter-spacing:0.04em;">Je inschrijving</h3>` : ''}
        <table style="width:100%;border-collapse:collapse;margin-bottom:8px;font-size:14px;">
          ${lineRows}
          ${total > 0 ? `<tr>
            <td style="padding:12px 0 0;font-weight:bold;font-size:15px;color:#162544;">Totaal</td>
            <td style="padding:12px 0 0;text-align:right;font-weight:bold;font-size:16px;color:#650B19;">${euro(total)}</td>
          </tr>` : ''}
        </table>

        ${filledAnswers.length ? `<table style="width:100%;border-collapse:collapse;margin-top:12px;font-size:13px;">
          ${filledAnswers.map(a => `<tr><td style="padding:4px 12px 4px 0;color:#666;vertical-align:top;">${esc(a.label)}</td><td style="padding:4px 0;white-space:pre-wrap;">${esc(a.value)}</td></tr>`).join('')}
        </table>` : ''}

        ${paymentHtml}

        ${extras.map(t => `<div style="background:#FAF6EE;border:1px solid #EADECC;border-radius:8px;padding:14px 18px;margin-top:20px;font-size:13px;color:#444;line-height:1.55;">${t.title.trim() ? `<strong style="display:block;margin-bottom:4px;color:#162544;font-size:14px;">${esc(t.title.trim())}</strong>` : ''}${t.text.trim() ? `<div style="white-space:pre-wrap;">${esc(t.text.trim())}</div>` : ''}</div>`).join('')}

        ${otherForms.map(f => `<p style="margin:16px 0 0;"><a href="${esc(f.url)}" style="display:inline-block;background:#650B19;color:#FFFFFF;text-decoration:none;font-weight:bold;font-size:13px;padding:10px 16px;border-radius:8px;">Ook inschrijven: ${esc(f.title)}</a></p>`).join('')}

        ${eventLocation ? `<p style="margin:18px 0 0;font-size:13px;color:#444;"><strong>Waar:</strong> ${esc(eventLocation)}</p>` : ''}
        <p style="margin:8px 0 0;font-size:13px;color:#444;">Iets aanpassen? Antwoord gewoon op deze mail.</p>
        <p style="margin:8px 0 0;font-size:13px;"><a href="${esc(pageUrl)}" style="color:#650B19;font-weight:bold;">Bekijk het evenement</a></p>

        <div style="margin:20px 0 0;padding-top:16px;border-top:1px solid #eee;font-size:13px;color:#888;line-height:1.4;">
          Tot dan!<br/>
          <strong>Scouts Kriko-M vzw</strong><br/>
          Industriepark-Noord 33, 9100 Sint-Niklaas
        </div>
      </div>
    </div>
  </body></html>`

  const text = [
    `Dag ${voornaam},`,
    ``,
    `We hebben je inschrijving voor ${formTitle} goed ontvangen op naam van ${voornaam} ${naam}.`,
    `Inschrijvingsnummer: ${reference}`,
    eventWhen ? `Wanneer: ${eventWhen}` : '',
    eventLocation ? `Waar: ${eventLocation}` : '',
    ``,
    ...lines.map(l => `${l.quantity}x ${l.name}: ${euro(l.price * l.quantity)}`),
    `Totaal: ${euro(total)}`,
    ...(filledAnswers.length ? ['', ...filledAnswers.map(a => `${a.label}: ${a.value}`)] : []),
    ``,
    ...(total > 0
      ? onSite
        ? [`Je betaalt ${euro(total)} aan de kassa (cash of Payconiq).`, `Toch vooraf overschrijven: ${bankIban}, mededeling ${reference}.`]
        : [`Betalen via overschrijving:`, `IBAN: ${bankIban}${bankHolder ? ` (${bankHolder})` : ''}`, `Bedrag: ${euro(total)}`, `Mededeling: ${reference}`]
      : []),
    ...extras.flatMap(t => ['', ...[t.title.trim(), t.text.trim()].filter(Boolean)]),
    ...otherForms.map(f => `Ook inschrijven voor ${f.title}: ${f.url}`),
    ``,
    `Iets aanpassen? Antwoord gewoon op deze mail.`,
    pageUrl,
    ``,
    `Scouts Kriko-M vzw`,
  ].filter((l, i, arr) => !(l === '' && arr[i - 1] === '')).join('\n')

  const res = await resend.emails.send({
    from: FROM_CONTACT,
    to,
    subject: `Inschrijving ${formTitle} (${reference})`,
    html,
    text,
  })
  if (res.error) {
    console.error('Resend fout bij bevestiging inschrijving:', res.error)
    return { ok: false }
  }
  return { ok: true }
}
