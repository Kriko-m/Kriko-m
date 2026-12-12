import Link from 'next/link'
import { createAdminClient } from '@/lib/supabase'
import { requirePortalPage } from '@/lib/auth'
import { getSettingsFields } from '@/lib/portal-settings'
import type { CalendarEvent } from '@/lib/types'

export const metadata = { title: 'Overzicht' }

const DEFAULT_FOTO = '/images/leiding_25-26.jpg'

/** Vandaag als 'YYYY-MM-DD' in Belgische tijd (de server draait in UTC). */
function todayBrussels(): string {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Brussels' })
}

/** 'za 12 december' voor een lokale kalenderdag. */
function formatDay(dateStr: string, today: string): string {
  if (dateStr <= today) return 'vandaag'
  const [y, m, d] = dateStr.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  return date.toLocaleDateString('nl-BE', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
}

/**
 * Landingspagina van het portaal: een foto met de begroeting en de eerstvolgende activiteit.
 * Alle andere onderdelen staan al in de sidebar.
 */
export default async function OverzichtPage() {
  const { isGroepsleiding } = await requirePortalPage('leiding')
  const admin = createAdminClient()
  const today = todayBrussels()

  const [settings, calRes] = await Promise.all([
    getSettingsFields([
      'home_title_leiding',
      'home_subtitle_leiding',
      'home_title_groepsleiding',
      'home_subtitle_groepsleiding',
      'home_leiding_foto',
    ]),
    admin
      .from('calendar')
      .select('id, title, date, datum_tot, time, location, audience')
      .or(`date.gte.${today},datum_tot.gte.${today}`)
      .order('date', { ascending: true })
      .limit(10),
  ])

  const next = ((calRes.data ?? []) as CalendarEvent[])
    .find(e => isGroepsleiding || !(e.audience ?? []).includes('grl'))

  const title = isGroepsleiding
    ? (settings?.home_title_groepsleiding || 'Groepsleiding')
    : (settings?.home_title_leiding || 'Leiding')
  const subtitle = isGroepsleiding ? settings?.home_subtitle_groepsleiding : settings?.home_subtitle_leiding
  const foto = settings?.home_leiding_foto || DEFAULT_FOTO

  return (
    <div className="p-page p-home">
      <section className="p-home-hero">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={foto} alt="" aria-hidden="true" />
        <div className="p-home-hero-text">
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
          {next && (
            <Link href="/portaal/leiding/agenda" className="p-home-next">
              <span>Volgende activiteit</span>
              <strong>
                {next.title}
                <span className="p-home-next-meta">
                  {' · '}{formatDay(next.date, today)}{next.time ? ` · ${next.time}` : ''}
                </span>
              </strong>
              <i className="fa-solid fa-arrow-right" aria-hidden="true" />
            </Link>
          )}
        </div>
      </section>
    </div>
  )
}
