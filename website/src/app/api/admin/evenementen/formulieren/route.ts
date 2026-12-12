import { NextRequest, NextResponse } from 'next/server'
import { revalidateTag } from 'next/cache'
import { requireEvenementen } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase'
import { toEventForm } from '@/lib/evenementen-db'
import { EVENT_FORM_PUBLIC_COLUMNS, slugify, suggestPrefix } from '@/lib/evenementen'

// Nieuw inschrijfformulier voor een kalenderitem, leeg of als kopie van een
// bestaand formulier (bv. dat van vorig jaar). Start altijd als concept.

async function uniqueValue(column: 'slug' | 'ref_prefix', base: string, maxLen: number, sep: string): Promise<string> {
  const admin = createAdminClient()
  const { data } = await admin.from('event_forms').select(column)
  const taken = new Set((data ?? []).map(r => (r as Record<string, string>)[column]))
  if (!taken.has(base)) return base
  for (let i = 2; i < 100; i++) {
    const suffix = `${sep}${i}`
    const candidate = base.slice(0, maxLen - suffix.length) + suffix
    if (!taken.has(candidate)) return candidate
  }
  return `${base.slice(0, maxLen - 5)}${sep}${Date.now() % 1000}`
}

export async function POST(req: NextRequest) {
  const user = await requireEvenementen()
  if (!user) return NextResponse.json({ error: 'Geen toegang' }, { status: 403 })

  const body = await req.json().catch(() => ({}))
  const calendarId = typeof body.calendar_id === 'string' ? body.calendar_id : ''
  const copyFrom = typeof body.copy_from === 'string' ? body.copy_from : ''
  const admin = createAdminClient()

  const { data: event } = await admin.from('calendar').select('id, title, date, audience, is_evenement').eq('id', calendarId).maybeSingle()
  if (!event) return NextResponse.json({ error: 'Dit evenement bestaat niet (meer).' }, { status: 404 })
  if (!(event.audience ?? []).includes('groep')) {
    return NextResponse.json({ error: 'Enkel publieke evenementen (zichtbaar voor ouders) kunnen een inschrijfformulier krijgen.' }, { status: 400 })
  }

  let source = null
  if (copyFrom) {
    const { data } = await admin.from('event_forms').select(EVENT_FORM_PUBLIC_COLUMNS).eq('id', copyFrom).maybeSingle()
    if (!data) return NextResponse.json({ error: 'Het formulier om te kopiëren bestaat niet (meer).' }, { status: 404 })
    source = toEventForm(data)
  }

  // Rekeningnummer: van de kopie, anders van het laatst aangemaakte formulier.
  let iban = source?.bank_iban ?? ''
  if (!iban) {
    const { data: last } = await admin.from('event_forms').select('bank_iban').order('created_at', { ascending: false }).limit(1).maybeSingle()
    iban = (last?.bank_iban as string) ?? ''
  }

  const year = String(event.date ?? '').slice(0, 4) || String(new Date().getFullYear())
  const title = String(event.title ?? '').trim() || 'Inschrijving'
  const baseSlug = slugify(title.includes(year) ? title : `${title} ${year}`) || `evenement-${year}`
  const slug = await uniqueValue('slug', baseSlug, 60, '-')
  const prefix = await uniqueValue('ref_prefix', suggestPrefix(title, year), 10, '')

  const { data, error } = await admin
    .from('event_forms')
    .insert({
      calendar_id: event.id,
      slug,
      title: `Inschrijving ${title}`.slice(0, 120),
      intro: source?.intro ?? '',
      confirmation_text: source?.confirmation_text ?? '',
      status: 'concept',
      closes_on: null,
      ref_prefix: prefix,
      bank_iban: iban,
      allow_pay_on_site: source?.allow_pay_on_site ?? true,
      sections: source?.sections ?? [],
      fields: source?.fields ?? [],
    })
    .select(EVENT_FORM_PUBLIC_COLUMNS)
    .single()
  if (error) {
    console.error('Formulier aanmaken mislukt:', error)
    return NextResponse.json({ error: 'Formulier aanmaken mislukt. Is de databasemigratie al gedraaid?' }, { status: 500 })
  }

  revalidateTag('event-forms', 'max')
  return NextResponse.json(toEventForm(data))
}
