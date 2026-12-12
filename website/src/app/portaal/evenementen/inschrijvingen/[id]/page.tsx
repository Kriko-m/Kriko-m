import { notFound } from 'next/navigation'
import { createAdminClient } from '@/lib/supabase'
import { requirePortalPage } from '@/lib/auth'
import { fetchEventForm, fetchRegistrations, fetchSheetToken } from '@/lib/evenementen-db'
import type { CalendarEvent } from '@/lib/types'
import InschrijvingenClient from './InschrijvingenClient'

export const metadata = { title: 'Inschrijvingen' }

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://www.kriko-m.be'

export default async function InschrijvingenPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePortalPage('evenementen')
  const { id } = await params
  const form = await fetchEventForm(id).catch(() => null)
  if (!form) notFound()

  const [{ data: event }, registrations, sheetToken] = await Promise.all([
    createAdminClient().from('calendar').select('*').eq('id', form.calendar_id).maybeSingle(),
    fetchRegistrations(id),
    fetchSheetToken(id),
  ])

  return (
    <InschrijvingenClient
      form={form}
      event={(event as CalendarEvent) ?? null}
      initialRegistrations={registrations}
      initialSheetToken={sheetToken}
      siteUrl={SITE_URL}
    />
  )
}
