import { notFound } from 'next/navigation'
import { createAdminClient } from '@/lib/supabase'
import { requirePortalPage } from '@/lib/auth'
import { fetchEventForm } from '@/lib/evenementen-db'
import type { CalendarEvent } from '@/lib/types'
import FormulierClient from './FormulierClient'

export const metadata = { title: 'Inschrijfformulier' }

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://www.kriko-m.be'

export default async function FormulierPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePortalPage('evenementen')
  const { id } = await params
  const form = await fetchEventForm(id).catch(() => null)
  if (!form) notFound()

  const admin = createAdminClient()
  const [{ data: event }, { count }] = await Promise.all([
    admin.from('calendar').select('*').eq('id', form.calendar_id).maybeSingle(),
    admin.from('event_registrations').select('id', { count: 'exact', head: true }).eq('form_id', id),
  ])

  return (
    <FormulierClient
      initialForm={form}
      event={(event as CalendarEvent) ?? null}
      registrationCount={count ?? 0}
      siteUrl={SITE_URL}
    />
  )
}
