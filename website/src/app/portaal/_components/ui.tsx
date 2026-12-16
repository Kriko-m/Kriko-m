'use client'

/**
 * Gedeelde bouwstenen van het portaal. Stijl staat in ../portaal.css (klassen p-*).
 * Elke pagina gebruikt dezelfde knoppen, vensters, tabs, opslagbalk en lege toestand.
 */

import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useScrollLock } from '@/lib/useScrollLock'

/* ─── Escape-toets ─────────────────────────────────────────────────────── */

// Een stapel zodat Escape alleen het bovenste open venster of menu sluit.
const escapeStack: Array<{ current: () => void }> = []

export function useEscapeKey(onEscape: () => void, active = true) {
  const ref = useRef(onEscape)
  useEffect(() => {
    ref.current = onEscape
  })
  useEffect(() => {
    if (!active) return
    const entry = { current: () => ref.current() }
    escapeStack.push(entry)
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (escapeStack[escapeStack.length - 1] !== entry) return
      e.stopPropagation()
      entry.current()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      const i = escapeStack.indexOf(entry)
      if (i >= 0) escapeStack.splice(i, 1)
    }
  }, [active])
}

function useMounted() {
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  return mounted
}

/* ─── Venster ──────────────────────────────────────────────────────────── */

interface ModalProps {
  title: ReactNode
  onClose: () => void
  children: ReactNode
  /** Knoppen onderaan. Blijven altijd zichtbaar; alleen het midden scrolt. */
  footer?: ReactNode
  size?: 'sm' | 'md' | 'lg' | 'xl'
  /** Klik naast het venster sluit het (standaard aan). */
  closeOnOverlay?: boolean
  /** Extra elementen in de kop, links van de sluitknop. */
  headerExtra?: ReactNode
}

/**
 * Het enige venstertype van het portaal. Rendert via een portal op <body>, dus altijd boven
 * de bovenbalk; kop en voet staan vast, Escape en een klik ernaast sluiten het.
 */
export function PortaalModal({ title, onClose, children, footer, size = 'md', closeOnOverlay = true, headerExtra }: ModalProps) {
  const mounted = useMounted()
  useScrollLock(true)
  useEscapeKey(onClose)
  const downOnOverlay = useRef(false)

  if (!mounted) return null
  return createPortal(
    <div
      className="p-modal-overlay"
      onMouseDown={e => { downOnOverlay.current = e.target === e.currentTarget }}
      onClick={e => {
        if (closeOnOverlay && downOnOverlay.current && e.target === e.currentTarget) onClose()
      }}
    >
      <div className={`p-modal p-modal--${size}`} role="dialog" aria-modal="true">
        <div className="p-modal-head">
          <h2 className="p-modal-title">{title}</h2>
          {headerExtra}
          <button type="button" className="p-btn p-btn--ghost p-btn--icon" onClick={onClose} aria-label="Sluiten" title="Sluiten (Esc)">
            <i className="fa-solid fa-xmark" />
          </button>
        </div>
        <div className="p-modal-body">{children}</div>
        {footer && <div className="p-modal-foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  )
}

/* ─── Titel in de bovenbalk (kruimelpad) ───────────────────────────────── */

export interface Crumb { label: string; href?: string }

/** Door PortaalLayoutClient voorzien: een pagina kan de titel in de bovenbalk vervangen door een kruimelpad. */
export const TopbarCrumbsContext = createContext<(crumbs: Crumb[] | null) => void>(() => {})

/** Vervangt de paginatitel in de bovenbalk, bv. "Evenementen › BBQ 2027" (de eerste stappen zijn links). */
export function TopbarCrumbs({ crumbs }: { crumbs: Crumb[] }) {
  const setCrumbs = useContext(TopbarCrumbsContext)
  const key = JSON.stringify(crumbs)
  useEffect(() => {
    setCrumbs(JSON.parse(key) as Crumb[])
    return () => setCrumbs(null)
  }, [key, setCrumbs])
  return null
}

/* ─── Acties in de bovenbalk ───────────────────────────────────────────── */

/** Zet de hoofdacties van een pagina rechts in de bovenbalk. */
export function TopbarActions({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<HTMLElement | null>(null)
  useEffect(() => {
    setTarget(document.getElementById('portaal-topbar-actions'))
  }, [])
  if (!target) return null
  return createPortal(children, target)
}

/** Knop met label dat op telefoon wegvalt (enkel het icoon blijft over in de bovenbalk). */
export function IconLabel({ icon, label }: { icon: string; label: string }) {
  return (
    <>
      <i className={icon} aria-hidden="true" />
      <span className="p-btn-label">{label}</span>
    </>
  )
}

/* ─── Opslagbalk ───────────────────────────────────────────────────────── */

interface SaveBarProps {
  /** Toon de balk alleen als er iets gewijzigd is. */
  visible: boolean
  text?: string
  saving?: boolean
  onSave: () => void
  onCancel?: () => void
  saveLabel?: string
}

export function SaveBar({ visible, text = 'Niet-opgeslagen wijzigingen', saving = false, onSave, onCancel, saveLabel = 'Opslaan' }: SaveBarProps) {
  if (!visible) return null
  return (
    <div className="p-savebar" role="region" aria-label="Wijzigingen opslaan">
      <div className="p-savebar-inner">
        <span className="p-savebar-text">
          <i className="fa-solid fa-circle-exclamation" aria-hidden="true" />
          <span className="p-truncate">{text}</span>
        </span>
        {onCancel && (
          <button type="button" className="p-btn p-btn--ghost" onClick={onCancel} disabled={saving}>
            Annuleren
          </button>
        )}
        <button type="button" className="p-btn p-btn--primary" onClick={onSave} disabled={saving}>
          {saving ? <i className="fa-solid fa-spinner fa-spin" /> : <i className="fa-solid fa-check" />}
          {saving ? 'Bezig…' : saveLabel}
        </button>
      </div>
    </div>
  )
}

/* ─── Tabs ─────────────────────────────────────────────────────────────── */

export interface TabDef<T extends string> {
  id: T
  label: ReactNode
  count?: number
  icon?: string
  /** Extra klasse op de tab, bv. een stippelknop of het begin van een groep. */
  className?: string
}

export function Tabs<T extends string>({ tabs, value, onChange, block = false, label }: {
  tabs: TabDef<T>[]
  value: T
  onChange: (id: T) => void
  block?: boolean
  label?: string
}) {
  const listRef = useRef<HTMLDivElement>(null)
  // Smalle schermen: de tabbalk scrollt horizontaal; hou de actieve tab in beeld.
  useEffect(() => {
    const list = listRef.current
    const active = list?.querySelector<HTMLElement>('.p-tab.is-active')
    if (!list || !active || list.scrollWidth <= list.clientWidth) return
    const left = active.offsetLeft - list.offsetLeft
    if (left < list.scrollLeft || left + active.offsetWidth > list.scrollLeft + list.clientWidth) {
      list.scrollLeft = Math.max(0, left - (list.clientWidth - active.offsetWidth) / 2)
    }
  }, [value])
  return (
    <div ref={listRef} className={`p-tabs${block ? ' p-tabs--block' : ''}`} role="tablist" aria-label={label}>
      {tabs.map(t => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={value === t.id}
          className={`p-tab${value === t.id ? ' is-active' : ''}${t.className ? ` ${t.className}` : ''}`}
          onClick={() => onChange(t.id)}
        >
          {t.icon && <i className={t.icon} aria-hidden="true" />}
          {t.label}
          {typeof t.count === 'number' && <span className="p-tab-count">{t.count}</span>}
        </button>
      ))}
    </div>
  )
}

/* ─── Lege toestand ────────────────────────────────────────────────────── */

export function EmptyState({ icon = 'fa-regular fa-folder-open', title, text, action }: {
  icon?: string
  title: string
  text?: ReactNode
  action?: ReactNode
}) {
  return (
    <div className="p-empty">
      <i className={icon} aria-hidden="true" />
      <strong>{title}</strong>
      {text && <p>{text}</p>}
      {action}
    </div>
  )
}

/* ─── Popovermenu ──────────────────────────────────────────────────────── */

// Slechts één menu tegelijk open in het hele portaal.
let closeOpenMenu: (() => void) | null = null

/**
 * Menu dat aan een knop hangt. Positioneert zich zelf binnen het scherm (klapt naar links,
 * rechts, boven of onder waar plaats is) en sluit bij Escape, scrollen of een klik ernaast.
 */
export function PopoverMenu({ trigger, children, align = 'end', label = 'Meer acties', buttonClassName = 'p-btn p-btn--ghost p-btn--icon p-btn--sm' }: {
  trigger?: ReactNode
  children: (close: () => void) => ReactNode
  align?: 'start' | 'end'
  label?: string
  buttonClassName?: string
}) {
  const [open, setOpen] = useState(false)
  const btnRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  const close = () => setOpen(false)

  useEscapeKey(close, open)

  useEffect(() => {
    if (!open) return
    if (closeOpenMenu && closeOpenMenu !== close) closeOpenMenu()
    closeOpenMenu = close
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node
      if (menuRef.current?.contains(t) || btnRef.current?.contains(t)) return
      setOpen(false)
    }
    const onScroll = () => setOpen(false)
    document.addEventListener('mousedown', onDown)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onScroll)
    return () => {
      if (closeOpenMenu === close) closeOpenMenu = null
      document.removeEventListener('mousedown', onDown)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onScroll)
    }
  }, [open])

  useLayoutEffect(() => {
    if (!open || !btnRef.current || !menuRef.current) return
    const b = btnRef.current.getBoundingClientRect()
    const m = menuRef.current.getBoundingClientRect()
    const vw = window.innerWidth
    const vh = window.innerHeight
    let left = align === 'end' ? b.right - m.width : b.left
    left = Math.min(Math.max(8, left), vw - m.width - 8)
    let top = b.bottom + 6
    if (top + m.height > vh - 8) top = Math.max(8, b.top - m.height - 6)
    setPos({ top, left })
  }, [open, align])

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={buttonClassName}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        title={label}
        onClick={e => { e.stopPropagation(); setOpen(o => !o) }}
      >
        {trigger ?? <i className="fa-solid fa-ellipsis-vertical" />}
      </button>
      {open && typeof document !== 'undefined' && createPortal(
        <div
          ref={menuRef}
          className="p-menu"
          role="menu"
          style={pos ? { top: pos.top, left: pos.left } : { top: -9999, left: -9999 }}
          onClick={e => e.stopPropagation()}
        >
          {children(close)}
        </div>,
        document.body,
      )}
    </>
  )
}
