import { notFound, redirect } from 'next/navigation'
import { requirePortalPage } from '@/lib/auth'
import { fetchEventForm } from '@/lib/evenementen-db'

// Oude link (één pagina per formulier): door naar de tab op de pagina van het evenement.
export default async function OldInschrijvingenPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePortalPage('evenementen')
  const { id } = await params
  const form = await fetchEventForm(id).catch(() => null)
  if (!form) notFound()
  redirect(`/portaal/evenementen/${form.calendar_id}?tab=inschrijvingen&formulier=${form.id}`)
}
