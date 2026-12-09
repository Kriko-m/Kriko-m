import { createAdminClient } from '@/lib/supabase'
import { requirePortalPage } from '@/lib/auth'
import LeidingCalendar from '../../_components/LeidingCalendar'
import { CalendarEvent } from '@/lib/types'

export const metadata = { title: 'Kalender & activiteiten' }

export default async function FullAgendaPage() {
  // Rol komt uit de geverifieerde gebruiker (getUser), niet uit de cookie-sessie.
  const { isGroepsleiding } = await requirePortalPage('leiding')

  const admin = createAdminClient()
  const [calendarRes, settingsRes] = await Promise.all([
    admin.from('calendar').select('*').order('date', { ascending: true }),
    // Enkel de tokens die bij de rol horen (groepsleiding valt terug op het leiding-token).
    admin
      .from('settings')
      .select(isGroepsleiding ? 'leiding_ics_token, groepsleiding_ics_token' : 'leiding_ics_token')
      .eq('id', 1)
      .single(),
  ])

  let calendarEvents = (calendarRes.data ?? []) as CalendarEvent[]
  // Gewone leiding mag géén GRL-activiteiten zien
  if (!isGroepsleiding) {
    calendarEvents = calendarEvents.filter(e => !(e.audience ?? []).includes('grl'))
  }

  const tokenRow = (settingsRes.data ?? {}) as { leiding_ics_token?: string; groepsleiding_ics_token?: string }
  const icsToken = (isGroepsleiding
    ? (tokenRow.groepsleiding_ics_token || tokenRow.leiding_ics_token)
    : tokenRow.leiding_ics_token) || ''

  return (
    <div className="portaal-page-container portaal-agenda-page-container">
      <LeidingCalendar
        initialCalendar={calendarEvents}
        canPublish={isGroepsleiding}
        isGroepsleiding={isGroepsleiding}
        icsToken={icsToken}
        twoColumn={true}
      />
    </div>
  )
}
