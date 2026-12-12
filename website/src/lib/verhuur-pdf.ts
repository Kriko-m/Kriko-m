import jsPDF from 'jspdf'
import {
  computeSettlement,
  formatDateTime,
  formatNumber,
  formatPeriod,
  nightsBetween,
  nightsLabel,
  type RentalRequest,
} from './verhuur'

// ALLEEN server-side. Afrekening van de waarborg als PDF (zelfde stijl als de bestel-PDF).

/** "€ 1.234,50" zonder speciale spaties (de standaardfont van jsPDF kent die niet). */
function euro(n: number): string {
  const [int, dec] = Math.abs(n).toFixed(2).split('.')
  return `${n < 0 ? '- ' : ''}€ ${int.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${dec}`
}

const clean = (s: string) => s.replace(/[  ]/g, ' ')

export function createSettlementPdf(r: RentalRequest, bankIban: string): Buffer {
  const st = computeSettlement(r)
  const doc = new jsPDF({ unit: 'pt', format: 'a4' })
  const W = doc.internal.pageSize.getWidth()
  const right = W - 40

  // Kop
  doc.setFillColor(101, 11, 25) // #650B19
  doc.rect(0, 0, W, 85, 'F')
  doc.setTextColor(255, 255, 255)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(18)
  doc.text('Scouts Kriko-M - Afrekening waarborg', 40, 36)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(11)
  doc.text(clean(`${r.reference}  |  ${r.group_name}`), 40, 54)
  doc.text(clean(`${formatPeriod(r.arrival, r.departure)} (${nightsLabel(nightsBetween(r.arrival, r.departure))})`), 40, 70)

  let y = 115
  const heading = (title: string) => {
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(13)
    doc.setTextColor(58, 7, 16)
    doc.text(title, 40, y)
    y += 14
  }
  const tableHead = (cols: [string, number, 'left' | 'right'][]) => {
    doc.setFillColor(240, 236, 228)
    doc.rect(40, y, W - 80, 20, 'F')
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(9)
    doc.setTextColor(58, 7, 16)
    for (const [label, x, align] of cols) doc.text(label, x, y + 14, { align })
    y += 20
    doc.setFont('helvetica', 'normal')
    doc.setTextColor(40, 40, 40)
  }
  const rowLine = () => {
    doc.setDrawColor(230, 230, 230)
    doc.line(40, y + 6, right, y + 6)
    y += 20
  }

  // Meterstanden
  if (st.lines.length) {
    heading('Verbruik (meterstanden)')
    tableHead([['Meter', 50, 'left'], ['Begin', 250, 'right'], ['Einde', 320, 'right'], ['Verbruik', 400, 'right'], ['Tarief', 470, 'right'], ['Bedrag', right - 10, 'right']])
    doc.setFontSize(10)
    for (const l of st.lines) {
      y += 8
      doc.text(clean(l.label), 50, y)
      doc.text(clean(formatNumber(l.start) || '-'), 250, y, { align: 'right' })
      doc.text(clean(formatNumber(l.end) || '-'), 320, y, { align: 'right' })
      doc.text(clean(l.complete ? `${formatNumber(l.used)} ${l.unit}` : '-'), 400, y, { align: 'right' })
      doc.text(clean(`${euro(l.price)}/${l.unit}`), 470, y, { align: 'right' })
      doc.text(euro(l.amount), right - 10, y, { align: 'right' })
      rowLine()
      y -= 8
    }
    y += 20
  }

  // Kosten
  if (st.costs.length) {
    heading('Schade en andere kosten')
    tableHead([['Omschrijving', 50, 'left'], ['Bedrag', right - 10, 'right']])
    doc.setFontSize(10)
    for (const c of st.costs) {
      y += 8
      doc.text(clean(c.label), 50, y)
      doc.text(euro(c.amount), right - 10, y, { align: 'right' })
      rowLine()
      y -= 8
    }
    y += 20
  }

  // Overzicht
  heading('Afrekening')
  const sum = (label: string, value: string, bold = false) => {
    y += 8
    doc.setFont('helvetica', bold ? 'bold' : 'normal')
    doc.setFontSize(bold ? 12 : 10)
    doc.setTextColor(bold ? 101 : 40, bold ? 11 : 40, bold ? 25 : 40)
    doc.text(label, 50, y)
    doc.text(value, right - 10, y, { align: 'right' })
    y += 14
  }
  sum('Betaalde waarborg', euro(st.deposit))
  sum('Verbruik (elektriciteit, gas, water)', euro(-st.egw))
  if (st.costs.length) sum('Schade en andere kosten', euro(-st.extra))
  doc.setDrawColor(200, 200, 200)
  doc.line(40, y, right, y)
  y += 6
  if (st.balance >= 0) sum('Terug te storten aan de groep', euro(st.balance), true)
  else sum('Nog te betalen door de groep', euro(-st.balance), true)

  y += 16
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10)
  doc.setTextColor(60, 60, 60)
  if (st.balance > 0) {
    doc.text('We storten dit bedrag terug op het rekeningnummer waarvan de waarborg betaald werd.', 40, y)
  } else if (st.balance < 0) {
    doc.text(clean(`Gelieve dit bedrag over te schrijven naar ${bankIban} met mededeling ${r.reference}.`), 40, y)
  }

  // Voet
  doc.setFontSize(9)
  doc.setTextColor(120, 120, 120)
  const footY = doc.internal.pageSize.getHeight() - 40
  doc.text(clean(`Opgemaakt op ${formatDateTime(new Date().toISOString())}`), 40, footY - 14)
  doc.text('Scouts Kriko-M vzw | Industriepark-Noord 33, 9100 Sint-Niklaas | KBO BE0409.040.288', 40, footY)

  return Buffer.from(doc.output('arraybuffer'))
}
