import { createServerClient } from '@supabase/ssr'
import { createClient as createSupabaseClient, SupabaseClient } from '@supabase/supabase-js'
import { cookies } from 'next/headers'

// Server-side Supabase clients. De browserclient staat in '@/lib/supabase-browser'.

function requireEnv(name: string, value: string | undefined): string {
  if (!value) {
    throw new Error(`Omgevingsvariabele ${name} ontbreekt (zie .env.local / Vercel → Settings → Environment Variables).`)
  }
  return value
}

// NEXT_PUBLIC_* moeten letterlijk uitgeschreven worden zodat Next ze kan inlinen.
const supabaseUrl = () => requireEnv('NEXT_PUBLIC_SUPABASE_URL', process.env.NEXT_PUBLIC_SUPABASE_URL)
const supabaseAnonKey = () => requireEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)

// Server-side Supabase client met de sessie van de bezoeker (Server Components & API routes).
// Enkel gebruiken voor auth (getUser); data loopt via createAdminClient().
export async function createServerSupabaseClient() {
  const cookieStore = await cookies()
  return createServerClient(supabaseUrl(), supabaseAnonKey(), {
    cookies: {
      getAll() {
        return cookieStore.getAll()
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          )
        } catch {
          // Server Component — cookies kunnen niet gezet worden, is ok
        }
      },
    },
  })
}

let _adminClient: SupabaseClient | null = null

// Admin client met service role (alleen server-side, nooit naar de client sturen).
// Valt NOOIT terug op de anon-sleutel: zonder service role key is dat een
// configuratiefout die luid moet falen in plaats van stil half te werken.
export function createAdminClient(): SupabaseClient {
  if (_adminClient) return _adminClient
  const url = supabaseUrl()
  const key = requireEnv('SUPABASE_SERVICE_ROLE_KEY', process.env.SUPABASE_SERVICE_ROLE_KEY)
  _adminClient = createSupabaseClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  return _adminClient
}
