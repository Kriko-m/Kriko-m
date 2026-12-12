'use client'

import { useEffect, useState, useTransition, useCallback } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import PortaalSidebar from './_components/PortaalSidebar'
import { bottomNavFor, isActive, pageTitle } from './_components/portaalNav'

interface Props {
  children: React.ReactNode
  naam: string
  role?: string
  openOrders?: number
}

export function PortaalLoadingOverlay() {
  return (
    <div className="p-loading" aria-live="polite" aria-label="Laden">
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/images/logo-finaal.png" alt="" aria-hidden="true" style={{ width: 64, height: 64, objectFit: 'contain', animation: 'portaal-pulse 1.5s infinite ease-in-out' }} />
        <div style={{ width: 120, height: 4, background: 'rgba(255, 255, 255, 0.25)', borderRadius: 2, overflow: 'hidden', position: 'relative' }}>
          <div style={{ position: 'absolute', height: '100%', width: '50%', background: '#FFFFFF', borderRadius: 2, animation: 'portaal-loading-bar 1.2s infinite ease-in-out' }} />
        </div>
      </div>
    </div>
  )
}

/**
 * Schil van het portaal: sidebar (vanaf 1024px vast), bovenbalk met paginatitel en
 * hoofdacties, en op telefoon een onderbalk met de vaste items plus "Meer".
 */
export default function PortaalLayoutClient({ children, naam, role = '', openOrders = 0 }: Props) {
  const pathname = usePathname()
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false)

  const handleCloseMobile = useCallback(() => setMobileSidebarOpen(false), [])

  const showNav = pathname !== '/portaal' && pathname !== '/portaal/'

  // Bewerkmodus van de publieke site wissen zodra men in het portaal komt.
  useEffect(() => {
    try {
      sessionStorage.removeItem('kriko_edit_mode')
      localStorage.removeItem('kriko_edit_mode')
    } catch {}
  }, [])

  useEffect(() => {
    if (!showNav) return
    document.documentElement.style.background = '#162544'
    document.documentElement.style.backgroundColor = '#162544'
    document.body.style.backgroundColor = '#D9D9D9'
    document.body.style.backgroundImage = ''
  }, [showNav])

  useEffect(() => {
    if (!showNav) return
    // Vangnet voor gewone <a href="/portaal/..."> zonder <Link>: navigeer client-side met
    // laadscherm. Een <Link> doet zelf al preventDefault() en navigeert zelf (het laadscherm
    // komt dan uit portaal/loading.tsx). Die klik hier nog eens pushen gaf 2 navigaties.
    const handleGlobalClick = (e: MouseEvent) => {
      if (e.defaultPrevented) return
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
      const anchor = (e.target as HTMLElement).closest('a')
      if (!anchor) return
      const href = anchor.getAttribute('href')
      if (!href) return
      if (anchor.getAttribute('target') === '_blank') return
      if (anchor.getAttribute('download') !== null) return
      if (href.startsWith('#') || (href.includes('#') && href.split('#')[0] === window.location.pathname)) return
      try {
        const targetUrl = new URL(href, window.location.origin)
        const targetPathAndQuery = targetUrl.pathname + targetUrl.search
        const currentUrl = window.location.pathname + window.location.search
        if (targetUrl.origin === window.location.origin && targetPathAndQuery.startsWith('/portaal') && targetPathAndQuery !== currentUrl) {
          e.preventDefault()
          startTransition(() => router.push(href))
        }
      } catch {
        // negeren
      }
    }
    document.addEventListener('click', handleGlobalClick)
    return () => document.removeEventListener('click', handleGlobalClick)
  }, [showNav, router])

  if (!showNav) return <>{children}</>

  const bottomItems = bottomNavFor(role)

  return (
    <div className={`p-shell${pathname.startsWith('/portaal/home') ? ' is-home' : ''}`}>
      <button
        type="button"
        className="p-btn p-btn--secondary p-btn--icon p-home-menu-btn"
        onClick={() => setMobileSidebarOpen(true)}
        aria-label="Menu openen"
      >
        <i className="fa-solid fa-bars" />
      </button>
      <PortaalSidebar
        naam={naam}
        role={role}
        openOrders={openOrders}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={handleCloseMobile}
      />

      <div className="p-content">
        <header className="p-topbar">
          <div className="p-topbar-inner">
            <button
              type="button"
              className="p-btn p-btn--secondary p-btn--icon p-topbar-menu-btn"
              onClick={() => setMobileSidebarOpen(true)}
              aria-label="Menu openen"
            >
              <i className="fa-solid fa-bars" />
            </button>
            <h1 className="p-topbar-title">{pageTitle(pathname)}</h1>
            <div id="portaal-topbar-actions" className="p-topbar-actions" />
          </div>
        </header>

        <main className="p-main">
          {children}
          {isPending && <PortaalLoadingOverlay />}
        </main>
      </div>

      <nav className="p-bottombar" aria-label="Snelmenu">
        {bottomItems.map(item => {
          const active = isActive(item, pathname)
          return (
            <Link key={item.href} href={item.href} className={`p-bottombar-item${active ? ' is-active' : ''}`} aria-current={active ? 'page' : undefined}>
              <i className={item.icon} aria-hidden="true" />
              <span>{item.short ?? item.label}</span>
            </Link>
          )
        })}
        <button type="button" className="p-bottombar-item" onClick={() => setMobileSidebarOpen(true)}>
          <i className="fa-solid fa-ellipsis" aria-hidden="true" />
          <span>Meer</span>
        </button>
      </nav>
    </div>
  )
}
