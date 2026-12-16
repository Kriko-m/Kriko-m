'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'

/**
 * Brede inhoud (een tabel) die horizontaal scrolt, met een zwevende scrollbalk die onderaan het
 * scherm blijft hangen zolang de inhoud in beeld is. De inhoud loopt mee met de pagina (geen eigen
 * verticale scroll); de eigen scrollbalk van het vak is verborgen.
 *
 * Wie de gebruiker beweegt (het vak of de balk), stuurt de ander bij, nooit omgekeerd: zo kunnen ze
 * elkaar niet heen en weer duwen (flikkeren). De positie wordt omgerekend naar de verhouding, want de
 * balk is smaller dan het vak.
 */
export default function StickyHScroll({ children, className = '' }: { children: ReactNode; className?: string }) {
  const boxRef = useRef<HTMLDivElement>(null)
  const barRef = useRef<HTMLDivElement>(null)
  const source = useRef<'box' | 'bar'>('box')
  const [innerWidth, setInnerWidth] = useState(0)
  const [overflow, setOverflow] = useState(false)

  useEffect(() => {
    const box = boxRef.current
    const bar = barRef.current
    if (!box || !bar) return
    const measure = () => {
      const over = box.scrollWidth > box.clientWidth + 1
      setOverflow(over)
      // Zelfde verhouding zichtbaar/totaal als het vak, zodat de duim even groot oogt.
      const barW = bar.clientWidth || box.clientWidth
      setInnerWidth(over ? Math.round(box.scrollWidth * (barW / box.clientWidth)) : 0)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(box)
    ro.observe(bar)
    if (box.firstElementChild) ro.observe(box.firstElementChild)
    return () => ro.disconnect()
  }, [])

  function follow(from: HTMLDivElement | null, to: HTMLDivElement | null) {
    if (!from || !to) return
    const fromMax = from.scrollWidth - from.clientWidth
    const toMax = to.scrollWidth - to.clientWidth
    if (fromMax <= 0 || toMax <= 0) return
    const next = Math.round((from.scrollLeft / fromMax) * toMax)
    if (Math.abs(to.scrollLeft - next) >= 1) to.scrollLeft = next
  }

  const fromBox = () => { source.current = 'box' }
  const fromBar = () => { source.current = 'bar' }

  return (
    <div className={`p-hscroll${overflow ? ' has-overflow' : ''} ${className}`}>
      <div
        ref={boxRef}
        className="p-hscroll-box"
        onPointerDown={fromBox}
        onWheel={fromBox}
        onTouchStart={fromBox}
        onKeyDown={fromBox}
        onScroll={() => { if (source.current === 'box') follow(boxRef.current, barRef.current) }}
      >
        {children}
      </div>
      <div
        ref={barRef}
        className="p-hscroll-bar"
        aria-hidden="true"
        onPointerDown={fromBar}
        onWheel={fromBar}
        onTouchStart={fromBar}
        onScroll={() => { if (source.current === 'bar') follow(barRef.current, boxRef.current) }}
      >
        <div style={{ width: innerWidth }} />
      </div>
    </div>
  )
}
