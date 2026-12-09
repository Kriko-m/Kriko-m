import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase'
import { sendContactFormNotification } from '@/lib/email'
import { checkRateLimit } from '@/lib/rate-limit'

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Ongeldig verzoek' }, { status: 400 })
    }
    const { website, _t } = body as Record<string, unknown>
    const name = str(body.name)
    const email = str(body.email)
    const subject = str(body.subject)
    const message = str(body.message)

    // Honeypot — bots vullen dit verborgen veld in.
    if (typeof website === 'string' && website.trim() !== '') {
      return NextResponse.json({ ok: true }, { status: 200 })
    }

    // Bot-bescherming: _t = tijdstip waarop het formulier geladen werd (verplicht).
    // Ontbreekt het of werd binnen 1,5 s verstuurd → stil "succes" zodat de bot niet blijft proberen.
    // Een negatief verschil (klok van het toestel loopt voor) is geen bot en wordt aanvaard.
    const timestamp = Number(_t)
    const elapsed = Date.now() - timestamp
    if (!Number.isFinite(timestamp) || timestamp <= 0 || (elapsed >= 0 && elapsed < 1500)) {
      return NextResponse.json({ ok: true }, { status: 200 })
    }

    if (!name || !email || !message) {
      return NextResponse.json({ error: 'Verplichte velden ontbreken' }, { status: 400 })
    }
    // Lengtelimieten tegen misbruik / oversized payloads.
    if (name.length > 120 || email.length > 160 || subject.length > 200 || message.length > 5000) {
      return NextResponse.json({ error: 'Een van de velden is te lang.' }, { status: 400 })
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      return NextResponse.json({ error: 'Vul een geldig e-mailadres in.' }, { status: 400 })
    }

    // Rate limiting: elk bericht verstuurt een e-mail vanaf het kriko-m.be-domein.
    if (!(await checkRateLimit(req, 'contact'))) {
      return NextResponse.json(
        { error: 'Je hebt net al enkele berichten verstuurd. Wacht een kwartiertje en probeer opnieuw.' },
        { status: 429 }
      )
    }

    const supabase = createAdminClient()

    // Zoek het contact e-mailadres uit de settings (standaard groepsleiding@kriko-m.be)
    let targetEmail = 'groepsleiding@kriko-m.be'
    try {
      const { data: settings } = await supabase.from('settings').select('contact_email').single()
      if (settings?.contact_email && typeof settings.contact_email === 'string' && settings.contact_email.trim() !== '') {
        targetEmail = settings.contact_email.trim()
      }
    } catch (settingsErr) {
      console.warn('Kon contact_email niet ophalen uit settings; standaard naar groepsleiding@kriko-m.be:', settingsErr)
    }

    const emailResult = await sendContactFormNotification({
      to: targetEmail,
      name,
      email,
      subject: subject || undefined,
      message,
    })

    if (!emailResult?.ok) {
      console.error('Contactformulier e-mail verzenden mislukt:', emailResult?.error)
      return NextResponse.json({ error: 'Het versturen van de e-mail is mislukt. Probeer het later opnieuw.' }, { status: 500 })
    }

    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('Server error in /api/contact:', err)
    return NextResponse.json({ error: 'Server error' }, { status: 500 })
  }
}
