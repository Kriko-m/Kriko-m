'use client'

import { useMemo, useState, useSyncExternalStore } from 'react'
import VolgenKnop from './VolgenKnop'
import {
  addDays,
  checkStay,
  formatDayShort,
  formatMonth,
  formatPeriod,
  monthGrid,
  nightsBetween,
  nightsLabel,
  shiftMonth,
  type DateRange,
} from '@/lib/verhuur'

// Publieke beschikbaarheid als kalender. Elke dag is diagonaal in twee gedeeld:
// linksboven de nacht die die ochtend eindigt, rechtsonder de nacht die dan begint
// (zoals op Kampas). Je klikt een aankomstdag en een vertrekdag aan. De gekozen data
// zitten bij de ouder (VerhuurBoeking), zodat de kalender op de pagina en die in de
// aanvraag-pop-up dezelfde keuze tonen. Bezet en dicht zien er hetzelfde uit.

type PublicNight = 'vrij' | 'in_optie' | 'dicht' | 'voorbij'

interface Props {
  freeNights: string[]
  options: DateRange[]
  minNights: number
  /** Vandaag volgens de server; de browser schuift op als de pagina uit de cache komt. */
  today: string
  arrival: string | null
  departure: string | null
  onChange: (arrival: string | null, departure: string | null) => void
  /** Knop "Aanvragen" zodra aankomst en vertrek gekozen zijn. Zonder: geen knop. */
  onRequest?: () => void
  /** Aantal maanden naast elkaar (standaard 1). */
  months?: number
}

const DAG_LETTERS = ['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo']

const noSubscribe = () => () => {}
const brusselsToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export default function BeschikbaarheidKalender({
  freeNights, options, minNights, today: serverToday, arrival, departure, onChange, onRequest, months: monthsShown = 1,
}: Props) {
  // De pagina wordt tot een dag gecachet: neem de datum van de browser als die later is.
  const clientToday = useSyncExternalStore(noSubscribe, brusselsToday, () => serverToday)
  const today = clientToday > serverToday ? clientToday : serverToday

  const freeSet = useMemo(() => new Set(freeNights.filter(n => n >= today)), [freeNights, today])
  const firstMonth = today.slice(0, 7)
  const lastMonth = useMemo(() => {
    let last = shiftMonth(firstMonth, monthsShown - 1)
    for (const n of freeSet) if (n.slice(0, 7) > last) last = n.slice(0, 7)
    for (const o of options) if (o.arrival.slice(0, 7) > last) last = o.arrival.slice(0, 7)
    return last
  }, [freeSet, options, firstMonth, monthsShown])

  // Start op de maand van de gekozen aankomst, anders de eerste maand met een vrije nacht.
  const [startMonth, setStartMonth] = useState(() => {
    if (arrival) return arrival.slice(0, 7)
    const firstFree = [...freeSet].sort()[0]
    return firstFree ? firstFree.slice(0, 7) : firstMonth
  })
  const [hover, setHover] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const [option, setOption] = useState<DateRange | null>(null)

  const shownStart = startMonth < firstMonth ? firstMonth : startMonth
  const months = Array.from({ length: monthsShown }, (_, i) => shiftMonth(shownStart, i))
  const canPrev = shownStart > firstMonth
  const canNext = shiftMonth(shownStart, monthsShown - 1) < lastMonth

  function optionOf(night: string): DateRange | undefined {
    return options.find(o => o.arrival <= night && night < o.departure)
  }

  function nightStatus(night: string): PublicNight {
    if (night < today) return 'voorbij'
    if (freeSet.has(night)) return 'vrij'
    if (optionOf(night)) return 'in_optie'
    return 'dicht'
  }

  /** null = geldige vertrekdag voor de gekozen aankomst, anders de reden. */
  function departureProblem(day: string): string | null {
    if (!arrival) return 'Kies eerst je aankomstdag.'
    return checkStay(arrival, day, { freeNights: freeSet, minNights, today })
  }

  function reset() {
    onChange(null, null)
    setMessage('')
    setOption(null)
  }

  function pick(day: string) {
    if (day < today) return
    const startsHere = nightStatus(day)
    setOption(null)
    // Vertrek kiezen: na de aankomst en alle nachten ertussen vrij.
    if (arrival && !departure && day > arrival) {
      const problem = departureProblem(day)
      if (!problem) {
        onChange(arrival, day)
        setMessage('')
        return
      }
      if (startsHere !== 'vrij') {
        setMessage(problem)
        return
      }
    }
    if (startsHere === 'vrij') {
      onChange(day, null)
      setMessage('')
      return
    }
    onChange(null, null)
    if (startsHere === 'in_optie') {
      setOption(optionOf(day) ?? null)
      setMessage('')
    } else {
      setMessage(`De nacht van ${formatDayShort(day, false)} op ${formatDayShort(addDays(day, 1))} is niet te huur. Kies een dag die rechtsonder wit is.`)
    }
  }

  // Het verblijf dat we tonen: gekozen, of (met de muis) een voorproef tot de vertrekdag onder de muis.
  const previewEnd = departure ?? (arrival && hover && hover > arrival && !departureProblem(hover) ? hover : null)

  function renderDay(day: string, month: string) {
    if (day.slice(0, 7) !== month) return <div key={day} className="vhc-day is-empty" aria-hidden="true" />
    const am = nightStatus(addDays(day, -1))
    const pm = nightStatus(day)
    const past = day < today
    const isArrival = day === arrival
    const isDeparture = day === previewEnd
    const inRange = !!arrival && !!previewEnd && day > arrival && day < previewEnd
    const cls = [
      'vhc-day',
      `am-${am}`,
      `pm-${pm}`,
      past && 'is-past',
      day === today && 'is-today',
      isArrival && 'is-arrival',
      isDeparture && 'is-departure',
      inRange && 'is-range',
      departure && isDeparture && 'is-chosen',
    ].filter(Boolean).join(' ')
    const label = [
      formatDayShort(day),
      pm === 'vrij' ? 'vrij vanaf deze dag' : pm === 'in_optie' ? 'in optie' : past ? '' : 'niet te huur',
      isArrival ? 'aankomst' : '',
      isDeparture && departure ? 'vertrek' : '',
    ].filter(Boolean).join(', ')
    return (
      <button
        key={day}
        type="button"
        className={cls}
        disabled={past}
        aria-label={label}
        aria-pressed={isArrival || (isDeparture && !!departure)}
        onClick={() => pick(day)}
        onMouseEnter={() => setHover(day)}
        onMouseLeave={() => setHover(h => (h === day ? null : h))}
      >
        <span className="vhc-num">{Number(day.slice(8))}</span>
      </button>
    )
  }

  function renderStatus() {
    if (option) {
      return (
        <div className="vhc-info vhc-info--optie">
          <p>
            <strong>{formatPeriod(option.arrival, option.departure)}</strong> is in optie: er loopt al een aanvraag. Valt die weg,
            dan kan je verwittigd worden.
          </p>
          <div className="vhc-info-actions">
            <VolgenKnop arrival={option.arrival} departure={option.departure} />
            <button type="button" className="vhc-link" onClick={reset}>Andere data kiezen</button>
          </div>
        </div>
      )
    }
    if (arrival && departure) {
      const nights = nightsBetween(arrival, departure)
      return (
        <div className="vhc-info vhc-info--ok">
          <p>
            <strong>{formatPeriod(arrival, departure)}</strong><br />{nightsLabel(nights)}
          </p>
          <div className="vhc-info-actions">
            {onRequest && (
              <button type="button" className="vhc-request-btn" onClick={onRequest}>
                Aanvragen <i className="fa-solid fa-arrow-right" aria-hidden="true" />
              </button>
            )}
            <button type="button" className="vhc-link" onClick={reset}>Andere data</button>
          </div>
        </div>
      )
    }
    return (
      <div className={`vhc-info${message ? ' vhc-info--error' : ''}`}>
        <p>
          {message || (arrival
            ? <>Aankomst <strong>{formatDayShort(arrival)}</strong>. Klik nu je vertrekdag aan{minNights > 1 ? ` (minimum ${nightsLabel(minNights)})` : ''}.</>
            : <>Klik je <strong>aankomstdag</strong> aan en daarna je <strong>vertrekdag</strong>{minNights > 1 ? ` (minimum ${nightsLabel(minNights)})` : ''}.</>)}
        </p>
        {(arrival || message) && (
          <div className="vhc-info-actions">
            <button type="button" className="vhc-link" onClick={reset}>Opnieuw kiezen</button>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className={`vhc${monthsShown > 1 ? ' vhc--multi' : ''}`}>
      <div className="vhc-months">
        {months.map((month, i) => (
          <section key={month} className="vhc-month" aria-label={formatMonth(`${month}-01`)}>
            <div className="vhc-month-head">
              {i === 0 ? (
                <button type="button" className="vhc-nav-btn" onClick={() => setStartMonth(shiftMonth(shownStart, -1))} disabled={!canPrev} aria-label="Vorige maand">
                  <i className="fa-solid fa-chevron-left" aria-hidden="true" />
                </button>
              ) : <span className="vhc-nav-spacer" />}
              <h4 className="vhc-month-title">{capitalize(formatMonth(`${month}-01`))}</h4>
              {i === months.length - 1 ? (
                <button type="button" className="vhc-nav-btn" onClick={() => setStartMonth(shiftMonth(shownStart, 1))} disabled={!canNext} aria-label="Volgende maand">
                  <i className="fa-solid fa-chevron-right" aria-hidden="true" />
                </button>
              ) : <span className="vhc-nav-spacer" />}
            </div>
            <div className="vhc-weekdays" aria-hidden="true">
              {DAG_LETTERS.map(d => <span key={d}>{d}</span>)}
            </div>
            <div className="vhc-grid">
              {monthGrid(month).map(day => renderDay(day, month))}
            </div>
          </section>
        ))}
      </div>

      <ul className="vhc-legend" aria-label="Legende">
        <li><span className="vhc-swatch pm-vrij" aria-hidden="true" />Vrij</li>
        <li><span className="vhc-swatch pm-in_optie" aria-hidden="true" />In optie</li>
        <li><span className="vhc-swatch pm-dicht" aria-hidden="true" />Niet beschikbaar</li>
      </ul>
      <p className="vhc-legend-help">Elke dag is in twee gedeeld: linksboven de nacht ervoor, rechtsonder de nacht die dan begint.</p>

      <div aria-live="polite">{renderStatus()}</div>
    </div>
  )
}
