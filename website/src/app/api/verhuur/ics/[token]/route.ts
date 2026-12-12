import { NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase'
import { getVerhuurIcsToken } from '@/lib/verhuur-db'
import { RENTAL_PERIOD_COLUMNS, PERIOD_STATUS_LABEL, addDays, toRentalPeriod } from '@/lib/verhuur'
import { escapeIcsText, foldIcsLine, icsHeader, toUtcIcsString } from '@/lib/ics'

// Private verhuur-feed voor de verhuurverantwoordelijke: alle periodes die niet
// in concept staan, als hele dagen van aankomst t/m vertrekdag. Beveiligd met
// een geheim token in de URL (rental_settings.ics_token).
export async function GET(request: NextRequest, props: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await props.params
    const download = new URL(request.url).searchParams.get('download') === '1'

    const validToken = await getVerhuurIcsToken()
    if (!validToken || token !== validToken) {
      return new Response('Geen toegang', { status: 403 })
    }

    const { data, error } = await createAdminClient()
      .from('rental_periods')
      .select(RENTAL_PERIOD_COLUMNS)
      .neq('status', 'concept')
      .order('arrival', { ascending: true })
    if (error) throw error

    const lines = icsHeader('Verhuur lokaal Kriko-M', 'Verhuurperiodes van het lokaal van Scouts Kriko-M', '#650B19')
    const nowStr = toUtcIcsString(new Date())

    for (const row of data ?? []) {
      const p = toRentalPeriod(row as Record<string, unknown>)
      const label = PERIOD_STATUS_LABEL[p.status]
      const summary = p.group_name ? `Verhuur: ${p.group_name} (${label.toLowerCase()})` : `Verhuur: ${label.toLowerCase()}`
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
