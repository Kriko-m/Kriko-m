'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'

/**
 * Brede inhoud (een tabel) die horizontaal scrolt, met een scrollbalk die onderaan het scherm
 * blijft plakken zolang de inhoud in beeld is. De inhoud zelf loopt mee met de pagina
 * (geen eigen verticale scroll). De eigen scrollbalk van het vak is verborgen; de plakkende
 * balk is een kopie die in beide richtingen meeschuift.
 */
export default function StickyHScroll({ children, className = '' }: { children: ReactNode; className?: string }) {
  const boxRef = useRef<HTMLDivElement>(null)
  const barRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [overflow, setOverflow] = useState(false)

  useEffect(() => {
    const box = boxRef.current
    if (!box) return
    const measure = () => {
      setWidth(box.scrollWidth)
      setOverflow(box.scrollWidth > box.clientWidth + 1)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(box)
    if (box.firstElementChild) ro.observe(box.firstElementChild)
    return () => ro.disconnect()
  }, [])

  // Scrollpositie gelijk houden. Het scroll-event dat dit bij de andere uitlokt, vindt dezelfde
  // positie terug en doet niets meer (geen eindeloos heen en weer).
  function sync(from: HTMLDivElement | null, to: HTMLDivElement | null) {
    if (!from || !to) return
    if (Math.abs(to.scrollLeft - from.scrollLeft) > 1) to.scrollLeft = from.scrollLeft
  }

  return (
    <div className={`p-hscroll${overflow ? ' has-overflow' : ''} ${className}`}>
      <div ref={boxRef} className="p-hscroll-box" onScroll={() => sync(boxRef.current, barRef.current)}>
        {children}
      </div>
      <div ref={barRef} className="p-hscroll-bar" aria-hidden="true" onScroll={() => sync(barRef.current, boxRef.current)}>
        <div style={{ width }} />
      </div>
    </div>
  )
}
