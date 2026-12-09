import { createAdminClient } from '@/lib/supabase'

// Opruimen van vervangen foto's in Supabase Storage.
//
// Regels (zie review §2/§3):
// 1. Nooit bij het uploaden zelf: pas NADAT de nieuwe waarde opgeslagen is
//    (anders laat "Annuleren" een kapotte foto achter).
// 2. Enkel bestanden die de site zelf geüpload heeft: juiste bucket + bekend
//    bestandsnaam-prefix van /api/admin/upload. Willekeurige URL's of paden
//    worden genegeerd.
// 3. Enkel als het bestand nergens anders meer gebruikt wordt (settings,
//    site_content, shop_products, calendar).

const OWNED_BUCKET = 'kamp-fotos'
const OWNED_PREFIXES = [
  'tak-leiding-',
  'home-leiding-foto-',
  'portal-login-foto-',
  'shop-product-',
  'site-',
]
const SAFE_FILENAME = /^[A-Za-z0-9._-]{4,200}$/

/** Bestandsnaam binnen de eigen bucket, of null als de URL niet van de site zelf is. */
export function ownedStorageFilename(url: unknown): string | null {
  if (typeof url !== 'string' || !url) return null
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL
  if (!base) return null
  const prefix = `${base.replace(/\/+$/, '')}/storage/v1/object/public/${OWNED_BUCKET}/`
  const clean = url.split('?')[0].split('#')[0]
  if (!clean.startsWith(prefix)) return null
  const filename = decodeURIComponent(clean.slice(prefix.length))
  if (!SAFE_FILENAME.test(filename) || filename.includes('..')) return null
  if (!OWNED_PREFIXES.some(p => filename.startsWith(p))) return null
  return filename
}

async function isStillReferenced(filename: string): Promise<boolean> {
  const admin = createAdminClient()
  const pattern = `%${filename}%`
  const [settingsRes, contentRes, productsRes, bannerRes, docRes] = await Promise.all([
    admin.from('settings').select('*').eq('id', 1).maybeSingle(),
    admin.from('site_content').select('key', { count: 'exact', head: true }).like('image_url', pattern),
    admin.from('shop_products').select('id', { count: 'exact', head: true }).like('image', pattern),
    admin.from('calendar').select('id', { count: 'exact', head: true }).like('banner_image', pattern),
    admin.from('calendar').select('id', { count: 'exact', head: true }).like('document_url', pattern),
  ])

  // Bij twijfel (een query faalt) NIET verwijderen.
  if (settingsRes.error || contentRes.error || productsRes.error || bannerRes.error || docRes.error) return true

  if (settingsRes.data && JSON.stringify(settingsRes.data).includes(filename)) return true
  return Boolean(contentRes.count || productsRes.count || bannerRes.count || docRes.count)
}

/**
 * Verwijdert vervangen foto's die van de site zelf zijn en nergens meer gebruikt
 * worden. Aanroepen NA een geslaagde opslag. Faalt nooit (logt enkel).
 */
export async function removeReplacedFiles(urls: unknown[]): Promise<void> {
  const filenames = Array.from(new Set(urls.map(ownedStorageFilename).filter((f): f is string => Boolean(f))))
  for (const filename of filenames) {
    try {
      if (await isStillReferenced(filename)) continue
      const { error } = await createAdminClient().storage.from(OWNED_BUCKET).remove([filename])
      if (error) console.error('Opruimen oud bestand mislukt:', filename, error.message)
    } catch (err) {
      console.error('Opruimen oud bestand mislukt:', filename, err)
    }
  }
}
