import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase'
import { checkRateLimit } from '@/lib/rate-limit'
import { LIMITS, isValidEmail } from '@/lib/verhuur'

// "Mail me als deze periode vrijkomt". Enkel een mailadres, enkel voor periodes in
// optie. Geen bevestigingsmail: je krijgt hoogstens één mail, en het adres wordt
// gewist zodra die verstuurd is of de periode bezet wordt.
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null)
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: 'Ongeldig verzoek.' }, { status: 400 })
    }
    if (typeof body.kriko_hp_verify === 'string' && body.kriko_hp_verify.trim() !== '') {
      return NextResponse.json({ error: 'Ongeldig verzoek.' }, { status: 400 })
    }

    const periodId = typeof body.period_id === 'string' ? body.period_id.slice(0, 80) : ''
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase().slice(0, LIMITS.email) : ''
    if (!isValidEmail(email)) return NextResponse.json({ error: 'Vul een geldig e-mailadres in.' }, { status: 400 })

    const admin = createAdminClient()
    const { data: period } = await admin.from('rental_periods').select('id, status').eq('id', periodId).maybeSingle()
    if (!period) return NextResponse.json({ error: 'Deze periode bestaat niet (meer).' }, { status: 404 })
    if (period.status === 'te_huur') {
      return NextResponse.json({ error: 'Deze periode is intussen weer vrij. Herlaad de pagina om ze aan te vragen.' }, { status: 409 })
    }
    if (period.status !== 'in_optie') {
      return NextResponse.json({ error: 'Deze periode is definitief verhuurd.' }, { status: 409 })
    }

    if (!(await checkRateLimit(req, 'verhuurVolgen'))) {
      return NextResponse.json({ error: 'Te veel verzoeken vanaf deze verbinding. Probeer het later opnieuw.' }, { status: 429 })
    }

    const { error } = await admin
      .from('rental_watchers')
      .upsert({ period_id: periodId, email }, { onConflict: 'period_id,email', ignoreDuplicates: true })
    if (error) throw error
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('Verhuur volgen mislukt:', err)
    return NextResponse.json({ error: 'Dat is niet gelukt door een fout bij ons. Probeer het later opnieuw.' }, { status: 500 })
  }
}
