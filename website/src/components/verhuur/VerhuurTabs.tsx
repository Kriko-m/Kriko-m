'use client'

import { Children, useEffect, useRef, useState, type ReactNode } from 'react'

// Tabbladen met de info onder de kalender op /verhuur. Alle panelen staan in de
// HTML (zoekmachines, Live bewerken); enkel het actieve is zichtbaar. Een link
// naar #prijzen, #reglement, ... opent dat tabblad.

export interface VerhuurTab {
  id: string
  label: string
  icon: string
}

export default function VerhuurTabs({ tabs, children }: { tabs: VerhuurTab[]; children: ReactNode }) {
  const panels = Children.toArray(children)
  const [active, setActive] = useState(tabs[0]?.id ?? '')
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function fromHash() {
      const id = window.location.hash.slice(1)
      if (tabs.some(t => t.id === id)) {
        setActive(id)
        rootRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }
    }
    fromHash()
    window.addEventListener('hashchange', fromHash)
    return () => window.removeEventListener('hashchange', fromHash)
  }, [tabs])

  function select(id: string) {
    setActive(id)
    window.history.replaceState(null, '', `#${id}`)
  }

  function onKeyDown(e: React.KeyboardEvent, i: number) {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
    e.preventDefault()
    const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]
    select(next.id)
    document.getElementById(`vh-tab-${next.id}`)?.focus()
  }

  return (
    <div className="vh-tabs" ref={rootRef}>
      <div className="vh-tabs-list" role="tablist" aria-label="Info over het lokaal">
        {tabs.map((t, i) => (
          <button
            key={t.id}
            id={`vh-tab-${t.id}`}
            type="button"
            role="tab"
            aria-selected={active === t.id}
            aria-controls={`vh-panel-${t.id}`}
            tabIndex={active === t.id ? 0 : -1}
            className={`vh-tab${active === t.id ? ' is-active' : ''}`}
            onClick={() => select(t.id)}
            onKeyDown={e => onKeyDown(e, i)}
          >
            <i className={t.icon} aria-hidden="true" /> {t.label}
          </button>
        ))}
      </div>
      {tabs.map((t, i) => (
        <div
          key={t.id}
          id={`vh-panel-${t.id}`}
          role="tabpanel"
          aria-labelledby={`vh-tab-${t.id}`}
          className="vh-tab-panel"
          hidden={active !== t.id}
        >
          {panels[i]}
        </div>
      ))}
    </div>
  )
}
