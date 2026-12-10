import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase'
import { requireWebshop } from '@/lib/auth'
import { revalidateTag } from 'next/cache'
import { PORTAAL_TAKKEN } from '@/lib/constants'
import { removeReplacedFiles } from '@/lib/storage-cleanup'

// Welke publieke tak-velden de website-content-editor mag aanpassen.
const TAK_EDITABLE_FIELDS = ['email', 'whatsapp_url', 'description', 'uniform', 'photo'] as const

export async function PATCH(req: NextRequest) {
  // Webshop role can edit webshop settings; Groepsleiding can edit all settings
  const webshopUser = await requireWebshop()
  if (!webshopUser) return NextResponse.json({ error: 'Geen toegang' }, { status: 403 })

  const isGroepsleiding = webshopUser.app_metadata?.role === 'admin' || webshopUser.app_metadata?.role === 'groepsleiding'

  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'Ongeldig verzoek' }, { status: 400 })
  }
  const admin = createAdminClient()

  // 1. Fetch current settings (including portal_backgrounds JSONB)
  const { data: currentSettings, error: fetchError } = await admin
    .from('settings')
    .select('*')
    .eq('id', 1)
    .single()

  if (fetchError) {
    return NextResponse.json({ error: fetchError.message }, { status: 500 })
  }

  const pb: Record<string, unknown> = { ...(currentSettings?.portal_backgrounds ?? {}) }

  const PORTAL_FIELDS = [
    'home_title_leiding',
    'home_subtitle_leiding',
    'home_title_groepsleiding',
    'home_subtitle_groepsleiding',
    'portal_login_foto',
  ]

  const WEBSHOP_BOOLEAN_FIELDS = [
    'webshop_enable_customer_email',
    'webshop_enable_financial_email',
    'webshop_enable_team_email',
  ]

  let pbChanged = false
  if (isGroepsleiding) {
    for (const field of PORTAL_FIELDS) {
      if (field in body) {
        pb[field] = String(body[field]).slice(0, 1000)
        pbChanged = true
      }
    }
    if ('bank_iban' in body) {
      pb.bank_iban = String(body.bank_iban).slice(0, 50)
      pbChanged = true
    }
    if ('bank_holder' in body) {
      pb.bank_holder = String(body.bank_holder).slice(0, 150)
      pbChanged = true
    }
  }

  for (const field of WEBSHOP_BOOLEAN_FIELDS) {
    if (field in body) {
      pb[field] = Boolean(body[field])
      pbChanged = true
    }
  }

  if ('webshop_phone' in body) {
    pb.webshop_phone = String(body.webshop_phone).slice(0, 100)
    pbChanged = true
  }

  const update: Record<string, unknown> = {}
  if (pbChanged) {
    update.portal_backgrounds = pb
  }

  const STANDARD_SQL_FIELDS = [
    'scouts_year',
    'bank_iban',
    'bank_bic',
    'bank_holder',
    'contact_email',
    'webshop_email',
    'webshop_phone',
    'webshop_financial_email',
    'reg_fee_first',
    'reg_fee_extra',
    'home_leiding_foto',
    'home_title',
    'home_subtitle',
    // Website-gegevens (groepsleiding), zie supabase/migrations/20261208_content.sql
    'contact_address',
    'facebook_url',
    'instagram_url',
    'kampas_url',
    'verhuur_email',
    'groepsadmin_inschrijf_url',
    'kbo_number',
  ]

  for (const key of STANDARD_SQL_FIELDS) {
    if (key in body) {
      // If not groepsleiding, only allow webshop email and phone fields
      if (!isGroepsleiding && key !== 'webshop_email' && key !== 'webshop_phone' && key !== 'webshop_financial_email') {
        continue
      }
      if (key === 'reg_fee_first' || key === 'reg_fee_extra') {
        update[key] = Number(body[key]) || 0
      } else {
        update[key] = String(body[key]).slice(0, 1000)
      }
    }
  }

  // Takken-content (publieke takpagina's + groepsleiding): veilige per-tak merge op de
  // bestaande JSONB zodat we nooit andere takken/velden overschrijven.
  // Takken (alle leiding, publieke teksten, foto's): enkel groepsleiding.
  if (body.takken !== undefined && !isGroepsleiding) {
    return NextResponse.json({ error: 'Enkel groepsleiding mag de takken en leiding aanpassen.' }, { status: 403 })
  }

  if (body.takken && typeof body.takken === 'object') {
    const merged: Record<string, Record<string, unknown>> = { ...(currentSettings?.takken ?? {}) }

    for (const [tak, incoming] of Object.entries(body.takken as Record<string, unknown>)) {
      if (!(PORTAAL_TAKKEN as readonly string[]).includes(tak)) continue
      if (!incoming || typeof incoming !== 'object') continue
      const src = incoming as Record<string, unknown>
      const target = { ...(merged[tak] ?? {}) }

      for (const field of TAK_EDITABLE_FIELDS) {
        if (field in src) target[field] = String(src[field] ?? '').slice(0, 2000)
      }

      if (Array.isArray(src.leaders)) {
        target.leaders = (src.leaders as unknown[])
          .filter(l => l && typeof l === 'object')
          .map(l => {
            const leaderObj = l as Record<string, unknown>
            return {
              id: String(leaderObj.id || Math.random().toString(36).substring(2, 9)),
              name: String(leaderObj.name ?? '').slice(0, 120),
              totem: String(leaderObj.totem ?? '').slice(0, 200),
              role: String(leaderObj.role ?? '').slice(0, 120),
              phone: String(leaderObj.phone ?? '').slice(0, 60),
              is_groepsleiding: Boolean(leaderObj.is_groepsleiding),
            }
          })
          .filter(l => l.name)
      }

      merged[tak] = target
    }

    // Auto-synchroniseer alle leiding die 'is_groepsleiding: true' heeft naar merged.groepsleiding.leaders
    const allGroepsleidingLeaders: Array<{ id: string; name: string; totem: string; role: string; phone: string; is_groepsleiding: boolean }> = []
    
    // 1. Directe groepsleiding leiding (die enkel in groepsleiding staat)
    const directGrl = merged.groepsleiding?.leaders
    if (Array.isArray(directGrl)) {
      for (const dl of directGrl) {
        if (dl && typeof dl === 'object' && dl.name) {
          allGroepsleidingLeaders.push({
            id: dl.id || Math.random().toString(36).substring(2, 9),
            name: dl.name,
            totem: dl.totem || '',
            role: dl.role || 'Groepsleiding',
            phone: dl.phone || '',
            is_groepsleiding: true,
          })
        }
      }
    }

    // 2. Leiding uit takken en opslag die is_groepsleiding hebben aangevinkt
    const takKeys = ['kapoenen', 'welpen', 'jonggivers', 'givers', 'opslag']
    for (const key of takKeys) {
      const branchLeaders = merged[key]?.leaders
      if (Array.isArray(branchLeaders)) {
        for (const bl of branchLeaders) {
          if (bl && typeof bl === 'object' && bl.is_groepsleiding && bl.name) {
            // Voorkom dubbele vermeldingen
            const existingIdx = allGroepsleidingLeaders.findIndex(item => item.name.toLowerCase().trim() === bl.name.toLowerCase().trim())
            if (existingIdx === -1) {
              allGroepsleidingLeaders.push({
                id: bl.id || Math.random().toString(36).substring(2, 9),
                name: bl.name,
                totem: bl.totem || '',
                role: bl.role || 'Groepsleiding',
                phone: bl.phone || '',
                is_groepsleiding: true,
              })
            } else {
              // Update gegevens van bestaande groepsleiding indien gewijzigd in tak
              allGroepsleidingLeaders[existingIdx] = {
                ...allGroepsleidingLeaders[existingIdx],
                name: bl.name,
                totem: bl.totem || allGroepsleidingLeaders[existingIdx].totem,
                phone: bl.phone || allGroepsleidingLeaders[existingIdx].phone,
                role: bl.role || allGroepsleidingLeaders[existingIdx].role,
              }
            }
          }
        }
      }
    }

    merged.groepsleiding = {
      ...(merged.groepsleiding ?? {}),
      leaders: allGroepsleidingLeaders,
    }

    update.takken = merged
  }

  if (Object.keys(update).length === 0) {
    return NextResponse.json({ error: 'Geen geldige velden' }, { status: 400 })
  }

  let { data, error } = await admin.from('settings').update(update).eq('id', 1).select().single()
  
  // Als de database-tabel een specifieke kolom mist (bijv. webshop_email als de migratie nog niet uitgevoerd is),
  // vangen we de fout op, verwijderen de ontbrekende kolom uit 'update' en proberen opnieuw.
  while (error && error.message.includes("Could not find the '")) {
    const match = error.message.match(/Could not find the '([^']+)' column/)
    if (match && match[1] && match[1] in update) {
      delete update[match[1]]
      if (Object.keys(update).length === 0) break
      const retry = await admin.from('settings').update(update).eq('id', 1).select().single()
      data = retry.data
      error = retry.error
    } else {
      break
    }
  }

  if (error || !data) return NextResponse.json({ error: error?.message ?? 'Opslaan mislukt' }, { status: 500 })

  revalidateTag('settings', 'max')

  // Pas NA het opslaan: vervangen foto's opruimen (enkel eigen bestanden die
  // nergens meer gebruikt worden).
  const oldPb = (currentSettings?.portal_backgrounds ?? {}) as Record<string, unknown>
  const oldTakken = (currentSettings?.takken ?? {}) as Record<string, { photo?: unknown }>
  const newTakken = (data.takken ?? {}) as Record<string, { photo?: unknown }>
  const replaced: unknown[] = []
  if ('home_leiding_foto' in update && currentSettings?.home_leiding_foto !== data.home_leiding_foto) {
    replaced.push(currentSettings?.home_leiding_foto)
  }
  // Login-foto staat (na 20261209_opkuis.sql) in een echte kolom, daarvoor in portal_backgrounds.
  const oldLoginFoto = currentSettings?.portal_login_foto || oldPb.portal_login_foto
  const newLoginFoto = data.portal_login_foto || (data.portal_backgrounds ?? {}).portal_login_foto
  if (oldLoginFoto && oldLoginFoto !== newLoginFoto) {
    replaced.push(oldLoginFoto)
  }
  if ('takken' in update) {
    for (const [tak, cfg] of Object.entries(oldTakken)) {
      if (cfg?.photo && cfg.photo !== newTakken[tak]?.photo) replaced.push(cfg.photo)
    }
  }
  if (replaced.length > 0) await removeReplacedFiles(replaced)

  // Bewust geen volledige rij terugsturen (die bevat o.a. de ICS-tokens).
  return NextResponse.json({ ok: true })
}

export async function POST(req: NextRequest) {
  return PATCH(req)
}
