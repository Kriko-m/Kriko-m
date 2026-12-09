import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

// Next 16: 'middleware' heet nu 'proxy' (zie node_modules/next/dist/docs/01-app/01-getting-started/16-proxy.md).
// Ververst enkel de Supabase-sessiecookie; autorisatie gebeurt in de pagina's/API's zelf.
export async function proxy(request: NextRequest) {
  let supabaseResponse = NextResponse.next({
    request,
  })

  // Skip Supabase Auth handshake for public traffic without auth cookies
  const pathname = request.nextUrl.pathname
  const hasAuthCookie = request.cookies.getAll().some(c => c.name.includes('-auth-token'))
  const isProtectedPath = pathname.startsWith('/portaal') || pathname.startsWith('/api/admin')

  // If this is a public request and no auth token cookie exists, return immediately (0ms CPU)
  if (!hasAuthCookie && !isProtectedPath) {
    return supabaseResponse
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!supabaseUrl || !supabaseAnonKey) return supabaseResponse

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll()
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
        supabaseResponse = NextResponse.next({
          request,
        })
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, {
            ...options,
            maxAge: options?.maxAge ?? 60 * 60 * 24 * 365, // 1 jaar persistentie
            sameSite: 'lax',
            path: '/',
          })
        )
      },
    },
  })

  // IMPORTANT: Avoid writing any logic between createServerClient and
  // supabase.auth.getUser().
  await supabase.auth.getUser()

  return supabaseResponse
}

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - images, icons, robots, sitemap, manifest
     */
    '/((?!_next/static|_next/image|favicon.ico|images/|icons/|robots.txt|sitemap.xml|manifest.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}
