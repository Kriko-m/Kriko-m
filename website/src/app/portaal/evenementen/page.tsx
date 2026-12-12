import { createAdminClient } from '@/lib/supabase'
import { requirePortalPage } from '@/lib/auth'
import { fetchAllEventForms, fetchRegistrationCounts } from '@/lib/evenementen-db'
import type { CalendarEvent } from '@/lib/types'
import type { EventForm } from '@/lib/evenementen'
import EvenementenClient from './EvenementenClient'

export const metadata = { title: 'Evenementen' }

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://www.kriko-m.be'

export default async function EvenementenPage() {
  await requirePortalPage('evenementen')
  const admin = createAdminClient()

  let forms: EventForm[] = []
  let counts: Record<string, number> = {}
  let setupError = ''
  try {
    ;[forms, counts] = await Promise.all([fetchAllEventForms(), fetchRegistrationCounts()])
  } catch (err) {
    console.error('Evenementen laden mislukt:', err)
    setupError = 'De tabellen voor inschrijvingen bestaan nog niet. Draai eerst de migratie supabase/migrations/20261212_evenementen.sql in Supabase.'
  }

  // Evenementen = publieke, belangrijke kalenderitems + alles waar al een formulier aan hangt.
  const formEventIds = [...new Set(forms.map(f => f.calendar_id))]
  const [evRes, linkedRes] = await Promise.all([
    admin.from('calendar').select('*').eq('is_evenement', true).contains('audience', ['groep']).order('date', { ascending: true }),
    formEventIds.length
      ? admin.from('calendar').select('*').in('id', formEventIds)
      : Promise.resolve({ data: [] as CalendarEvent[] }),
  ])
  const byId = new Map<string, CalendarEvent>()
  for (const e of [...(evRes.data ?? []), ...(linkedRes.data ?? [])] as CalendarEvent[]) byId.set(e.id, e)
  const events = [...byId.values()].sort((a, b) => a.date.localeCompare(b.date))

  return (
    <EvenementenClient
      initialEvents={events}
      forms={forms}
      counts={counts}
      siteUrl={SITE_URL}
      setupError={setupError}
    />
  )
}
