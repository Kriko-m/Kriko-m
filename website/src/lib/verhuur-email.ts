import { Resend } from 'resend'
import {
  computeSettlement,
  formatEuro,
  formatPeriod,
  nightsLabel,
  REQUEST_STATUS_LABEL,
  stayTimesLabel,
  type RentalRequest,
} from './verhuur'

// ALLEEN server-side. Mails van de verhuur (fase 2).
//
// Proefmodus: op localhost (NODE_ENV development) wordt er niets verstuurd; de
// mail komt enkel in de serverlog. Forceer met VERHUUR_MAIL_DRYRUN=1 (nooit
// versturen) of VERHUUR_MAIL_DRYRUN=0 (wel versturen, ook lokaal).

const FROM = process.env.RESEND_FROM_VERHUUR || 'Scouts Kriko-M Verhuur <verhuur@kriko-m.be>'
const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://www.kriko-m.be'

export function isVerhuurMailDryRun(): boolean {
  const flag = (process.env.VERHUUR_MAIL_DRYRUN ?? '').trim().toLowerCase()
  if (flag === '1' || flag === 'true') return true
  if (flag === '0' || flag === 'false') return false
  return process.env.NODE_ENV !== 'production'
}

interface Mail {
  to: string
  subject: string
  html: string
  text: string
  replyTo?: string
  attachments?: { filename: string; content: Buffer }[]
}

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

/** Verstuurt één of meer mails. true = verstuurd (of in proefmodus "verstuurd"). */
async function send(mails: Mail[], what: string): Promise<boolean> {
  if (mails.length === 0) return true
  if (isVerhuurMailDryRun()) {
    for (const m of mails) console.info(`[verhuur-mail proefmodus] ${what} → ${m.to}: ${m.subject}`)
    return true
  }
  const key = process.env.RESEND_API_KEY
  if (!key) {
    console.warn(`RESEND_API_KEY ontbreekt; verhuurmail (${what}) niet verstuurd.`)
    return false
  }
  const resend = new Resend(key)
  try {
    const payload = mails.map(m => ({ from: FROM, to: m.to, subject: m.subject, html: m.html, text: m.text, replyTo: m.replyTo }))
    // Bijlagen kunnen niet in een batch: mails met een bijlage gaan altijd één voor één.
    const res = mails.length === 1
      ? await resend.emails.send({ ...payload[0], ...(mails[0].attachments ? { attachments: mails[0].attachments } : {}) })
      : await resend.batch.send(payload)
    if (res.error) {
      console.error(`Resend fout bij verhuurmail (${what}):`, res.error)
      return false
    }
    return true
  } catch (err) {
    console.error(`Verhuurmail (${what}) mislukt:`, err)
    return false
  }
}

/** Kader in de huisstijl van de publieke site. */
function layout(title: string, subtitle: string, body: string): string {
  return `<!doctype html><html><body style="margin:0;background:#F0ECE4;font-family:Arial,Helvetica,sans-serif;color:#2b2b2b;">
    <div style="max-width:580px;margin:0 auto;padding:24px;">
      <div style="background:#650B19;color:#fff;padding:20px 24px;border-radius:12px 12px 0 0;">
        <h1 style="margin:0;font-size:20px;">${esc(title)}</h1>
        ${subtitle ? `<p style="margin:6px 0 0;opacity:.9;font-size:14px;">${esc(subtitle)}</p>` : ''}
      </div>
      <div style="background:#fff;padding:24px;border-radius:0 0 12px 12px;box-shadow:0 2px 8px rgba(0,0,0,0.05);font-size:14px;line-height:1.55;">
        ${body}
        <div style="margin:22px 0 0;padding-top:16px;border-top:1px solid #eee;font-size:13px;color:#888;line-height:1.4;">
          <strong>Scouts Kriko-M vzw</strong> &middot; verhuur lokaal<br/>
          Industriepark-Noord 33, 9100 Sint-Niklaas
        </div>
      </div>
    </div>
  </body></html>`
}

const btn = (href: string, label: string) =>
  `<p style="margin:20px 0 0;"><a href="${esc(href)}" style="display:inline-block;background:#650B19;color:#fff;text-decoration:none;font-weight:bold;padding:11px 20px;border-radius:8px;">${esc(label)}</a></p>`

function rows(items: [string, string][]): string {
  return `<table style="width:100%;border-collapse:collapse;font-size:14px;margin:6px 0 0;">${items
    .map(([k, v]) => `<tr><td style="padding:6px 12px 6px 0;color:#666;vertical-align:top;width:150px;">${esc(k)}</td><td style="padding:6px 0;font-weight:600;white-space:pre-wrap;">${esc(v)}</td></tr>`)
    .join('')}</table>`
}

function requestFacts(r: RentalRequest): [string, string][] {
  const persons = r.members + r.leaders
  const facts: [string, string][] = [
    ['Periode', `${formatPeriod(r.arrival, r.departure)} (${nightsLabel(r.price.nights || 0)})`],
  ]
  const times = stayTimesLabel(r)
  if (times) facts.push(['Uren', times])
  facts.push(
    ['Groep', [r.group_name, r.group_city].filter(Boolean).join(', ')],
    ['Aantal', `${persons} personen (${r.members} leden, ${r.leaders} leiding)`],
  )
  if (r.price.total > 0) facts.push(['Geschatte prijs', formatEuro(r.price.total)])
  if (r.price.deposit > 0) facts.push(['Waarborg', formatEuro(r.price.deposit)])
  if (r.campfire) facts.push(['Kampvuur', 'aangevraagd'])
  return facts
}

export function statusPageUrl(token: string): string {
  return `${SITE_URL}/verhuur/aanvraag/${token}`
}

/** Bevestiging aan de groep: aanvraag ontvangen, met de link naar de statuspagina. */
export async function sendRequestReceived(r: RentalRequest, token: string, replyTo: string): Promise<boolean> {
  const url = statusPageUrl(token)
  const html = layout(
    `Aanvraag ${r.reference} ontvangen`,
    formatPeriod(r.arrival, r.departure),
    `<p style="margin:0 0 14px;">Dag ${esc(r.contact_first)},</p>
     <p style="margin:0 0 14px;">Bedankt voor je aanvraag om ons lokaal te huren. De periode staat nu <strong>in optie</strong> voor ${esc(r.group_name)}.</p>
     ${rows(requestFacts(r))}
     <h3 style="margin:20px 0 6px;font-size:15px;color:#650B19;">Hoe gaat het verder?</h3>
     <ol style="margin:0;padding-left:20px;">
       <li>Onze verhuurverantwoordelijke bekijkt je aanvraag.</li>
       <li>Bij goedkeuring krijg je het huurcontract per mail.</li>
       <li>Pas als het getekende contract terug is, is de periode definitief voor jullie.</li>
     </ol>
     <p style="margin:14px 0 0;">Op je statuspagina zie je altijd hoe ver je aanvraag staat. Daar kan je ze ook intrekken als jullie plannen veranderen.</p>
     ${btn(url, 'Bekijk je aanvraag')}
     <p style="margin:16px 0 0;font-size:13px;color:#666;">Vragen? Antwoord gewoon op deze mail.</p>`,
  )
  const text = [
    `Dag ${r.contact_first},`,
    '',
    `Bedankt voor je aanvraag ${r.reference}. De periode staat nu in optie voor ${r.group_name}.`,
    '',
    ...requestFacts(r).map(([k, v]) => `${k}: ${v}`),
    '',
    'Hoe gaat het verder?',
    '1. Onze verhuurverantwoordelijke bekijkt je aanvraag.',
    '2. Bij goedkeuring krijg je het huurcontract per mail.',
    '3. Pas als het getekende contract terug is, is de periode definitief voor jullie.',
    '',
    `Je aanvraag bekijken of intrekken: ${url}`,
    '',
    'Vragen? Antwoord gewoon op deze mail.',
    'Scouts Kriko-M vzw',
  ].join('\n')
  return send([{ to: r.contact_email, subject: `Aanvraag ${r.reference} ontvangen: lokaal Kriko-M`, html, text, replyTo }], 'aanvraag ontvangen')
}

/** Melding aan de verhuurverantwoordelijke. */
export async function sendRequestNotification(r: RentalRequest, to: string, kind: 'nieuw' | 'ingetrokken'): Promise<boolean> {
  if (!to) return false
  const url = `${SITE_URL}/portaal/verhuur?tab=aanvragen`
  const isNew = kind === 'nieuw'
  const facts: [string, string][] = [
    ...requestFacts(r),
    ['Soort', r.group_type],
    ['Contact', `${r.contact_first} ${r.contact_last}`],
    ['E-mail', r.contact_email],
    ['Gsm', r.contact_phone],
  ]
  if (r.remarks) facts.push(['Opmerkingen', r.remarks])
  const title = isNew ? `Nieuwe aanvraag ${r.reference}` : `Aanvraag ${r.reference} ingetrokken`
  const intro = isNew
    ? 'Er is een nieuwe aanvraag voor het lokaal. De periode staat automatisch in optie.'
    : 'De groep heeft de aanvraag zelf ingetrokken via de statuspagina. De periode staat terug vrij op de site.'
  const html = layout(title, `${r.group_name} · ${formatPeriod(r.arrival, r.departure)}`,
    `<p style="margin:0 0 14px;">${esc(intro)}</p>${rows(facts)}${btn(url, 'Open in het portaal')}`)
  const text = [intro, '', ...facts.map(([k, v]) => `${k}: ${v}`), '', url].join('\n')
  return send([{ to, subject: `${title}: ${r.group_name}`, html, text, replyTo: r.contact_email }], `melding ${kind}`)
}

/** Weigeren of intrekken door de verhuurverantwoordelijke: de tekst komt uit het portaal. */
export async function sendRequestClosed(r: RentalRequest, message: string, replyTo: string): Promise<boolean> {
  const label = REQUEST_STATUS_LABEL[r.status].toLowerCase()
  const html = layout(`Aanvraag ${r.reference}`, formatPeriod(r.arrival, r.departure),
    `<div style="white-space:pre-wrap;">${esc(message)}</div>`)
  return send(
    [{ to: r.contact_email, subject: `Aanvraag ${r.reference} ${label}: lokaal Kriko-M`, html, text: message, replyTo }],
    `aanvraag ${label}`,
  )
}

/** "Mail me als het vrijkomt": iedereen op de lijst tegelijk, elk een eigen mail. */
export async function sendPeriodFreed(emails: string[], arrival: string, departure: string, replyTo: string): Promise<boolean> {
  const url = `${SITE_URL}/verhuur#beschikbaarheid`
  const period = formatPeriod(arrival, departure)
  const html = layout('Er is een periode vrijgekomen', period,
    `<p style="margin:0 0 14px;">Je vroeg ons om je te verwittigen: de periode <strong>${esc(period)}</strong> is weer vrij om te huren.</p>
     <p style="margin:0;">We sturen dit bericht naar iedereen die op de lijst stond, op hetzelfde moment. Wie eerst aanvraagt, krijgt de periode.</p>
     ${btn(url, 'Bekijk de beschikbaarheid')}
     <p style="margin:16px 0 0;font-size:13px;color:#666;">Je mailadres is nu van de lijst gewist. Je krijgt hierover geen mails meer.</p>`)
  const text = [
    `De periode ${period} is weer vrij om te huren.`,
    'We sturen dit bericht naar iedereen die op de lijst stond, op hetzelfde moment. Wie eerst aanvraagt, krijgt de periode.',
    '',
    url,
    '',
    'Je mailadres is nu van de lijst gewist.',
    'Scouts Kriko-M vzw',
  ].join('\n')
  const mails = emails.map(to => ({ to, subject: `Lokaal Kriko-M: ${period} is weer vrij`, html, text, replyTo }))
  // Resend: hoogstens 100 mails per batch.
  let ok = true
  for (let i = 0; i < mails.length; i += 100) ok = (await send(mails.slice(i, i + 100), 'periode vrijgekomen')) && ok
  return ok
}

/** Afrekening van de waarborg naar de groep, met de PDF als bijlage. */
export async function sendSettlement(r: RentalRequest, pdf: Buffer, bankIban: string, replyTo: string): Promise<boolean> {
  const st = computeSettlement(r)
  const result = st.balance >= 0
    ? `We storten <strong>${esc(formatEuro(st.balance))}</strong> terug op het rekeningnummer waarvan jullie de waarborg betaalden.`
    : `Het verbruik en de kosten zijn hoger dan de waarborg. Gelieve nog <strong>${esc(formatEuro(-st.balance))}</strong> over te schrijven naar <strong>${esc(bankIban)}</strong> met mededeling <strong>${esc(r.reference)}</strong>.`
  const facts: [string, string][] = [
    ['Waarborg', formatEuro(st.deposit)],
    ['Verbruik (EGW)', `- ${formatEuro(st.egw)}`],
  ]
  if (st.costs.length) facts.push(['Schade en kosten', `- ${formatEuro(st.extra)}`])
  facts.push([st.balance >= 0 ? 'Terug te storten' : 'Nog te betalen', formatEuro(Math.abs(st.balance))])
  const html = layout(`Afrekening ${r.reference}`, `${r.group_name} · ${formatPeriod(r.arrival, r.departure)}`,
    `<p style="margin:0 0 14px;">Dag ${esc(r.contact_first)},</p>
     <p style="margin:0 0 14px;">Bedankt om bij ons te verblijven! Hieronder en in de bijlage vind je de afrekening van de waarborg, met de meterstanden en het verbruik.</p>
     ${rows(facts)}
     <p style="margin:16px 0 0;">${result}</p>
     <p style="margin:16px 0 0;font-size:13px;color:#666;">Vragen over de afrekening? Antwoord gewoon op deze mail.</p>`)
  const text = [
    `Dag ${r.contact_first},`,
    '',
    'Bedankt om bij ons te verblijven! In de bijlage vind je de afrekening van de waarborg, met de meterstanden en het verbruik.',
    '',
    ...facts.map(([k, v]) => `${k}: ${v}`),
    '',
    st.balance >= 0
      ? `We storten ${formatEuro(st.balance)} terug op het rekeningnummer waarvan jullie de waarborg betaalden.`
      : `Gelieve nog ${formatEuro(-st.balance)} over te schrijven naar ${bankIban} met mededeling ${r.reference}.`,
    '',
    'Vragen over de afrekening? Antwoord gewoon op deze mail.',
    'Scouts Kriko-M vzw',
  ].join('\n')
  return send([{
    to: r.contact_email,
    subject: `Afrekening waarborg ${r.reference}: lokaal Kriko-M`,
    html,
    text,
    replyTo,
    attachments: [{ filename: `Afrekening_${r.reference}.pdf`, content: pdf }],
  }], 'afrekening')
}
