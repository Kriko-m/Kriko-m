'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase-browser'
import { navFor, isActive, roleLabel } from './portaalNav'
import { useEscapeKey } from './ui'

interface Props {
  naam: string
  role?: string
  openOrders?: number
  mobileOpen?: boolean
  onCloseMobile?: () => void
}

/**
 * Vlakke sidebar in volgorde van gebruik, zonder uitklapgroepen. Onder 1024px is het een
 * schuifmenu (geopend via de knop in de bovenbalk of "Meer" in de onderbalk).
 */
export default function PortaalSidebar({ naam, role = '', openOrders = 0, mobileOpen = false, onCloseMobile }: Props) {
  const pathname = usePathname()
  const router = useRouter()
  const [menuOpen, setMenuOpen] = useState(false)
  const navRef = useRef<HTMLElement>(null)
  const isWebshop = role === 'webshop'
  const isGroepsleiding = role === 'groepsleiding' || role === 'admin'
  const label = roleLabel(role)
  const sections = navFor(role)

  const onCloseRef = useRef(onCloseMobile)
  useEffect(() => { onCloseRef.current = onCloseMobile })

  // Bij een paginawissel: schuifmenu en accountmenu dicht, actief item in beeld.
  useEffect(() => {
    onCloseRef.current?.()
    setMenuOpen(false)
    const active = navRef.current?.querySelector('.is-active')
    active?.scrollIntoView({ block: 'nearest' })
  }, [pathname])

  useEscapeKey(() => setMenuOpen(false), menuOpen)
  useEscapeKey(() => onCloseRef.current?.(), mobileOpen && !menuOpen)

  useEffect(() => {
    if (!menuOpen) return
    const close = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('.p-sidebar-foot')) setMenuOpen(false)
    }
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [menuOpen])

  async function handleLogout() {
    await createClient().auth.signOut()
    try {
      localStorage.removeItem('kriko_cart')
      sessionStorage.removeItem('kriko_is_gl')
      sessionStorage.removeItem('kriko_edit_mode')
    } catch {}
    router.push('/portaal')
    router.refresh()
  }

  const displayName = naam && naam.toLowerCase() !== label.toLowerCase() ? naam : ''

  return (
    <>
      {mobileOpen && <div className="p-backdrop" onClick={onCloseMobile} aria-hidden="true" />}

      <aside className={`p-sidebar${mobileOpen ? ' is-open' : ''}`} aria-label="Portaalmenu">
        <div className="p-sidebar-brand">
          <Link href={isWebshop ? '/portaal/webshop/bestellingen' : '/portaal/home'} title="Naar het overzicht">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/images/logo-finaal.png" alt="" width={36} height={36} />
            <span className="p-sidebar-brand-text">Leidingsportaal</span>
          </Link>
          <button type="button" className="p-sidebar-close" onClick={onCloseMobile} aria-label="Menu sluiten">
            <i className="fa-solid fa-xmark" />
          </button>
        </div>

        <nav className="p-sidebar-nav" ref={navRef}>
          {sections.map((section, i) => (
            <div key={i} style={{ display: 'contents' }}>
              {section.title
                ? <div className="p-sidebar-section">{section.title}</div>
                : i > 0 && <div className="p-sidebar-section" aria-hidden="true" style={{ padding: '6px 0' }} />}
              {section.items.map(item => {
                const active = isActive(item, pathname)
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`p-sidebar-item${active ? ' is-active' : ''}`}
                    aria-current={active ? 'page' : undefined}
                  >
                    <i className={item.icon} aria-hidden="true" />
                    <span>{item.label}</span>
                    {item.external && <i className="fa-solid fa-arrow-up-right-from-square p-sidebar-ext" aria-hidden="true" />}
                    {item.badge === 'openOrders' && openOrders > 0 && (
                      <span className="p-sidebar-badge" title={`${openOrders} open bestellingen`}>{openOrders}</span>
                    )}
                  </Link>
                )
              })}
            </div>
          ))}
        </nav>

        <div className="p-sidebar-foot">
          {menuOpen && (
            <div className="p-menu p-sidebar-menu" role="menu" style={{ position: 'absolute' }}>
              <div className="p-menu-head">
                <small>Ingelogd als</small>
                <strong>{label}</strong>
              </div>
              <div className="p-menu-sep" />
              {isGroepsleiding && (
                <Link href="/portaal/instellingen?tab=accounts" className="p-menu-item" role="menuitem">
                  <i className="fa-solid fa-key" /> Accounts en wachtwoorden
                </Link>
              )}
              <Link href="/" className="p-menu-item" role="menuitem">
                <i className="fa-solid fa-globe" /> Naar de publieke website
              </Link>
              <div className="p-menu-sep" />
              <button type="button" className="p-menu-item p-menu-item--danger" role="menuitem" onClick={handleLogout}>
                <i className="fa-solid fa-right-from-bracket" /> Uitloggen
              </button>
            </div>
          )}

          <button
            type="button"
            className="p-sidebar-profile"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(o => !o)}
          >
            <i className="fa-solid fa-circle-user" style={{ fontSize: '1.4rem', opacity: 0.9 }} aria-hidden="true" />
            <span className="p-sidebar-profile-text">
              <small>Ingelogd als</small>
              <strong>{label}{displayName ? ` · ${displayName}` : ''}</strong>
            </span>
          </button>
          <Link href="/" className="p-sidebar-iconbtn" title="Naar de publieke website" aria-label="Naar de publieke website">
            <i className="fa-solid fa-arrow-up-right-from-square" />
          </Link>
        </div>
      </aside>
    </>
  )
}
