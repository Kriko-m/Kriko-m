'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { CalendarEvent, AudienceTag } from '@/lib/types'
import { AUDIENCE_TAGS, AUDIENCE_NAMEN, PORTAAL_AUDIENCE_KLEUREN } from '@/lib/constants'
import { getEventIcon, getPrimaryAudienceTag } from '@/lib/calendar'
import { getEventDateDetails } from '@/components/EventDetailModal'
import SubscribeCalendarButton from '@/components/SubscribeCalendarButton'
import KalenderActiviteitModal from './KalenderActiviteitModal'
import PortaalToast, { ToastState } from './PortaalToast'
import { parseLocalDate, toLocalDateStr, eachDayBetween } from './calendarDates'
import { EmptyState, IconLabel, PortaalModal, Tabs, TopbarActions } from './ui'

const MAANDEN = ['Januari', 'Februari', 'Maart', 'April', 'Mei', 'Juni', 'Juli', 'Augustus', 'September', 'Oktober', 'November', 'December']
const MAANDEN_KORT = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec']
const WEEKDAGEN_KORT = ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za']
const DAG_LETTERS = ['Ma', 'Di', 'Wo', 'Do', 'Vr', 'Za', 'Zo']
const TAK_TAGS = ['kapoenen', 'welpen', 'jonggivers', 'givers'] as const

interface Props {
  initialCalendar: CalendarEvent[]
  canPublish: boolean
  isGroepsleiding?: boolean
  icsToken: string
}

type View = 'maand' | 'lijst'

function dayOfWeekMon(d: Date): number {
  return (d.getDay() + 6) % 7
}

function tagColor(tag: string): string {
  return PORTAAL_AUDIENCE_KLEUREN[tag] || '#243B6B'
}

/** Tekstkleur op een effen takkleur: donker op geel (kapoenen), anders wit. */
function tagInk(tag: string): string {
  return tag === 'kapoenen' ? '#3A2A00' : '#FFFFFF'
}

/** Doelgroepen als bolletjes met naam (in het detailvenster). */
function AudienceDots({ tags }: { tags: AudienceTag[] }) {
  return (
    <span className="p-cal-tags">
      {tags.map(t => (
        <span key={t} className="p-row" style={{ gap: 4 }}>
          <span className="p-chip-dot" style={{ ['--chip-color' as string]: tagColor(t) }} />
          {AUDIENCE_NAMEN[t] ?? t}
        </span>
      ))}
    </span>
  )
}

/** Effen gekleurd datumvakje (kleur van de belangrijkste doelgroep), zoals vroeger. */
function DateBlock({ ev }: { ev: CalendarEvent }) {
  const tag = getPrimaryAudienceTag(ev.audience)
  const start = parseLocalDate(ev.date)
  const multi = !!ev.datum_tot && ev.datum_tot !== ev.date
  const end = multi ? parseLocalDate(ev.datum_tot!) : null
  const sameMonth = !end || (end.getMonth() === start.getMonth() && end.getFullYear() === start.getFullYear())
  const style = { ['--tak' as string]: tagColor(tag), ['--tak-ink' as string]: tagInk(tag) }
  if (!end) {
    return (
      <span className="p-cal-date" style={style}>
        <strong>{String(start.getDate()).padStart(2, '0')}</strong>
        <small>{MAANDEN_KORT[start.getMonth()]}</small>
      </span>
    )
  }
  if (sameMonth) {
    return (
      <span className="p-cal-date" style={style}>
        <strong className="is-range">{start.getDate()}–{end.getDate()}</strong>
        <small>{MAANDEN_KORT[start.getMonth()]}</small>
      </span>
    )
  }
  return (
    <span className="p-cal-date p-cal-date--wide" style={style}>
      <b>{start.getDate()} {MAANDEN_KORT[start.getMonth()]}</b>
      <b>– {end.getDate()} {MAANDEN_KORT[end.getMonth()]}</b>
    </span>
  )
}

export default function LeidingCalendar({ initialCalendar, canPublish, isGroepsleiding = false, icsToken }: Props) {
  const today = new Date()
  const todayStr = toLocalDateStr(today)
  const router = useRouter()
  const searchParams = useSearchParams()
  const [events, setEvents] = useState<CalendarEvent[]>(initialCalendar)
  const [filter, setFilter] = useState<Set<string>>(() => {
    const tag = searchParams.get('filter')
    return tag && AUDIENCE_TAGS.includes(tag as AudienceTag) ? new Set([tag]) : new Set()
  })
  const [showForm, setShowForm] = useState(() => searchParams.get('nieuw') === '1')
  const [editId, setEditId] = useState<string | null>(null)
  const [viewEvent, setViewEvent] = useState<CalendarEvent | null>(null)
  const [toast, setToast] = useState<ToastState | null>(null)
  const [calYear, setCalYear] = useState(today.getFullYear())
  const [calMonth, setCalMonth] = useState(today.getMonth())
  const [selectedDate, setSelectedDate] = useState<string | null>(null)
  const [view, setView] = useState<View>('maand')
  const dayListRef = useRef<HTMLDivElement>(null)

  // Op telefoon start de agenda als lijst; de maand is de tweede weergave.
  useEffect(() => {
    if (window.matchMedia('(max-width: 767px)').matches) setView('lijst')
  }, [])

  // ?nieuw=1 (snelkoppeling vanuit het overzicht) maar één keer laten werken.
  useEffect(() => {
    if (searchParams.get('nieuw') === '1') router.replace('/portaal/leiding/agenda', { scroll: false })
  }, [searchParams, router])

  const entries = useMemo(() => {
    if (filter.size === 0) return events
    return events.filter(e => e.audience.some(a => filter.has(a)))
  }, [events, filter])

  // Datum → activiteiten. Meerdaagse activiteiten staan op elke dag (lokale kalenderdagen).
  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>()
    for (const e of entries) {
      const span = e.datum_tot && e.datum_tot !== e.date ? eachDayBetween(e.date, e.datum_tot) : []
      const days = span.length > 0 ? span : [e.date]
      for (const key of days) {
        if (!map.has(key)) map.set(key, [])
        map.get(key)!.push(e)
      }
    }
    for (const list of map.values()) list.sort((a, b) => (a.time || '').localeCompare(b.time || ''))
    return map
  }, [entries])

  const upcoming = useMemo(() => entries.filter(e => (e.datum_tot ?? e.date) >= todayStr), [entries, todayStr])
  const dayEntries = useMemo(
    () => (selectedDate ? entries.filter(e => e.date === selectedDate || (!!e.datum_tot && e.date <= selectedDate && e.datum_tot >= selectedDate)) : []),
    [entries, selectedDate],
  )

  // Altijd zes weken: de kalender heeft elke maand dezelfde hoogte.
  const calGrid = useMemo(() => {
    const first = new Date(calYear, calMonth, 1)
    const start = new Date(calYear, calMonth, 1 - dayOfWeekMon(first))
    return Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i))
  }, [calYear, calMonth])

  const monthPrefix = `${calYear}-${String(calMonth + 1).padStart(2, '0')}`
  const monthHasEvents = useMemo(
    () => entries.some(e => e.date.startsWith(monthPrefix) || (!!e.datum_tot && e.date <= `${monthPrefix}-31` && e.datum_tot >= `${monthPrefix}-01`)),
    [entries, monthPrefix],
  )
  const nextAfterMonth = useMemo(
    () => entries.filter(e => e.date > `${monthPrefix}-31`).sort((a, b) => a.date.localeCompare(b.date))[0],
    [entries, monthPrefix],
  )

  function goMonth(delta: number) {
    const d = new Date(calYear, calMonth + delta, 1)
    setCalYear(d.getFullYear())
    setCalMonth(d.getMonth())
    setSelectedDate(null)
  }
  function goToDate(dateStr: string) {
    const d = parseLocalDate(dateStr)
    setCalYear(d.getFullYear())
    setCalMonth(d.getMonth())
    setSelectedDate(dateStr)
  }
  function goToday() {
    setCalYear(today.getFullYear())
    setCalMonth(today.getMonth())
    setSelectedDate(null)
  }
  function toggleFilter(tag: string) {
    setFilter(prev => {
      const next = new Set(prev)
      if (next.has(tag)) next.delete(tag)
      else next.add(tag)
      return next
    })
  }
  function selectDay(dateStr: string) {
    setSelectedDate(prev => (prev === dateStr ? null : dateStr))
  }

  // Op telefoon en compact staat de daglijst onder de kalender: na een tik ernaartoe scrollen.
  useEffect(() => {
    if (!selectedDate || !dayListRef.current) return
    if (window.matchMedia('(max-width: 1279px)').matches) {
      dayListRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
  }, [selectedDate])

  function closeForm() {
    setEditId(null)
    setShowForm(false)
  }

  const mainTags = isGroepsleiding || canPublish ? (['groep', 'leiding', 'grl'] as const) : (['groep', 'leiding'] as const)
  const filterNames = [...filter].map(t => AUDIENCE_NAMEN[t] ?? t).join(', ')
  const canEdit = (ev: CalendarEvent) => canPublish || !(ev.audience.includes('groep') || ev.audience.includes('grl'))

  /* ─── Doelgroepfilters ──────────────────────────────────────────────── */
  function renderFilters(className = '') {
    return (
      <div className={`p-chips p-cal-filters ${className}`} role="group" aria-label="Filter op doelgroep">
        {[...mainTags, ...TAK_TAGS].map(tag => (
          <button
            key={tag}
            type="button"
            className={`p-chip p-chip--tag${filter.has(tag) ? ' is-active' : ''}`}
            style={{ ['--chip-color' as string]: tagColor(tag), ['--chip-ink' as string]: tagInk(tag) }}
            aria-pressed={filter.has(tag)}
            onClick={() => toggleFilter(tag)}
          >
            <span className="p-chip-dot" />
            {AUDIENCE_NAMEN[tag]}
          </button>
        ))}
      </div>
    )
  }

  /* ─── Lijst met maandkoppen ─────────────────────────────────────────── */
  function renderEventList(list: CalendarEvent[], emptyText: string) {
    if (list.length === 0) return <EmptyState icon="fa-regular fa-calendar" title={emptyText} />
    let lastMonth = ''
    return (
      <ul className="p-cal-list">
        {list.map(ev => {
          const d = parseLocalDate(ev.date)
          const monthKey = `${MAANDEN[d.getMonth()]} ${d.getFullYear()}`
          const showHead = monthKey !== lastMonth
          lastMonth = monthKey
          const multi = !!ev.datum_tot && ev.datum_tot !== ev.date
          const icon = getEventIcon(ev)
          return (
            <li key={ev.id}>
              {showHead && <div className="p-cal-list-month">{monthKey}</div>}
              <button type="button" className="p-cal-row" onClick={() => setViewEvent(ev)}>
                <DateBlock ev={ev} />
                <span className="p-cal-row-body">
                  <strong className="p-cal-row-title">
                    {icon && <i className={`fa-solid ${icon}`} aria-hidden="true" />}
                    {ev.title}
                  </strong>
                  <span className="p-cal-row-meta">
                    {!multi && ev.time && <span><i className="fa-regular fa-clock" /> {ev.time}</span>}
                    {ev.location && <span className="p-truncate"><i className="fa-solid fa-location-dot" /> {ev.location}</span>}
                  </span>
                </span>
                <i className="fa-solid fa-chevron-right p-cal-row-chev" aria-hidden="true" />
              </button>
            </li>
          )
        })}
      </ul>
    )
  }

  /* ─── Maandkalender ─────────────────────────────────────────────────── */
  function renderMonthGrid() {
    return (
      <section className="p-card p-card--flush p-cal-month">
        <div className="p-cal-head">
          <div className="p-cal-head-nav">
            <h2 className="p-cal-head-title"><i className="fa-regular fa-calendar-days" aria-hidden="true" />{MAANDEN[calMonth]} {calYear}</h2>
            <div className="p-row">
              <button type="button" className="p-btn p-btn--secondary p-btn--sm p-btn--icon" onClick={() => goMonth(-1)} aria-label="Vorige maand">
                <i className="fa-solid fa-chevron-left" />
              </button>
              <button type="button" className="p-btn p-btn--secondary p-btn--sm" onClick={goToday}>Vandaag</button>
              <button type="button" className="p-btn p-btn--secondary p-btn--sm p-btn--icon" onClick={() => goMonth(1)} aria-label="Volgende maand">
                <i className="fa-solid fa-chevron-right" />
              </button>
            </div>
          </div>
          {renderFilters()}
        </div>

        <div className="p-cal-weekdays">
          {DAG_LETTERS.map(d => <div key={d}>{d}</div>)}
        </div>

        <div className="p-cal-grid">
          {calGrid.map(date => {
            const dateStr = toLocalDateStr(date)
            const dayEvents = eventsByDate.get(dateStr) ?? []
            const out = date.getMonth() !== calMonth
            const cls = [
              'p-cal-cell',
              out && 'is-out',
              dateStr === todayStr && 'is-today',
              dateStr === selectedDate && 'is-selected',
            ].filter(Boolean).join(' ')
            return (
              <div
                key={dateStr}
                className={cls}
                role="button"
                tabIndex={0}
                aria-label={`${date.getDate()} ${MAANDEN[date.getMonth()]}: ${dayEvents.length} activiteiten`}
                onClick={() => selectDay(dateStr)}
                onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectDay(dateStr) } }}
              >
                <span className="p-cal-daynum">{date.getDate()}</span>
                {dayEvents.length > 0 && (
                  <>
                    <span className="p-cal-pills">
                      {dayEvents.slice(0, 3).map(ev => (
                        <button
                          key={ev.id}
                          type="button"
                          className="p-cal-pill"
                          style={{ ['--tak' as string]: tagColor(getPrimaryAudienceTag(ev.audience)) }}
                          title={`${ev.title}${ev.time ? ` (${ev.time})` : ''}`}
                          onClick={e => { e.stopPropagation(); setViewEvent(ev) }}
                        >
                          {ev.title}
                        </button>
                      ))}
                      {dayEvents.length > 2 && <span className="p-cal-more p-cal-more--2">+{dayEvents.length - 2}</span>}
                      {dayEvents.length > 3 && <span className="p-cal-more p-cal-more--3">+{dayEvents.length - 3}</span>}
                    </span>
                    <span className="p-cal-dots" aria-hidden="true">
                      {dayEvents.slice(0, 3).map(ev => (
                        <span key={ev.id} style={{ background: tagColor(getPrimaryAudienceTag(ev.audience)) }} />
                      ))}
                    </span>
                  </>
                )}
              </div>
            )
          })}
        </div>

        {filter.size > 0 && !monthHasEvents && (
          <div className="p-cal-note">
            <i className="fa-regular fa-calendar-xmark" aria-hidden="true" />
            <span>Geen activiteiten voor {filterNames} in {MAANDEN[calMonth].toLowerCase()}.</span>
            {nextAfterMonth && (
              <button type="button" className="p-btn p-btn--ghost p-btn--sm" onClick={() => goToDate(nextAfterMonth.date)}>
                Volgende: {parseLocalDate(nextAfterMonth.date).getDate()} {MAANDEN_KORT[parseLocalDate(nextAfterMonth.date).getMonth()]} <i className="fa-solid fa-arrow-right" />
              </button>
            )}
          </div>
        )}
      </section>
    )
  }

  const selectedLabel = selectedDate
    ? (() => { const d = parseLocalDate(selectedDate); return `${WEEKDAGEN_KORT[d.getDay()]} ${d.getDate()} ${MAANDEN[d.getMonth()].toLowerCase()}` })()
    : ''

  return (
    <div className="p-page p-cal-page">
      <TopbarActions>
        <SubscribeCalendarButton
          feedPath={isGroepsleiding ? `/api/groepsleiding/ics/${icsToken}` : `/api/leiding/ics/${icsToken}`}
          calendarName={isGroepsleiding ? 'Groeps Kriko-m' : 'Leiding Kriko-m'}
          buttonText="Abonneren"
          buttonClassName="p-btn p-btn--secondary"
        />
        <button type="button" className="p-btn p-btn--primary" onClick={() => { setEditId(null); setShowForm(true) }}>
          <IconLabel icon="fa-solid fa-plus" label="Activiteit" />
        </button>
      </TopbarActions>

      <div className="p-cal-viewswitch">
        <Tabs<View>
          label="Weergave"
          value={view}
          onChange={v => { setView(v); setSelectedDate(null) }}
          tabs={[
            { id: 'maand', label: 'Maand', icon: 'fa-regular fa-calendar' },
            { id: 'lijst', label: 'Lijst', icon: 'fa-solid fa-list' },
          ]}
        />
      </div>

      <div className="p-cal-layout" data-view={view}>
        <div className="p-cal-main">
          {renderMonthGrid()}
          {selectedDate && (
            <section className="p-section p-cal-daylist" ref={dayListRef}>
              <div className="p-section-head">
                <h3 className="p-section-title">Op {selectedLabel}</h3>
                <button type="button" className="p-btn p-btn--ghost p-btn--sm" onClick={() => setSelectedDate(null)}>
                  <i className="fa-solid fa-xmark" /> Sluiten
                </button>
              </div>
              {renderEventList(dayEntries, 'Geen activiteiten op deze dag.')}
            </section>
          )}
        </div>

        <aside className="p-cal-side" aria-label={selectedDate ? `Activiteiten op ${selectedLabel}` : 'Komende activiteiten'}>
          {renderFilters('p-cal-side-filters')}
          {selectedDate && (
            <div className="p-cal-side-day">
              <span>Op {selectedLabel}</span>
              <button type="button" className="p-btn p-btn--ghost p-btn--sm" onClick={() => setSelectedDate(null)}>Alles tonen</button>
            </div>
          )}
          {renderEventList(
            selectedDate ? dayEntries : upcoming,
            selectedDate ? 'Geen activiteiten op deze dag.' : filter.size > 0 ? `Geen komende activiteiten voor ${filterNames}.` : 'Geen komende activiteiten.',
          )}
        </aside>
      </div>

      {viewEvent && (
        <ActivityDetail
          event={viewEvent}
          onClose={() => setViewEvent(null)}
          onEdit={canEdit(viewEvent) ? () => { setEditId(viewEvent.id); setViewEvent(null); setShowForm(true) } : undefined}
        />
      )}

      {showForm && (
        <KalenderActiviteitModal
          canPublish={canPublish}
          editEvent={editId ? events.find(e => e.id === editId) : undefined}
          defaultDate={selectedDate ?? undefined}
          onClose={closeForm}
          onSaved={(saved, isNew) => {
            setEvents(prev => {
              const next = isNew ? [...prev, saved] : prev.map(e => (e.id === editId ? saved : e))
              return next.sort((a, b) => a.date.localeCompare(b.date))
            })
            setToast({ text: isNew ? 'Activiteit toegevoegd.' : 'Activiteit bijgewerkt.', type: 'success' })
            closeForm()
          }}
          onDeleted={id => {
            setEvents(prev => prev.filter(e => e.id !== id))
            setToast({ text: 'Activiteit verwijderd.', type: 'success' })
            closeForm()
          }}
        />
      )}

      <PortaalToast toast={toast} onClose={() => setToast(null)} />
    </div>
  )
}

/* ─── Detail van een activiteit ────────────────────────────────────────── */
function ActivityDetail({ event, onClose, onEdit }: { event: CalendarEvent; onClose: () => void; onEdit?: () => void }) {
  const info = getEventDateDetails(event)
  const icon = getEventIcon(event)
  const links = [
    event.external_link_url && { href: event.external_link_url, icon: 'fa-solid fa-link', label: 'Link' },
    event.document_url && { href: event.document_url, icon: 'fa-solid fa-file-lines', label: 'Document' },
    event.facebook_event_url && { href: event.facebook_event_url, icon: 'fa-brands fa-facebook', label: 'Facebook-evenement' },
  ].filter(Boolean) as { href: string; icon: string; label: string }[]

  return (
    <PortaalModal
      title={<>{icon && <i className={`fa-solid ${icon}`} style={{ marginRight: 8, color: 'var(--p-navy-2)' }} />}{event.title}</>}
      onClose={onClose}
      footer={
        <>
          {onEdit && event.is_evenement && (
            <Link href={`/portaal/evenementen/${event.id}`} className="p-btn p-btn--ghost">
              <i className="fa-solid fa-star" /> Open in Evenementen
            </Link>
          )}
          <span className="p-modal-foot-spacer" />
          <button type="button" className="p-btn p-btn--secondary" onClick={onClose}>Sluiten</button>
          {onEdit && (
            <button type="button" className="p-btn p-btn--primary" onClick={onEdit}>
              <i className="fa-solid fa-pen" /> Bewerken
            </button>
          )}
        </>
      }
    >
      {event.banner_image && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={event.banner_image} alt="" style={{ width: '100%', maxHeight: 220, objectFit: 'cover', borderRadius: 12 }} />
      )}
      <dl className="p-cal-detail">
        <dt><i className="fa-regular fa-calendar" /> Wanneer</dt>
        <dd>
          {info.isMultiDay ? <>{info.startLine}<br />tot {info.endLine}</> : <>{info.singleDateStr}{info.timeStr ? `, ${info.timeStr}` : ''}</>}
        </dd>
        {event.location && (<><dt><i className="fa-solid fa-location-dot" /> Waar</dt><dd>{event.location}</dd></>)}
        <dt><i className="fa-solid fa-users" /> Voor</dt>
        <dd><AudienceDots tags={event.audience} /></dd>
      </dl>
      {event.description && <p style={{ margin: 0, whiteSpace: 'pre-wrap', lineHeight: 1.55 }}>{event.description}</p>}
      {links.length > 0 && (
        <div className="p-row" style={{ flexWrap: 'wrap' }}>
          {links.map(l => (
            <a key={l.href} href={l.href} target="_blank" rel="noopener noreferrer" className="p-btn p-btn--secondary p-btn--sm">
              <i className={l.icon} /> {l.label}
            </a>
          ))}
        </div>
      )}
    </PortaalModal>
  )
}
