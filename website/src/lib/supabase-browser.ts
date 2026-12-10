import { createBrowserClient } from '@supabase/ssr'

// Browserclient: enkel voor Supabase Auth (inloggen/uitloggen). Alle data loopt
// server-side via de service role, de anon-sleutel heeft geen tabeltoegang nodig.
export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL ?? '',
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '',
    {
      cookieOptions: {
        maxAge: 60 * 60 * 24 * 365,
        sameSite: 'lax',
        path: '/',
      },
    }
  )
}
