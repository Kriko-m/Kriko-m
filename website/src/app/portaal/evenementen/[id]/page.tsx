import { notFound } from 'next/navigation'
import { createAdminClient } from '@/lib/supabase'
import { requirePortalPage } from '@/lib/auth'
import { fetchAllEventForms, fetchRegistrationCounts, fetchRegistrations, fetchSheetToken } from '@/lib/evenementen-db'
import type { CalendarEvent } from '@/lib/types'
import type { EventForm, EventRegistration } from '@/lib/evenementen'
import EvenementClient, { type EvenementTab } from './EvenementClient'

export const metadata = { title: 'Evenement' }

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://www.kriko-m.be'
const TABS: EvenementTab[] = ['agenda', 'formulier', 'inschrijvingen']

type Props = {
  params: Promise<{ id: string }>
  searchParams: Promise<{ tab?: string; formulier?: string }>
}

export default async function EvenementPage({ params, searchParams }: Props) {
  await requirePortalPage('evenementen')
  const [{ id }, sp] = await Promise.all([params, searchParams])

  const { data: event } = await createAdminClient().from('calendar').select('*').eq('id', id).maybeSingle()
  if (!event) notFound()

  let allForms: EventForm[] = []
  let counts: Record<string, number> = {}
  let setupError = ''
  try {
    ;[allForms, counts] = await Promise.all([fetchAllEventForms(), fetchRegistrationCounts()])
  } catch (err) {
    console.error('Evenement laden mislukt:', err)
    setupError = 'De tabellen voor inschrijvingen bestaan nog niet. Draai eerst de migratie supabase/migrations/20261212_evenementen.sql in Supabase.'
  }

  const forms = allForms.filter(f => f.calendar_id === id).sort((a, b) => (a.created_at ?? '').localeCompare(b.created_at ?? ''))
  // Enkel publieke evenementen, of items waar al een formulier aan hangt (zelfde regel als het overzicht).
  const ev = event as CalendarEvent
  const isPublicEvenement = ev.is_evenement && (ev.audience ?? []).includes('groep')
  if (!isPublicEvenement && forms.length === 0) notFound()

  const selected = forms.find(f => f.id === sp.formulier) ?? forms[0] ?? null
  let registrations: EventRegistration[] = []
  let sheetToken = ''
  ;[registrations, sheetToken] = await Promise.all([
    selected ? fetchRegistrations(selected.id) : Promise.resolve([] as EventRegistration[]),
    selected ? fetchSheetToken(selected.id) : Promise.resolve(''),
  ])

  // Standaard (en voor oude links zoals ?tab=info of ?tab=overzicht): Agenda-item.
  const tab = TABS.includes(sp.tab as EvenementTab) ? (sp.tab as EvenementTab) : 'agenda'

  return (
    <EvenementClient
      event={ev}
      forms={forms}
      copySources={allForms.map(f => ({ id: f.id, title: f.title }))}
      counts={counts}
      selectedFormId={selected?.id ?? null}
      registrations={registrations}
      sheetToken={sheetToken}
      initialTab={tab}
      siteUrl={SITE_URL}
      setupError={setupError}
    />
  )
}
