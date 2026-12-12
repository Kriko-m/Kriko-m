import { unstable_cache } from 'next/cache'
import { createAdminClient } from './supabase'
import { fetchOpenRegistrationLinks } from './evenementen-db'
import { todayInBrussels } from './evenementen'

/* eslint-disable @typescript-eslint/no-explicit-any */
export function normalizeSettings(data: any): any {
  if (!data) return data
  const pb = data.portal_backgrounds ?? {}
  return {
    ...data,
    bank_iban: data.bank_iban || pb.bank_iban || '',
    bank_holder: data.bank_holder || pb.bank_holder || '',
    webshop_phone: data.webshop_phone ?? pb.webshop_phone ?? '',
    home_title_leiding: data.home_title_leiding ?? null,
    home_subtitle_leiding: data.home_subtitle_leiding ?? null,
    home_title_groepsleiding: data.home_title_groepsleiding ?? null,
    home_subtitle_groepsleiding: data.home_subtitle_groepsleiding ?? null,
    portal_login_foto: data.portal_login_foto ?? null,
    webshop_enable_customer_email: data.webshop_enable_customer_email ?? true,
    webshop_enable_financial_email: data.webshop_enable_financial_email ?? true,
    webshop_enable_team_email: data.webshop_enable_team_email ?? true,
  }
}

// Zonder Supabase-sleutels (bv. een lokale build zonder .env.local) geven de publieke
// lezers gewoon leeg terug. Met sleutels gooien ze bij een fout: dan bewaart Next de
// laatste goede versie van de pagina, in plaats van 24 u een lege pagina te cachen.
function supabaseConfigured(): boolean {
  return Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
}

export const getSettings = unstable_cache(
  async () => {
    if (!supabaseConfigured()) return null
    const supabase = createAdminClient()
    const { data, error } = await supabase.from('settings').select('*').single()
    if (error) throw new Error(`getSettings: ${error.message}`)
    return normalizeSettings(data)
  },
  ['settings-cache'],
  { revalidate: 86400, tags: ['settings'] }
)

// Actief werkjaar = settings.scouts_year. Direct (ongecachet) gelezen omdat dit
// bij schrijfacties gebruikt wordt om nieuwe records te taggen.
export async function getActiveWerkjaar(): Promise<string> {
  try {
    const supabase = createAdminClient()
    const { data } = await supabase.from('settings').select('scouts_year').eq('id', 1).single()
    return data?.scouts_year ?? ''
  } catch (err) {
    console.error('getActiveWerkjaar exception:', err)
    return ''
  }
}

// Alle kalender-events (oudercalender + interne leiding-events). Voor portaal /
// leiding-views en de private ICS-feed.
export const getAllCalendarEvents = unstable_cache(
  async () => {
    try {
      const supabase = createAdminClient()
      const { data } = await supabase
        .from('calendar')
        .select('*')
        .order('date', { ascending: true })
      return data ?? []
    } catch (err) {
      console.error('getAllCalendarEvents exception:', err)
      return []
    }
  },
  ['calendar-all-cache'],
  { revalidate: 86400, tags: ['calendar'] }
)

// Enkel publieke events (audience bevat 'groep') — de oudercalender. Voor de
// publieke site en de publieke ICS-feed. Events met een open inschrijfformulier
// krijgen registration_links (knop "Inschrijven" naar /evenementen/<slug>).
export const getPublicCalendarEvents = unstable_cache(
  async () => {
    try {
      const supabase = createAdminClient()
      const [{ data }, links] = await Promise.all([
        supabase
          .from('calendar')
          .select('*')
          .contains('audience', ['groep'])
          .order('date', { ascending: true }),
        fetchOpenRegistrationLinks(),
      ])
      const today = todayInBrussels()
      const byEvent = new Map<string, { slug: string; title: string }[]>()
      for (const l of links) {
        if (l.closes_on && l.closes_on < today) continue
        const list = byEvent.get(l.calendar_id) ?? []
        list.push({ slug: l.slug, title: l.title })
        byEvent.set(l.calendar_id, list)
      }
      return (data ?? []).map(ev => (byEvent.has(ev.id) ? { ...ev, registration_links: byEvent.get(ev.id) } : ev))
    } catch (err) {
      console.error('getPublicCalendarEvents exception:', err)
      return []
    }
  },
  ['calendar-public-cache'],
  { revalidate: 86400, tags: ['calendar', 'event-forms'] }
)

// Geheim token voor de private leiding-ICS-feed (ongecachet — beveiligingswaarde).
export async function getLeidingIcsToken(): Promise<string> {
  try {
    const supabase = createAdminClient()
    const { data } = await supabase.from('settings').select('leiding_ics_token').eq('id', 1).single()
    return data?.leiding_ics_token ?? ''
  } catch (err) {
    console.error('getLeidingIcsToken exception:', err)
    return ''
  }
}

// Geheim token voor de private groepsleiding-ICS-feed (ongecachet — beveiligingswaarde).
export async function getGroepsleidingIcsToken(): Promise<string> {
  try {
    const supabase = createAdminClient()
    const { data } = await supabase.from('settings').select('groepsleiding_ics_token').eq('id', 1).single()
    return data?.groepsleiding_ics_token ?? ''
  } catch (err) {
    console.error('getGroepsleidingIcsToken exception:', err)
    return ''
  }
}

export const getEchos = unstable_cache(
  async () => {
    try {
      const supabase = createAdminClient()
      const { data } = await supabase
        .from('echos')
        .select('*')
        .eq('approved', true)
        .order('year', { ascending: false })
        .order('month', { ascending: false })
      return data ?? []
    } catch (err) {
      console.error('getEchos exception:', err)
      return []
    }
  },
  ['echos-cache'],
  { revalidate: 86400, tags: ['echos'] }
)

export const getShopProducts = unstable_cache(
  async () => {
    try {
      const supabase = createAdminClient()
      const { data } = await supabase
        .from('shop_products')
        .select('*')
        .eq('active', true)
        .order('sort_order', { ascending: true })
      return data ?? []
    } catch (err) {
      console.error('getShopProducts exception:', err)
      return []
    }
  },
  ['shop-products-cache-v2'],
  { revalidate: 86400, tags: ['shop-products'] }
)

export const getSiteContent = unstable_cache(
  async () => {
    if (!supabaseConfigured()) return {}
    const supabase = createAdminClient()
    const { data, error } = await supabase.from('site_content').select('key, title, content, image_url')
    if (error) throw new Error(`getSiteContent: ${error.message}`)
    // NULL = niet aangepast (de standaardtekst uit de code geldt); '' = bewust leeg gemaakt.
    const contentMap: Record<string, { title?: string; content?: string; image_url?: string }> = {}
    for (const row of data ?? []) {
      const item: { title?: string; content?: string; image_url?: string } = {}
      if (row.title !== null) item.title = row.title
      if (row.content !== null) item.content = row.content
      if (row.image_url !== null) item.image_url = row.image_url
      contentMap[row.key] = item
    }
    return contentMap
  },
  ['site-content-cache'],
  { revalidate: 86400, tags: ['site-content'] }
)


