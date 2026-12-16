import { unstable_cache } from 'next/cache'
import { createAdminClient } from './supabase'
import {
  EVENT_FORM_PUBLIC_COLUMNS,
  formatReference,
  legacyToBlocks,
  roundCents,
  sanitizeBlocks,
  type BuiltRegistration,
  type EventForm,
  type EventRegistration,
  type FormStats,
  type FormStatus,
  type PaidVia,
  type PaymentChoice,
  type RegistrationStatus,
} from './evenementen'
import type { CalendarEvent } from './types'

// ALLEEN server-side. Lezen van inschrijfformulieren en inschrijvingen.
// Publieke lezers zijn gecachet met de tags 'event-forms' en 'calendar'
// (een gewijzigd kalenderitem verandert ook de kop van het formulier).

/* eslint-disable @typescript-eslint/no-explicit-any */
export function toEventForm(row: any): EventForm {
  return {
    id: row.id,
    calendar_id: row.calendar_id,
    slug: row.slug,
    title: row.title ?? '',
    intro: row.intro ?? '',
    confirmation_text: row.confirmation_text ?? '',
    status: (['concept', 'open', 'gesloten'].includes(row.status) ? row.status : 'concept') as FormStatus,
    closes_on: row.closes_on ?? null,
    ref_prefix: row.ref_prefix ?? '',
    bank_iban: row.bank_iban ?? '',
    allow_pay_on_site: row.allow_pay_on_site !== false,
    // Oude formulieren (rubrieken + vragen) worden bij het lezen omgezet naar blokken;
    // een oude bevestigingstekst wordt een blok onder "Na het inschrijven".
    blocks: sanitizeBlocks(
      Array.isArray(row.blocks) && row.blocks.length > 0 ? row.blocks : legacyToBlocks(row.sections, row.fields),
      row.confirmation_text ?? '',
    ),
    created_at: row.created_at,
    updated_at: row.updated_at,
  }
}

export function toRegistration(row: any): EventRegistration {
  return {
    ...row,
    email: row.email ?? '',
    note: row.note ?? '',
    lines: Array.isArray(row.lines) ? row.lines : [],
    answers: Array.isArray(row.answers) ? row.answers : [],
    total: Number(row.total) || 0,
    people: Number(row.people) || 0,
  }
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export interface PublicEventFormPage {
  form: EventForm
  event: CalendarEvent | null
}

/**
 * Formulier op slug voor de publieke pagina, ook als het nog een concept is: dan toont de pagina
 * "nog niet open" (zonder de inhoud van het formulier, die haalt de pagina weg).
 */
export const getPublicEventForm = unstable_cache(
  async (slug: string): Promise<PublicEventFormPage | null> => {
    const { data, error } = await createAdminClient()
      .from('event_forms')
      .select(`${EVENT_FORM_PUBLIC_COLUMNS}, calendar:calendar_id (*)`)
      .eq('slug', slug)
      .maybeSingle()
    if (error) {
      console.error('getPublicEventForm:', error.message)
      return null
    }
    if (!data) return null
    const { calendar, ...form } = data as Record<string, unknown>
    return { form: toEventForm(form), event: (calendar as CalendarEvent) ?? null }
  },
  // v2: blokken met "Jouw gegevens" en "Na het inschrijven" (oude cache niet hergebruiken).
  ['event-form-by-slug-v2'],
  { revalidate: 3600, tags: ['event-forms', 'calendar'] }
)

export interface RegistrationLink {
  calendar_id: string
  slug: string
  title: string
  closes_on: string | null
}

/**
 * Open formulieren per kalenderitem, voor de knop "Inschrijven" op de publieke kalender.
 * Bestaat de tabel nog niet (migratie niet gedraaid), dan gewoon geen links.
 */
export async function fetchOpenRegistrationLinks(): Promise<RegistrationLink[]> {
  const { data, error } = await createAdminClient()
    .from('event_forms')
    .select('calendar_id, slug, title, closes_on')
    .eq('status', 'open')
    .order('created_at', { ascending: true })
  if (error) return []
  return (data ?? []) as RegistrationLink[]
}

/** Alle formulieren (portaal), nieuwste eerst. */
export async function fetchAllEventForms(): Promise<EventForm[]> {
  const { data, error } = await createAdminClient()
    .from('event_forms')
    .select(EVENT_FORM_PUBLIC_COLUMNS)
    .order('created_at', { ascending: false })
  if (error) throw new Error(`event_forms: ${error.message}`)
  return (data ?? []).map(toEventForm)
}

export async function fetchEventForm(id: string): Promise<EventForm | null> {
  const { data, error } = await createAdminClient()
    .from('event_forms')
    .select(EVENT_FORM_PUBLIC_COLUMNS)
    .eq('id', id)
    .maybeSingle()
  if (error) throw new Error(`event_forms: ${error.message}`)
  return data ? toEventForm(data) : null
}

/** Geheim token voor de live Google Sheet (enkel voor portaalgebruikers met toegang). */
export async function fetchSheetToken(formId: string): Promise<string> {
  const { data } = await createAdminClient().from('event_forms').select('sheet_token').eq('id', formId).maybeSingle()
  return (data?.sheet_token as string) ?? ''
}

export async function fetchRegistrations(formId: string): Promise<EventRegistration[]> {
  const { data, error } = await createAdminClient()
    .from('event_registrations')
    .select('*')
    .eq('form_id', formId)
    .order('number', { ascending: true })
  if (error) throw new Error(`event_registrations: ${error.message}`)
  return (data ?? []).map(toRegistration)
}

/** Aantal niet-geannuleerde inschrijvingen per formulier. */
export async function fetchRegistrationCounts(): Promise<Record<string, number>> {
  const { data, error } = await createAdminClient()
    .from('event_registrations')
    .select('form_id')
    .neq('status', 'geannuleerd')
  if (error) return {}
  const counts: Record<string, number> = {}
  for (const row of data ?? []) counts[row.form_id] = (counts[row.form_id] ?? 0) + 1
  return counts
}

/** Cijfers per formulier voor het Overzicht van een evenement (geannuleerde tellen niet mee). */
export async function fetchRegistrationStats(formIds: string[]): Promise<Record<string, FormStats>> {
  const stats: Record<string, FormStats> = {}
  for (const id of formIds) stats[id] = { count: 0, total: 0, paid: 0, unpaid: 0 }
  if (formIds.length === 0) return stats
  const { data, error } = await createAdminClient()
    .from('event_registrations')
    .select('form_id, total, status')
    .in('form_id', formIds)
    .neq('status', 'geannuleerd')
  if (error) return stats
  for (const row of data ?? []) {
    const s = stats[row.form_id as string]
    if (!s) continue
    const total = Number(row.total) || 0
    s.count += 1
    s.total = roundCents(s.total + total)
    if (row.status === 'betaald') s.paid = roundCents(s.paid + total)
    else s.unpaid = roundCents(s.unpaid + total)
  }
  return stats
}

export interface NewRegistration {
  voornaam: string
  naam: string
  email: string
  built: BuiltRegistration
  payment_choice: PaymentChoice
  status?: RegistrationStatus
  paid_via?: PaidVia | null
  note?: string
  source: 'online' | 'manueel'
}

/** Volgnummer ophalen (atomair in de database) en de inschrijving opslaan. */
export async function insertRegistration(form: Pick<EventForm, 'id' | 'ref_prefix'>, reg: NewRegistration): Promise<EventRegistration> {
  const admin = createAdminClient()
  const { data: number, error: numErr } = await admin.rpc('next_event_registration_number', { p_form_id: form.id })
  if (numErr || typeof number !== 'number') throw new Error(`Volgnummer: ${numErr?.message ?? 'geen nummer'}`)

  const { data, error } = await admin
    .from('event_registrations')
    .insert({
      form_id: form.id,
      number,
      reference: formatReference(form.ref_prefix, number),
      voornaam: reg.voornaam,
      naam: reg.naam,
      email: reg.email,
      lines: reg.built.lines,
      answers: reg.built.answers,
      total: reg.built.total,
      people: reg.built.people,
      payment_choice: reg.payment_choice,
      status: reg.status ?? 'open',
      paid_via: reg.status === 'betaald' ? (reg.paid_via ?? null) : null,
      note: reg.note ?? '',
      source: reg.source,
    })
    .select('*')
    .single()
  if (error || !data) throw new Error(`Inschrijving opslaan: ${error?.message ?? 'onbekend'}`)
  return toRegistration(data)
}
