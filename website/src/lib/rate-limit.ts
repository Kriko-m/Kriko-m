import { createHmac } from 'crypto'
import type { NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase'

// Eenvoudige rate limiting zonder externe dienst: een teller per tijdvenster in
// de Supabase-tabel `rate_limits`, opgehoogd via de SQL-functie `hit_rate_limit`
// (zie supabase/migrations/20261208_security.sql).
//
// Privacy: er wordt nooit een IP-adres bewaard, enkel een HMAC-hash ervan.
// Fail-open: bestaat de tabel/functie (nog) niet of faalt Supabase, dan laten we
// het verzoek door — een kapotte teller mag geen bestellingen blokkeren.

interface Limit {
  limit: number
  windowSeconds: number
}

interface RateLimitRule {
  perIp: Limit
  global: Limit
}

export const RATE_LIMITS = {
  // Een gewone ouder plaatst 1 (hooguit 2-3) bestellingen; 5 per kwartier per IP
  // laat ruimte voor een gedeeld netwerk (school, werk) zonder spam toe te laten.
  orders: { perIp: { limit: 5, windowSeconds: 15 * 60 }, global: { limit: 60, windowSeconds: 60 * 60 } },
  contact: { perIp: { limit: 3, windowSeconds: 15 * 60 }, global: { limit: 30, windowSeconds: 60 * 60 } },
  // Inschrijvingen voor evenementen: een gezin schrijft 1-2 keer in; vlak voor de deadline
  // kan het druk zijn, dus een ruimer globaal plafond.
  evenementen: { perIp: { limit: 6, windowSeconds: 15 * 60 }, global: { limit: 120, windowSeconds: 60 * 60 } },
  // Verhuuraanvragen: een groep vraagt 1 periode aan. Elke aanvraag zet een periode in optie
  // en stuurt 2 mails, dus krap per IP. Globaal ruim genoeg voor de drukte als er periodes openkomen.
  verhuur: { perIp: { limit: 3, windowSeconds: 60 * 60 }, global: { limit: 40, windowSeconds: 60 * 60 } },
  // "Mail me als het vrijkomt": enkel een mailadres, geen mail bij inschrijven.
  verhuurVolgen: { perIp: { limit: 10, windowSeconds: 60 * 60 }, global: { limit: 200, windowSeconds: 60 * 60 } },
} satisfies Record<string, RateLimitRule>

export type RateLimitBucket = keyof typeof RATE_LIMITS

function clientIp(req: NextRequest): string {
  // Op Vercel zet het platform deze headers zelf (niet door de client te vervalsen).
  const realIp = req.headers.get('x-real-ip')
  if (realIp) return realIp.trim()
  const forwarded = req.headers.get('x-forwarded-for')
  if (forwarded) return forwarded.split(',')[0].trim()
  return 'onbekend'
}

function hashKey(bucket: string, ip: string): string {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''
  const digest = createHmac('sha256', secret).update(`${bucket}:${ip}`).digest('hex').slice(0, 32)
  return `${bucket}:ip:${digest}`
}

async function hit(key: string, rule: Limit): Promise<boolean> {
  const { data, error } = await createAdminClient().rpc('hit_rate_limit', {
    p_key: key,
    p_window_seconds: rule.windowSeconds,
    p_limit: rule.limit,
  })
  if (error) throw error
  return data !== false
}

/** true = verzoek toegestaan, false = limiet bereikt. */
export async function checkRateLimit(req: NextRequest, bucket: RateLimitBucket): Promise<boolean> {
  const rule = RATE_LIMITS[bucket]
  try {
    // Eerst per IP; enkel toegestane verzoeken tellen mee voor het globale plafond,
    // zodat één spammer niet in z'n eentje de webshop voor iedereen kan blokkeren.
    const ipOk = await hit(hashKey(bucket, clientIp(req)), rule.perIp)
    if (!ipOk) return false
    return await hit(`${bucket}:global`, rule.global)
  } catch (err) {
    console.warn(`Rate limit (${bucket}) niet beschikbaar, verzoek doorgelaten:`, (err as { message?: string })?.message ?? err)
    return true
  }
}
