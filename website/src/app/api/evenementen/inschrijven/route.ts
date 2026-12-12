import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase'
import { checkRateLimit } from '@/lib/rate-limit'
import { sendEventRegistrationConfirmation } from '@/lib/email'
import { insertRegistration, toEventForm } from '@/lib/evenementen-db'
import {
  EVENT_FORM_PUBLIC_COLUMNS,
  LIMITS,
  buildRegistration,
  formatDayLong,
  isFormOpen,
  isValidEmail,
} from '@/lib/evenementen'

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://www.kriko-m.be'

function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return ''
  const t = value.trim()
  return t.length <= max ? t : null
}

// Publieke inschrijving voor een evenement. Alles wordt hier opnieuw
// gecontroleerd tegen het formulier in de database: open/deadline, artikelen,
// prijzen en verplichte velden. De client levert enkel aantallen en antwoorden.
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null)
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: 'Ongeldig verzoek.' }, { status: 400 })
    }

    // Honeypot en tijdscontrole tegen bots (zelfde aanpak als de webwinkel).
    if (typeof body.kriko_hp_verify === 'string' && body.kriko_hp_verify.trim() !== '') {
      return NextResponse.json({ error: 'Ongeldig verzoek.' }, { status: 400 })
    }
    const tokenTime = Number(body._sec_token)
    if (!Number.isFinite(tokenTime) || tokenTime <= 0) {
      return NextResponse.json({ error: 'Ongeldig verzoek. Herlaad de pagina en probeer opnieuw.' }, { status: 400 })
    }
    const elapsed = Date.now() - tokenTime
    if (elapsed >= 0 && elapsed < 1500) {
      return NextResponse.json({ error: 'Verzoek te snel verwerkt. Probeer het opnieuw.' }, { status: 400 })
    }

    const slug = typeof body.slug === 'string' ? body.slug.slice(0, 80) : ''
    const voornaam = text(body.voornaam, LIMITS.name)
    const naam = text(body.naam, LIMITS.name)
    const email = text(body.email, LIMITS.email)
    if (voornaam === null || naam === null || email === null) {
      return NextResponse.json({ error: 'Een van de velden is te lang.' }, { status: 400 })
    }
    if (!voornaam || !naam) return NextResponse.json({ error: 'Vul je voornaam en naam in.' }, { status: 400 })
    if (!email || !isValidEmail(email)) return NextResponse.json({ error: 'Vul een geldig e-mailadres in.' }, { status: 400 })

    const admin = createAdminClient()
    const { data: row, error: formErr } = await admin
      .from('event_forms')
      .select(`${EVENT_FORM_PUBLIC_COLUMNS}, calendar:calendar_id (title, date, time, location)`)
      .eq('slug', slug)
      .maybeSingle()
    if (formErr) throw formErr
    if (!row) return NextResponse.json({ error: 'Dit inschrijfformulier bestaat niet (meer).' }, { status: 404 })

    const { calendar, ...formRow } = row as Record<string, unknown>
    const form = toEventForm(formRow)
    const event = (calendar ?? {}) as { title?: string; date?: string; time?: string; location?: string }
    if (!isFormOpen(form)) {
      return NextResponse.json(
        { error: 'De inschrijvingen zijn afgesloten. Wil je toch nog komen? Neem contact op met de groepsleiding.' },
        { status: 409 }
      )
    }

    const built = buildRegistration(form, body.quantities, body.answers, true)
    if (!built.ok) return NextResponse.json({ error: built.error }, { status: 400 })

    const paymentChoice = form.allow_pay_on_site && body.payment_choice === 'ter_plaatse' ? 'ter_plaatse' : 'overschrijving'

    // Rate limit pas na de goedkope controles (elke inschrijving verstuurt een mail).
    if (!(await checkRateLimit(req, 'evenementen'))) {
      return NextResponse.json(
        { error: 'Er werden vanaf deze verbinding net al enkele inschrijvingen gedaan. Wacht een kwartiertje en probeer opnieuw.' },
        { status: 429 }
      )
    }

    const registration = await insertRegistration(form, {
      voornaam, naam, email, built: built.value, payment_choice: paymentChoice, source: 'online',
    })

    const { data: settings } = await admin.from('settings').select('bank_holder').eq('id', 1).maybeSingle()
    const bankHolder = (settings?.bank_holder as string) || 'Scouts Kriko-M vzw'

    // Andere open formulieren van hetzelfde evenement (bv. BBQ ↔ Kubb-toernooi): als knop na het inschrijven.
    const { data: siblings } = await admin
      .from('event_forms')
      .select('slug, title, status, closes_on')
      .eq('calendar_id', form.calendar_id)
      .eq('status', 'open')
      .neq('id', form.id)
    const otherForms = ((siblings ?? []) as { slug: string; title: string; status: 'open'; closes_on: string | null }[])
      .filter(f => isFormOpen(f))
      .map(f => ({ slug: f.slug, title: f.title, url: `${SITE_URL}/evenementen/${f.slug}` }))

    const eventWhen = [formatDayLong(event.date), event.time].filter(Boolean).join(', ')
    let mailSent = false
    try {
      const res = await sendEventRegistrationConfirmation({
        to: email,
        eventTitle: event.title || form.title,
        formTitle: form.title,
        eventWhen,
        eventLocation: event.location ?? '',
        reference: registration.reference,
        voornaam,
        naam,
        lines: registration.lines,
        answers: registration.answers,
        total: registration.total,
        jetons: registration.jetons,
        paymentChoice,
        bankIban: form.bank_iban,
        bankHolder,
        confirmationText: form.confirmation_text,
        pageUrl: `${SITE_URL}/evenementen/${form.slug}`,
        otherForms,
      })
      mailSent = res.ok
    } catch (mailErr) {
      console.error('Bevestigingsmail inschrijving mislukt:', mailErr)
    }

    return NextResponse.json({
      reference: registration.reference,
      total: registration.total,
      jetons: registration.jetons,
      lines: registration.lines,
      payment_choice: paymentChoice,
      bank_iban: form.bank_iban,
      bank_holder: bankHolder,
      confirmation_text: form.confirmation_text,
      mail_sent: mailSent,
      other_forms: otherForms.map(({ slug, title }) => ({ slug, title })),
    })
  } catch (err) {
    console.error('Inschrijving evenement mislukt:', err)
    return NextResponse.json({ error: 'Inschrijven is niet gelukt door een fout bij ons. Probeer het later opnieuw.' }, { status: 500 })
  }
}
