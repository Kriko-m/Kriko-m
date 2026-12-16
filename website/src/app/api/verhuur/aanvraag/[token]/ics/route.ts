import { createAdminClient } from '@/lib/supabase'
import { getSettings } from '@/lib/db'
import { ACTIVE_REQUEST_STATUSES, RENTAL_REQUEST_COLUMNS, addDays, isTimeStr, toRentalRequest } from '@/lib/verhuur'
import { CAL_TZ, escapeIcsText, foldIcsLine, icsHeader, toUtcIcsString } from '@/lib/ics'

// Agenda-bestand (.ics) met het verblijf van één groep, vanaf de pagina van de huurder.
// De geheime code in de link is de enige toegang, net als voor de pagina zelf.
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  if (!/^[a-f0-9]{32}$/.test(token)) return new Response('Niet gevonden', { status: 404 })
  const [{ data }, settings] = await Promise.all([
    createAdminClient().from('rental_requests').select(RENTAL_REQUEST_COLUMNS).eq('status_token', token).maybeSingle(),
    getSettings(),
  ])
  if (!data) return new Response('Niet gevonden', { status: 404 })
  const r = toRentalRequest(data as unknown as Record<string, unknown>)
  if (!ACTIVE_REQUEST_STATUSES.includes(r.status)) return new Response('Niet gevonden', { status: 404 })

  const ymd = (d: string) => d.replace(/-/g, '')
  const hm = (t: string) => t.replace(':', '') + '00'
  // Met beide uren: van aankomst- tot vertrekuur. Anders hele dagen, de vertrekdag inbegrepen.
  const timed = isTimeStr(r.arrival_time) && isTimeStr(r.departure_time)
  const when = timed
    ? [`DTSTART;TZID=${CAL_TZ}:${ymd(r.arrival)}T${hm(r.arrival_time)}`, `DTEND;TZID=${CAL_TZ}:${ymd(r.departure)}T${hm(r.departure_time)}`]
    : [`DTSTART;VALUE=DATE:${ymd(r.arrival)}`, `DTEND;VALUE=DATE:${ymd(addDays(r.departure, 1))}`]
  const address = settings?.contact_address ?? ''

  const lines = [
    ...icsHeader('Verblijf Scouts Kriko-M', `Verblijf in het lokaal van Scouts Kriko-M (${r.reference})`),
    'BEGIN:VEVENT',
    `UID:${escapeIcsText(`verblijf-${r.id}@kriko-m.be`)}`,
    `DTSTAMP:${toUtcIcsString(new Date())}`,
    ...when,
    `SUMMARY:${escapeIcsText(`${r.group_name}: verblijf lokaal Scouts Kriko-M`)}`,
    ...(address ? [`LOCATION:${escapeIcsText(address)}`] : []),
    `DESCRIPTION:${escapeIcsText(`Aanvraag ${r.reference}. Vragen: ${settings?.verhuur_email || 'verhuur@kriko-m.be'}`)}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ]
  return new Response(lines.map(foldIcsLine).join('\r\n') + '\r\n', {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `attachment; filename="verblijf-${r.reference}.ics"`,
      'Cache-Control': 'private, no-store',
    },
  })
}
