// Eén bron voor de navigatie van het portaal: sidebar, onderbalk op telefoon en paginatitels.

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
const DOCUMENTEN: NavItem = { href: '/portaal/algemene-info', label: 'Documenten', short: 'Docs', icon: 'fa-solid fa-folder-open', match: ['/portaal/algemene-info'] }
const LEIDING: NavItem = { href: '/portaal/leidingbeheer', label: 'Leiding & takken', short: 'Leiding', icon: 'fa-solid fa-users', match: ['/portaal/leidingbeheer'] }
const WEBSITE: NavItem = { href: '/?edit=true', label: 'Website bewerken', icon: 'fa-solid fa-pen-to-square', match: [], external: true }
const BESTELLINGEN: NavItem = { href: '/portaal/webshop/bestellingen', label: 'Bestellingen', icon: 'fa-solid fa-receipt', match: ['/portaal/webshop/bestellingen'], badge: 'openOrders' }
const PRODUCTEN: NavItem = { href: '/portaal/webshop/artikelen', label: 'Producten', icon: 'fa-solid fa-shirt', match: ['/portaal/webshop/artikelen', '/portaal/webshop/stock'] }
const INSTELLINGEN_GL: NavItem = { href: '/portaal/instellingen', label: 'Instellingen', icon: 'fa-solid fa-gear', match: ['/portaal/instellingen', '/portaal/webshop/instellingen'] }
const INSTELLINGEN_WEBSHOP: NavItem = { href: '/portaal/webshop/instellingen', label: 'Instellingen', icon: 'fa-solid fa-gear', match: ['/portaal/webshop/instellingen'] }

export function navFor(role: string): NavSection[] {
  if (role === 'webshop') {
    return [{ items: [BESTELLINGEN, PRODUCTEN] }, { items: [INSTELLINGEN_WEBSHOP] }]
  }
  if (role === 'groepsleiding' || role === 'admin') {
    return [
      { items: [OVERZICHT, AGENDA, ECHO, DOCUMENTEN] },
      { title: 'Groepsleiding', items: [LEIDING, WEBSITE] },
      { title: 'Webshop', items: [BESTELLINGEN, PRODUCTEN] },
      { items: [INSTELLINGEN_GL] },
    ]
  }
  return [{ items: [OVERZICHT, AGENDA, ECHO, DOCUMENTEN] }]
}

/** Vaste items in de onderbalk op telefoon; de rest staat onder "Meer". */
export function bottomNavFor(role: string): NavItem[] {
  if (role === 'webshop') return [BESTELLINGEN, PRODUCTEN, INSTELLINGEN_WEBSHOP]
  return [OVERZICHT, AGENDA, ECHO, DOCUMENTEN]
}

export function isActive(item: NavItem, pathname: string): boolean {
  return item.match.some(m => pathname === m || pathname.startsWith(m + '/'))
}

export function pageTitle(pathname: string): string {
  if (pathname.startsWith('/portaal/home')) return 'Overzicht'
  if (pathname.startsWith('/portaal/leiding/agenda')) return 'Agenda'
  if (pathname.startsWith('/portaal/echos')) return 'Kriko Echo'
  if (pathname.startsWith('/portaal/algemene-info')) return 'Documenten'
  if (pathname.startsWith('/portaal/leidingbeheer')) return 'Leiding & takken'
  if (pathname.startsWith('/portaal/instellingen')) return 'Instellingen'
  if (pathname.startsWith('/portaal/webshop/instellingen')) return 'Instellingen'
  if (pathname.startsWith('/portaal/webshop/artikelen') || pathname.startsWith('/portaal/webshop/stock')) return 'Producten'
  if (pathname.startsWith('/portaal/webshop')) return 'Bestellingen'
  return 'Leidingsportaal'
}

export function roleLabel(role: string): string {
  if (role === 'webshop') return 'Webshop'
  if (role === 'groepsleiding' || role === 'admin') return 'Groepsleiding'
  return 'Leiding'
}
