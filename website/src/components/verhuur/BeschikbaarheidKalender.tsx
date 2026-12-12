'use client'

import { useMemo, useState, useSyncExternalStore } from 'react'
import Link from 'next/link'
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
// (zoals op Kampas). Je klikt een aankomstdag en een vertrekdag aan en gaat dan
// meteen naar het aanvraagformulier. Bezet en dicht zien er hetzelfde uit.

type PublicNight = 'vrij' | 'in_optie' | 'dicht' | 'voorbij'

interface Props {
  freeNights: string[]
  options: DateRange[]
  minNights: number
  /** Vandaag volgens de server; de browser schuift op als de pagina uit de cache komt. */
  today: string
}

const DAG_LETTERS = ['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo']
const MONTHS_SHOWN = 2

const noSubscribe = () => () => {}
const brusselsToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export default function BeschikbaarheidKalender({ freeNights, options, minNights, today: serverToday }: Props) {
  // De pagina wordt tot een dag gecachet: neem de datum van de browser als die later is.
  const clientToday = useSyncExternalStore(noSubscribe, brusselsToday, () => serverToday)
  const today = clientToday > serverToday ? clientToday : serverToday

  const freeSet = useMemo(() => new Set(freeNights.filter(n => n >= today)), [freeNights, today])
  const firstMonth = today.slice(0, 7)
  const lastMonth = useMemo(() => {
    let last = shiftMonth(firstMonth, MONTHS_SHOWN - 1)
    for (const n of freeSet) if (n.slice(0, 7) > last) last = n.slice(0, 7)
    for (const o of options) if (o.arrival.slice(0, 7) > last) last = o.arrival.slice(0, 7)
    return last
  }, [freeSet, options, firstMonth])

  const [startMonth, setStartMonth] = useState(firstMonth)
  const [arrival, setArrival] = useState<string | null>(null)
  const [departure, setDeparture] = useState<string | null>(null)
  const [hover, setHover] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const [option, setOption] = useState<DateRange | null>(null)

  const shownStart = startMonth < firstMonth ? firstMonth : startMonth
  const months = Array.from({ length: MONTHS_SHOWN }, (_, i) => shiftMonth(shownStart, i))
  const canPrev = shownStart > firstMonth
  const canNext = shiftMonth(shownStart, MONTHS_SHOWN - 1) < lastMonth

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
    setArrival(null)
    setDeparture(null)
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
        setDeparture(day)
        setMessage('')
        return
      }
      if (startsHere !== 'vrij') {
        setMessage(problem)
        return
      }
    }
    if (startsHere === 'vrij') {
      setArrival(day)
      setDeparture(null)
      setMessage('')
      return
    }
    setArrival(null)
    setDeparture(null)
    if (startsHere === 'in_optie') {
      setOption(optionOf(day) ?? null)
      setMessage('')
    } else {
      setMessage(`De nacht van ${formatDayShort(day, false)} op ${formatDayShort(addDays(day, 1))} is niet te huur. Kies een dag met groen rechtsonder.`)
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
            <strong>{formatPeriod(arrival, departure)}</strong> · {nightsLabel(nights)}
          </p>
          <div className="vhc-info-actions">
            <Link href={`/verhuur/aanvragen?aankomst=${arrival}&vertrek=${departure}`} className="vh-period-btn">
              Aanvragen <i className="fa-solid fa-arrow-right" aria-hidden="true" />
            </Link>
            <button type="button" className="vhc-link" onClick={reset}>Andere data kiezen</button>
          </div>
        </div>
      )
    }
    return (
      <div className={`vhc-info${message ? ' vhc-info--error' : ''}`}>
        <p>
          {message || (arrival
            ? <>Aankomst <strong>{formatDayShort(arrival)}</strong>. Klik nu je vertrekdag aan{minNights > 1 ? ` (minimum ${nightsLabel(minNights)})` : ''}.</>
            : <>Klik je <strong>aankomstdag</strong> aan: een dag met groen rechtsonder. Daarna kies je je vertrekdag{minNights > 1 ? ` (minimum ${nightsLabel(minNights)})` : ''}.</>)}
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
    <div className="vhc">
      <div className="vhc-nav">
        <button type="button" className="vhc-nav-btn" onClick={() => setStartMonth(shiftMonth(shownStart, -1))} disabled={!canPrev} aria-label="Vorige maand">
          <i className="fa-solid fa-chevron-left" aria-hidden="true" />
        </button>
        <button type="button" className="vhc-nav-btn" onClick={() => setStartMonth(shiftMonth(shownStart, 1))} disabled={!canNext} aria-label="Volgende maand">
          <i className="fa-solid fa-chevron-right" aria-hidden="true" />
        </button>
      </div>

      <div className="vhc-months">
        {months.map(month => (
          <section key={month} className="vhc-month" aria-label={formatMonth(`${month}-01`)}>
            <h4 className="vhc-month-title">{capitalize(formatMonth(`${month}-01`))}</h4>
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
        <li><span className="vhc-swatch pm-dicht" aria-hidden="true" />Niet te huur</li>
        <li className="vhc-legend-help"><span className="vhc-swatch vhc-swatch--split" aria-hidden="true" />Links de nacht ervoor, rechts de nacht die dan begint</li>
      </ul>

      <div aria-live="polite">{renderStatus()}</div>
    </div>
  )
}
