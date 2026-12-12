import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase'
import { fetchRegistrations, toEventForm } from '@/lib/evenementen-db'
import { EVENT_FORM_PUBLIC_COLUMNS } from '@/lib/evenementen'
import { byName, registrationSheet, type Cell } from '@/lib/evenementen-table'

// Live CSV van de inschrijvingen voor Google Sheets:
//   =IMPORTDATA("https://www.kriko-m.be/api/evenementen/sheet/<token>"; ","; "en_US")
// Het token is geheim (staat enkel in het portaal) en kan daar vernieuwd worden.
// Alleen-lezen: wat in de sheet verandert, komt niet terug op de site.

const NO_STORE = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' }

function csvCell(v: Cell): string {
  if (typeof v === 'number') return String(v)
  let s = v ?? ''
  // Geen formules laten uitvoeren als iemand de CSV in Excel opent.
  if (/^[=+\-@]/.test(s)) s = `'${s}`
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  if (!/^[a-f0-9]{32}$/.test(token)) {
    return new NextResponse('Niet gevonden', { status: 404, headers: NO_STORE })
  }

  const { data, error } = await createAdminClient()
    .from('event_forms')
    .select(EVENT_FORM_PUBLIC_COLUMNS)
    .eq('sheet_token', token)
    .maybeSingle()
  if (error || !data) return new NextResponse('Niet gevonden', { status: 404, headers: NO_STORE })

  const form = toEventForm(data)
  const regs = (await fetchRegistrations(form.id)).sort(byName)
  const { headers, rows } = registrationSheet(form, regs)
  const csv = [headers, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n')

  return new NextResponse(csv, {
    headers: {
      ...NO_STORE,
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `inline; filename="${form.slug}.csv"`,
    },
  })
}
