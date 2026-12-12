import { NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase'
import { getVerhuurIcsToken } from '@/lib/verhuur-db'
import { ACTIVE_REQUEST_STATUSES, REQUEST_STATUS_LABEL, addDays } from '@/lib/verhuur'
import { escapeIcsText, foldIcsLine, icsHeader, toUtcIcsString } from '@/lib/ics'

// Private verhuur-feed voor de verhuurverantwoordelijke: alle lopende aanvragen en
// boekingen (met groepsnaam en status), als hele dagen van aankomst t/m vertrekdag.
// Beveiligd met een geheim token in de URL (rental_settings.ics_token).
export async function GET(request: NextRequest, props: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await props.params
    const download = new URL(request.url).searchParams.get('download') === '1'

    const validToken = await getVerhuurIcsToken()
    if (!validToken || token !== validToken) {
      return new Response('Geen toegang', { status: 403 })
    }

    const { data, error } = await createAdminClient()
      .from('rental_requests')
      .select('id, reference, arrival, departure, status, group_name, manual, note')
      .in('status', ACTIVE_REQUEST_STATUSES)
      .order('arrival', { ascending: true })
    if (error) throw error

    const lines = icsHeader('Verhuur lokaal Kriko-M', 'Verhuringen van het lokaal van Scouts Kriko-M', '#650B19')
    const nowStr = toUtcIcsString(new Date())

    for (const row of data ?? []) {
      const p = {
        id: String(row.id),
        arrival: String(row.arrival).slice(0, 10),
        departure: String(row.departure).slice(0, 10),
        note: typeof row.note === 'string' ? row.note : '',
      }
      const label = REQUEST_STATUS_LABEL[row.status as keyof typeof REQUEST_STATUS_LABEL] ?? String(row.status)
      const summary = `Verhuur: ${row.group_name || row.reference} (${label.toLowerCase()})`
      lines.push(
        'BEGIN:VEVENT',
        `UID:${escapeIcsText(`${p.id}@kriko-m.be`)}`,
        `DTSTAMP:${nowStr}`,
        `DTSTART;VALUE=DATE:${p.arrival.replace(/-/g, '')}`,
        // DTEND is exclusief: de vertrekdag zelf hoort er nog bij.
        `DTEND;VALUE=DATE:${addDays(p.departure, 1).replace(/-/g, '')}`,
        `SUMMARY:${escapeIcsText(summary)}`,
        ...(p.note ? [`DESCRIPTION:${escapeIcsText(p.note)}`] : []),
        'TRANSP:TRANSPARENT',
        'END:VEVENT',
      )
    }
    lines.push('END:VCALENDAR')

    const headers: Record<string, string> = {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Cache-Control': 'private, no-cache, no-store, must-revalidate',
      'Content-Disposition': download ? 'attachment; filename="kriko-m-verhuur.ics"' : 'inline',
    }
    return new Response(lines.map(foldIcsLine).join('\r\n') + '\r\n', { headers })
  } catch (error) {
    console.error('Verhuur ICS export error:', error)
    return new Response('Server Error', { status: 500 })
  }
}
