import type { Settings } from './types'

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://www.kriko-m.be'

// "Straat 1, 9100 Gemeente" → schema.org PostalAddress
function postalAddress(address: string) {
  const [street, rest = ''] = address.split(',').map(p => p.trim())
  const m = rest.match(/^(\d{4})\s+(.+)$/)
  return {
    '@type': 'PostalAddress',
    streetAddress: street,
    ...(m ? { postalCode: m[1], addressLocality: m[2] } : rest ? { addressLocality: rest } : {}),
    addressCountry: 'BE',
  }
}

/** Gestructureerde gegevens voor zoekmachines; feiten komen uit settings. */
export function organisationJsonLd(settings: Partial<Settings> | null) {
  const sameAs = [settings?.facebook_url, settings?.instagram_url].filter((u): u is string => Boolean(u))
  return {
    '@context': 'https://schema.org',
    '@type': 'SportsClub',
    name: 'Scouts Kriko-M vzw',
    alternateName: 'Kriko-M',
    url: SITE_URL,
    logo: `${SITE_URL}/images/logo-finaal.png`,
    image: `${SITE_URL}/images/logo-finaal.png`,
    description: 'Scouts Kriko-M uit Sint-Niklaas — jeugdbeweging voor kapoenen, welpen, jonggivers en givers.',
    contactPoint: {
      '@type': 'ContactPoint',
      contactType: 'Algemene inlichtingen',
      url: `${SITE_URL}/contact`,
    },
    ...(settings?.kbo_number ? { taxID: settings.kbo_number } : {}),
    ...(settings?.contact_address ? { address: postalAddress(settings.contact_address) } : {}),
    ...(sameAs.length ? { sameAs } : {}),
  }
}
