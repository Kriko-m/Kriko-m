import { createCipheriv, createDecipheriv, randomBytes } from 'crypto'
import { createAdminClient } from '@/lib/supabase'

// ALLEEN server-side.
//
// De 5 gedeelde portaalaccounts (leiding / groepsleiding / webshop / evenementen / verhuur) hebben elk
// één wachtwoord dat groepsleiding moet kunnen BEKIJKEN en wijzigen. Supabase
// Auth bewaart enkel een hash, dus houden we daarnaast een versleutelde kopie bij:
//
// - AES-256-GCM, sleutel in de omgevingsvariabele PORTAL_PASSWORD_KEY
//   (32 bytes, base64) — staat dus NIET in de database.
// - Opslag in de tabel public.portal_account_secrets: RLS aan, geen policies,
//   enkel de service role kan erbij (zie supabase/migrations/20261208_security.sql).
// - De rol wordt als "associated data" meegegeven, zodat een versleuteld
//   wachtwoord niet naar een andere rol gekopieerd kan worden.
// - Ontsleutelen gebeurt enkel op expliciete vraag van groepsleiding
//   (POST /api/admin/accounts/password).

export const PORTAL_ACCOUNT_ROLES = ['leiding', 'groepsleiding', 'webshop', 'evenementen', 'verhuur'] as const
export type PortalAccountRole = (typeof PORTAL_ACCOUNT_ROLES)[number]

export function isPortalAccountRole(value: unknown): value is PortalAccountRole {
  return typeof value === 'string' && (PORTAL_ACCOUNT_ROLES as readonly string[]).includes(value)
}

const TABLE = 'portal_account_secrets'
const VERSION = 'v1'

export class PasswordStoreError extends Error {}

function getKey(): Buffer {
  const raw = process.env.PORTAL_PASSWORD_KEY
  if (!raw) {
    throw new PasswordStoreError('PORTAL_PASSWORD_KEY ontbreekt (Vercel → Settings → Environment Variables en .env.local).')
  }
  const key = Buffer.from(raw, 'base64')
  if (key.length !== 32) {
    throw new PasswordStoreError('PORTAL_PASSWORD_KEY moet 32 bytes zijn, base64-gecodeerd.')
  }
  return key
}

export function isPasswordStoreConfigured(): boolean {
  try {
    getKey()
    return true
  } catch {
    return false
  }
}

function encrypt(plain: string, role: PortalAccountRole): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', getKey(), iv)
  cipher.setAAD(Buffer.from(`portal-account:${role}`))
  const ciphertext = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return [VERSION, iv.toString('base64'), tag.toString('base64'), ciphertext.toString('base64')].join('.')
}

function decrypt(blob: string, role: PortalAccountRole): string {
  const [version, ivB64, tagB64, ctB64] = blob.split('.')
  if (version !== VERSION || !ivB64 || !tagB64 || !ctB64) {
    throw new PasswordStoreError('Onbekend formaat van het bewaarde wachtwoord.')
  }
  const decipher = createDecipheriv('aes-256-gcm', getKey(), Buffer.from(ivB64, 'base64'))
  decipher.setAAD(Buffer.from(`portal-account:${role}`))
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'))
  try {
    return Buffer.concat([decipher.update(Buffer.from(ctB64, 'base64')), decipher.final()]).toString('utf8')
  } catch {
    throw new PasswordStoreError('Wachtwoord kon niet ontsleuteld worden (andere PORTAL_PASSWORD_KEY?).')
  }
}

/** Bewaart (versleuteld) het wachtwoord van een portaalaccount. */
export async function storePortalPassword(role: PortalAccountRole, password: string): Promise<void> {
  const password_enc = encrypt(password, role)
  const { error } = await createAdminClient()
    .from(TABLE)
    .upsert({ role, password_enc, updated_at: new Date().toISOString() }, { onConflict: 'role' })
  if (error) throw new PasswordStoreError(`Opslaan versleuteld wachtwoord mislukt: ${error.message}`)
}

/** Ontsleuteld wachtwoord, of null als er (nog) geen bewaard is. */
export async function readPortalPassword(role: PortalAccountRole): Promise<string | null> {
  const { data, error } = await createAdminClient()
    .from(TABLE)
    .select('password_enc')
    .eq('role', role)
    .maybeSingle()
  if (error) throw new PasswordStoreError(`Lezen versleuteld wachtwoord mislukt: ${error.message}`)
  if (!data?.password_enc) return null
  return decrypt(data.password_enc as string, role)
}

/** Voor welke rollen is er een versleuteld wachtwoord bewaard? */
export async function storedPasswordRoles(): Promise<Set<PortalAccountRole>> {
  const { data, error } = await createAdminClient().from(TABLE).select('role')
  if (error) throw new PasswordStoreError(`Tabel ${TABLE} niet bereikbaar: ${error.message}`)
  return new Set((data ?? []).map(r => r.role).filter(isPortalAccountRole))
}
