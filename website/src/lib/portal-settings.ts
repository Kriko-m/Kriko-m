import { cache } from 'react'
import { createAdminClient } from '@/lib/supabase'
import { normalizeSettings } from '@/lib/db'
import type { Settings } from '@/lib/types'

// ALLEEN server-side gebruiken.
//
// De settings-rij bevat geheimen (ICS-tokens) en interne gegevens. Alles wat
// naar een client component gaat, moet via deze helper: hij geeft enkel de
// gevraagde velden terug, zodat er nooit "per ongeluk" een volledige rij in de
// HTML/RSC-payload belandt.

// Velden die (ook) in de JSONB-kolom portal_backgrounds bewaard worden door
// PATCH /api/admin/settings, voor het geval er geen echte kolom voor bestaat.
const PORTAL_BACKGROUND_FIELDS = new Set<string>([
  'home_title_leiding',
  'home_subtitle_leiding',
  'home_title_groepsleiding',
  'home_subtitle_groepsleiding',
  'portal_login_foto',
  'bank_iban',
  'bank_holder',
  'webshop_phone',
  'webshop_enable_customer_email',
  'webshop_enable_financial_email',
  'webshop_enable_team_email',
])

// De volledige rij, één keer per request: layout en pagina vragen vaak elk
// andere velden op, maar delen zo dezelfde databasevraag.
const readSettingsRow = cache(async (): Promise<Record<string, unknown> | null> => {
  const { data, error } = await createAdminClient().from('settings').select('*').eq('id', 1).single()
  if (error || !data) return null
  return data as Record<string, unknown>
})

export type SettingsField = Exclude<keyof Settings, 'leiding_ics_token' | 'groepsleiding_ics_token'>

/**
 * Leest de settings-rij en geeft ENKEL de gevraagde velden terug.
 * ICS-tokens kunnen hier bewust niet opgevraagd worden.
 */
export async function getSettingsFields<K extends SettingsField>(
  fields: readonly K[]
): Promise<Pick<Settings, K> | null> {
  try {
    const data = await readSettingsRow()
    if (!data) return null

    const raw = data as Record<string, unknown>
    const normalized = normalizeSettings(data) as Record<string, unknown>
    const pb = (raw.portal_backgrounds ?? {}) as Record<string, unknown>
    const isEmpty = (v: unknown) => v === undefined || v === null || v === ''

    const picked: Record<string, unknown> = {}
    for (const field of fields) {
      // Volgorde: echte kolom → portal_backgrounds → standaardwaarde uit normalizeSettings
      let value = raw[field]
      if (isEmpty(value) && PORTAL_BACKGROUND_FIELDS.has(field)) value = pb[field]
      if (isEmpty(value)) value = normalized[field]
      picked[field] = value ?? null
    }
    return picked as Pick<Settings, K>
  } catch (err) {
    console.error('getSettingsFields error:', err)
    return null
  }
}

// Velden die de webshop-beheerpagina's nodig hebben.
export const WEBSHOP_SETTINGS_FIELDS = [
  'bank_iban',
  'bank_holder',
  'webshop_email',
  'webshop_phone',
  'webshop_financial_email',
  'webshop_enable_customer_email',
  'webshop_enable_financial_email',
  'webshop_enable_team_email',
] as const satisfies readonly SettingsField[]
