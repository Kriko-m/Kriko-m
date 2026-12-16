import { NextRequest, NextResponse } from 'next/server'
import { revalidateTag } from 'next/cache'
import { requireEvenementen } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase'
import { toEventForm } from '@/lib/evenementen-db'
import {
  EVENT_FORM_PUBLIC_COLUMNS,
  LIMITS,
  PREFIX_RE,
  SLUG_RE,
  formProblems,
  sanitizeBlocks,
  type FormStatus,
} from '@/lib/evenementen'

const STATUSES: FormStatus[] = ['concept', 'open', 'gesloten']

function str(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

// Formulier bewaren. Publiceren (status open) kan enkel als het formulier volledig is.
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireEvenementen()
  if (!user) return NextResponse.json({ error: 'Geen toegang' }, { status: 403 })

  const { id } = await params
  const body = await req.json().catch(() => ({}))
  const admin = createAdminClient()

  const { data: current } = await admin.from('event_forms').select(EVENT_FORM_PUBLIC_COLUMNS).eq('id', id).maybeSingle()
  if (!current) return NextResponse.json({ error: 'Formulier niet gevonden.' }, { status: 404 })
  const existing = toEventForm(current)

  // Nieuw geheim token voor de live sheet (de oude link werkt dan niet meer).
  if (body.regenerate_sheet_token === true) {
    const token = crypto.randomUUID().replace(/-/g, '')
    const { error } = await admin.from('event_forms').update({ sheet_token: token, updated_at: new Date().toISOString() }).eq('id', id)
    if (error) return NextResponse.json({ error: 'Nieuwe link maken mislukt.' }, { status: 500 })
    return NextResponse.json({ sheet_token: token })
  }

  const next = {
    title: 'title' in body ? str(body.title, LIMITS.title) : existing.title,
    slug: 'slug' in body ? str(body.slug, 60).toLowerCase() : existing.slug,
    intro: 'intro' in body ? str(body.intro, LIMITS.intro) : existing.intro,
    // De bevestigingstekst zit nu als tekstblok onder "Na het inschrijven" in de blokken
    // (zie sanitizeBlocks); wie blokken opslaat, maakt de oude kolom leeg.
    confirmation_text: 'blocks' in body ? '' : existing.confirmation_text,
    status: 'status' in body && STATUSES.includes(body.status) ? body.status as FormStatus : existing.status,
    closes_on: 'closes_on' in body
      ? (typeof body.closes_on === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.closes_on) ? body.closes_on : null)
      : existing.closes_on,
    ref_prefix: 'ref_prefix' in body ? str(body.ref_prefix, 10).toUpperCase() : existing.ref_prefix,
    bank_iban: 'bank_iban' in body ? str(body.bank_iban, 40).toUpperCase() : existing.bank_iban,
    // Oude kolom: er is geen keuze meer, betalen gaat via overschrijving.
    allow_pay_on_site: true,
    blocks: 'blocks' in body ? sanitizeBlocks(body.blocks) : existing.blocks,
  }

  if (!SLUG_RE.test(next.slug)) {
    return NextResponse.json({ error: 'De link (URL) mag enkel kleine letters, cijfers en streepjes bevatten.' }, { status: 400 })
  }
  if (!PREFIX_RE.test(next.ref_prefix)) {
    return NextResponse.json({ error: 'Het begin van de mededeling moet 2 tot 10 hoofdletters of cijfers zijn.' }, { status: 400 })
  }
  if (next.status === 'open') {
    const problems = formProblems(next)
    if (problems.length) {
      return NextResponse.json({ error: `Nog niet klaar om te publiceren: ${problems.join(' ')}` }, { status: 400 })
    }
  }

  // Het begin van de mededeling ligt vast zodra het formulier open stond (of er inschrijvingen zijn).
  if (next.ref_prefix !== existing.ref_prefix && existing.status !== 'concept') {
    return NextResponse.json({ error: 'Het formulier stond al open; het begin van de mededeling kan niet meer veranderen.' }, { status: 409 })
  }
  if (next.ref_prefix !== existing.ref_prefix) {
    const { count } = await admin.from('event_registrations').select('id', { count: 'exact', head: true }).eq('form_id', id)
    if ((count ?? 0) > 0) {
      return NextResponse.json({ error: 'Er zijn al inschrijvingen met de huidige mededeling; het begin ervan kan niet meer veranderen.' }, { status: 409 })
    }
  }

  const { data, error } = await admin
    .from('event_forms')
    // Het oude model (sections/fields) wordt leeggemaakt: blocks is vanaf nu de bron.
    .update({ ...next, sections: [], fields: [], updated_at: new Date().toISOString() })
    .eq('id', id)
    .select(EVENT_FORM_PUBLIC_COLUMNS)
    .single()
  if (error) {
    if (error.code === '23505') {
      const which = error.message.includes('slug') ? 'Deze link (URL) wordt al door een ander formulier gebruikt.' : 'Dit begin van de mededeling wordt al door een ander formulier gebruikt.'
      return NextResponse.json({ error: which }, { status: 409 })
    }
    console.error('Formulier opslaan mislukt:', error)
    return NextResponse.json({ error: 'Opslaan mislukt.' }, { status: 500 })
  }

  // Openen/sluiten moet meteen zichtbaar zijn op de site.
  revalidateTag('event-forms', { expire: 0 })
  return NextResponse.json(toEventForm(data))
}

// Verwijderen kan enkel zolang er geen inschrijvingen zijn.
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireEvenementen()
  if (!user) return NextResponse.json({ error: 'Geen toegang' }, { status: 403 })

  const { id } = await params
  const admin = createAdminClient()
  const { count } = await admin.from('event_registrations').select('id', { count: 'exact', head: true }).eq('form_id', id)
  if ((count ?? 0) > 0) {
    return NextResponse.json({ error: 'Dit formulier heeft al inschrijvingen en kan niet verwijderd worden. Zet het op "Gesloten".' }, { status: 409 })
  }
  const { error } = await admin.from('event_forms').delete().eq('id', id)
  if (error) return NextResponse.json({ error: 'Verwijderen mislukt.' }, { status: 500 })

  revalidateTag('event-forms', { expire: 0 })
  return NextResponse.json({ ok: true })
}
