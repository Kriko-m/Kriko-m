import { STATUS_LABEL, isFormOpen, type EventForm } from '@/lib/evenementen'

/** Statusbadge van een formulier, met "Deadline voorbij" als het open staat maar niet meer kan. */
export default function FormStatusBadge({ form }: { form: Pick<EventForm, 'status' | 'closes_on'> }) {
  if (form.status === 'open' && !isFormOpen(form)) {
    return <span className="p-badge p-badge--warning">Deadline voorbij</span>
  }
  const cls = form.status === 'open' ? 'p-badge--success' : form.status === 'gesloten' ? 'p-badge--neutral' : 'p-badge--info'
  return <span className={`p-badge ${cls}`}>{STATUS_LABEL[form.status]}</span>
}
