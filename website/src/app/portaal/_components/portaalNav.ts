// Eén bron voor de navigatie van het portaal: sidebar, onderbalk op telefoon en paginatitels.
// Het overzicht heeft geen eigen sidebar-item: je komt er via het logo bovenaan.

export interface NavItem {
  href: string
  label: string
  /** Korte naam voor de onderbalk op telefoon. */
  short?: string
  icon: string
  /** Paden die dit item actief maken (prefix). */
  match: string[]
  external?: boolean
  badge?: 'openOrders'
}

export interface NavSection {
  title?: string
  items: NavItem[]
}

const OVERZICHT: NavItem = { href: '/portaal/home', label: 'Overzicht', icon: 'fa-solid fa-house', match: ['/portaal/home'] }
const AGENDA: NavItem = { href: '/portaal/leiding/agenda', label: 'Agenda', icon: 'fa-solid fa-calendar-days', match: ['/portaal/leiding/agenda'] }
const ECHO: NavItem = { href: '/portaal/echos', label: 'Kriko Echo', short: 'Echo', icon: 'fa-solid fa-newspaper', match: ['/portaal/echos'] }
const DOCUMENTEN: NavItem = { href: '/portaal/documenten', label: 'Documenten', short: 'Docs', icon: 'fa-solid fa-folder-open', match: ['/portaal/documenten'] }
const LEIDING: NavItem = { href: '/portaal/leidingbeheer', label: 'Leiding & takken', short: 'Leiding', icon: 'fa-solid fa-users', match: ['/portaal/leidingbeheer'] }
const WEBSITE: NavItem = { href: '/?edit=true', label: 'Website bewerken', icon: 'fa-solid fa-pen-to-square', match: [] }
const BESTELLINGEN: NavItem = { href: '/portaal/webshop/bestellingen', label: 'Bestellingen', icon: 'fa-solid fa-receipt', match: ['/portaal/webshop/bestellingen'], badge: 'openOrders' }
const PRODUCTEN: NavItem = { href: '/portaal/webshop/artikelen', label: 'Producten', icon: 'fa-solid fa-shirt', match: ['/portaal/webshop/artikelen', '/portaal/webshop/stock'] }
const EVENEMENTEN: NavItem = { href: '/portaal/evenementen', label: 'Evenementen', icon: 'fa-solid fa-champagne-glasses', match: ['/portaal/evenementen'] }
const VERHUUR: NavItem = { href: '/portaal/verhuur', label: 'Verhuur', icon: 'fa-solid fa-house-flag', match: ['/portaal/verhuur'] }
const INSTELLINGEN: NavItem = { href: '/portaal/instellingen', label: 'Instellingen', icon: 'fa-solid fa-gear', match: ['/portaal/instellingen', '/portaal/webshop/instellingen'] }

export function navFor(role: string): NavSection[] {
  if (role === 'webshop') {
    return [{ items: [BESTELLINGEN, PRODUCTEN] }]
  }
  if (role === 'evenementen') {
    return [{ items: [EVENEMENTEN] }]
  }
  if (role === 'verhuur') {
    return [{ items: [VERHUUR] }]
  }
  if (role === 'groepsleiding' || role === 'admin') {
    return [
      { items: [AGENDA, ECHO, DOCUMENTEN] },
      { title: 'Groepsleiding', items: [LEIDING, WEBSITE, EVENEMENTEN, VERHUUR] },
      { title: 'Webshop', items: [BESTELLINGEN, PRODUCTEN] },
    ]
  }
  return [{ items: [AGENDA, ECHO, DOCUMENTEN] }]
}

/** Instellingen staat als tandwiel onderaan de sidebar (niet voor gewone leiding). */
export function settingsFor(role: string): NavItem | null {
  if (role === 'webshop') return INSTELLINGEN
  if (role === 'groepsleiding' || role === 'admin') return INSTELLINGEN
  return null
}

/** Vaste items in de onderbalk op telefoon; de rest staat onder "Meer". */
export function bottomNavFor(role: string): NavItem[] {
  if (role === 'webshop') return [BESTELLINGEN, PRODUCTEN, INSTELLINGEN]
  if (role === 'evenementen') return [EVENEMENTEN]
  if (role === 'verhuur') return [VERHUUR]
  return [OVERZICHT, AGENDA, ECHO, DOCUMENTEN]
}

/** Startpagina per rol (client-kant; zelfde regel als portalHomeFor in lib/auth.ts). */
export function homeFor(role: string): string {
  if (role === 'webshop') return '/portaal/webshop/bestellingen'
  if (role === 'evenementen') return '/portaal/evenementen'
  if (role === 'verhuur') return '/portaal/verhuur'
  return '/portaal/home'
}

export function isActive(item: NavItem, pathname: string): boolean {
  return item.match.some(m => pathname === m || pathname.startsWith(m + '/'))
}

export function pageTitle(pathname: string): string {
  if (pathname.startsWith('/portaal/home')) return 'Overzicht'
  if (pathname.startsWith('/portaal/leiding/agenda')) return 'Agenda'
  if (pathname.startsWith('/portaal/echos')) return 'Kriko Echo'
  if (pathname.startsWith('/portaal/documenten')) return 'Documenten'
  if (pathname.startsWith('/portaal/leidingbeheer')) return 'Leiding & takken'
  if (pathname.startsWith('/portaal/instellingen')) return 'Instellingen'
  if (pathname.startsWith('/portaal/webshop/instellingen')) return 'Instellingen'
  if (pathname.startsWith('/portaal/evenementen')) return 'Evenementen'
  if (pathname.startsWith('/portaal/verhuur')) return 'Verhuur'
  if (pathname.startsWith('/portaal/webshop/artikelen') || pathname.startsWith('/portaal/webshop/stock')) return 'Producten'
  if (pathname.startsWith('/portaal/webshop')) return 'Bestellingen'
  return 'Leidingsportaal'
}

export function roleLabel(role: string): string {
  if (role === 'webshop') return 'Webshop'
  if (role === 'evenementen') return 'Evenementen'
  if (role === 'verhuur') return 'Verhuur'
  if (role === 'groepsleiding' || role === 'admin') return 'Groepsleiding'
  return 'Leiding'
}
