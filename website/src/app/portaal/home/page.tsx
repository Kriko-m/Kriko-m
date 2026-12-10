import Link from 'next/link'
import { createAdminClient } from '@/lib/supabase'
import { requirePortalPage } from '@/lib/auth'
import { getSettingsFields } from '@/lib/portal-settings'
import { TAKKEN, TAK_NAMEN, MAANDEN, PORTAAL_AUDIENCE_KLEUREN, AUDIENCE_NAMEN } from '@/lib/constants'
import type { CalendarEvent, Echo } from '@/lib/types'

export const metadata = { title: 'Overzicht' }

const DEFAULT_FOTO = '/images/leiding_25-26.jpg'

/** Vandaag als 'YYYY-MM-DD' in Belgische tijd (de server draait in UTC). */
function todayBrussels(): string {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Brussels' })
}

function formatDay(dateStr: string) {
  const [y, m, d] = dateStr.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  return {
    day: d,
    month: date.toLocaleDateString('nl-BE', { month: 'short', timeZone: 'UTC' }).replace('.', ''),
    weekday: date.toLocaleDateString('nl-BE', { weekday: 'short', timeZone: 'UTC' }).replace('.', ''),
  }
}

export default async function OverzichtPage() {
  const { isGroepsleiding } = await requirePortalPage('leiding')
  const admin = createAdminClient()
  const today = todayBrussels()
  const [year, month] = today.split('-').map(Number)

  const [settings, calRes, echoRes, ordersRes] = await Promise.all([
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
      .limit(20),
    admin.from('echos').select('id, tak, approved, month, year').eq('year', year).eq('month', month),
    isGroepsleiding
      ? admin.from('orders').select('status').in('status', ['niet_betaald', 'betaald', 'pending', 'waiting_approval', 'paid'])
      : Promise.resolve({ data: [] as { status: string }[] }),
  ])

  const events = ((calRes.data ?? []) as CalendarEvent[])
    .filter(e => isGroepsleiding || !(e.audience ?? []).includes('grl'))
    .slice(0, 5)
  const echos = (echoRes.data ?? []) as Pick<Echo, 'id' | 'tak' | 'approved'>[]
  const orders = (ordersRes.data ?? []) as { status: string }[]
  const nietBetaald = orders.filter(o => o.status === 'niet_betaald' || o.status === 'pending' || o.status === 'waiting_approval').length
  const klaar = orders.filter(o => o.status === 'betaald' || o.status === 'paid').length

  const title = isGroepsleiding
    ? (settings?.home_title_groepsleiding || 'Groepsleiding')
    : (settings?.home_title_leiding || 'Leiding')
  const subtitle = isGroepsleiding ? settings?.home_subtitle_groepsleiding : settings?.home_subtitle_leiding
  const foto = settings?.home_leiding_foto || DEFAULT_FOTO
  const maandNaam = MAANDEN[month]
  const echosTeKeuren = echos.filter(e => !e.approved).length

  return (
    <div className="p-page">
      {/* Fotoband met welkomsttekst */}
      <section className="p-home-banner">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={foto} alt="" aria-hidden="true" />
        <div className="p-home-banner-text">
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
      </section>

      <div className="p-grid">
        {/* Komende activiteiten */}
        <section className="p-card p-section">
          <div className="p-section-head">
            <h3 className="p-section-title"><i className="fa-solid fa-calendar-days" aria-hidden="true" /> Komende activiteiten</h3>
            <Link href="/portaal/leiding/agenda" className="p-btn p-btn--ghost p-btn--sm">Agenda <i className="fa-solid fa-arrow-right" /></Link>
          </div>
          {events.length === 0 ? (
            <p className="p-section-sub">Er staan geen activiteiten meer gepland.</p>
          ) : (
            <ul className="p-home-events">
              {events.map(ev => {
                const d = formatDay(ev.date)
                return (
                  <li key={ev.id}>
                    <span className="p-home-date">
                      <small>{d.weekday}</small>
                      <strong>{d.day}</strong>
                      <small>{d.month}</small>
                    </span>
                    <span className="p-home-event-body">
                      <strong className="p-truncate">{ev.title}</strong>
                      <span className="p-home-event-meta">
                        {(ev.audience ?? []).map(a => (
                          <span key={a} className="p-row" style={{ gap: 4 }}>
                            <span className="p-chip-dot" style={{ ['--chip-color' as string]: PORTAAL_AUDIENCE_KLEUREN[a] }} />
                            {AUDIENCE_NAMEN[a] ?? a}
                          </span>
                        ))}
                        {ev.time && <span><i className="fa-regular fa-clock" /> {ev.time}</span>}
                      </span>
                    </span>
                  </li>
                )
              })}
            </ul>
          )}
        </section>

        {/* Kriko Echo van deze maand */}
        <section className="p-card p-section">
          <div className="p-section-head">
            <h3 className="p-section-title"><i className="fa-solid fa-newspaper" aria-hidden="true" /> Kriko Echo {maandNaam}</h3>
            <Link href="/portaal/echos" className="p-btn p-btn--ghost p-btn--sm">Kriko Echo <i className="fa-solid fa-arrow-right" /></Link>
          </div>
          <ul className="p-home-echos">
            {TAKKEN.map(tak => {
              const echo = echos.find(e => e.tak === tak)
              return (
                <li key={tak}>
                  <span className="p-row">
                    <span className="p-chip-dot" style={{ ['--chip-color' as string]: `var(--color-${tak})` }} />
                    {TAK_NAMEN[tak]}
                  </span>
                  {!echo ? (
                    <span className="p-badge p-badge--warning"><i className="fa-solid fa-circle-exclamation" /> Ontbreekt</span>
                  ) : echo.approved ? (
                    <span className="p-badge p-badge--success"><i className="fa-solid fa-check" /> Staat online</span>
                  ) : (
                    <span className="p-badge"><i className="fa-regular fa-clock" /> Wacht op goedkeuring</span>
                  )}
                </li>
              )
            })}
          </ul>
          {isGroepsleiding && echosTeKeuren > 0 && (
            <Link href="/portaal/echos" className="p-btn p-btn--primary p-btn--sm" style={{ alignSelf: 'flex-start' }}>
              {echosTeKeuren} {echosTeKeuren === 1 ? 'editie' : 'edities'} goedkeuren
            </Link>
          )}
        </section>

        {/* Webshop (enkel groepsleiding; het webshopaccount landt meteen op Bestellingen) */}
        {isGroepsleiding && (
          <section className="p-card p-section">
            <div className="p-section-head">
              <h3 className="p-section-title"><i className="fa-solid fa-receipt" aria-hidden="true" /> Webshop</h3>
              <Link href="/portaal/webshop/bestellingen" className="p-btn p-btn--ghost p-btn--sm">Bestellingen <i className="fa-solid fa-arrow-right" /></Link>
            </div>
            <div className="p-home-stats">
              <Link href="/portaal/webshop/bestellingen?status=niet_betaald">
                <strong>{nietBetaald}</strong>
                <span>niet betaald</span>
              </Link>
              <Link href="/portaal/webshop/bestellingen?status=betaald">
                <strong>{klaar}</strong>
                <span>klaar om af te halen</span>
              </Link>
            </div>
          </section>
        )}

        {/* Snelkoppelingen */}
        <section className="p-card p-section">
          <h3 className="p-section-title"><i className="fa-solid fa-bolt" aria-hidden="true" /> Snel naar</h3>
          <div className="p-home-links">
            <Link href="/portaal/algemene-info"><i className="fa-solid fa-folder-open" /> Documenten en links</Link>
            <Link href="/portaal/leiding/agenda?nieuw=1"><i className="fa-solid fa-plus" /> Activiteit toevoegen</Link>
            <Link href="/portaal/echos"><i className="fa-solid fa-upload" /> Echo uploaden</Link>
            {isGroepsleiding && <Link href="/portaal/leidingbeheer"><i className="fa-solid fa-users" /> Leiding &amp; takken</Link>}
            {isGroepsleiding && <Link href="/?edit=true"><i className="fa-solid fa-pen-to-square" /> Website bewerken</Link>}
          </div>
        </section>
      </div>
    </div>
  )
}
