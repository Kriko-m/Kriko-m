import { redirect } from 'next/navigation'
import { isDateStr } from '@/lib/verhuur'

type Props = { searchParams: Promise<{ aankomst?: string; vertrek?: string }> }

// Het aanvraagformulier is een pop-up op /verhuur geworden. Oude links
// (/verhuur/aanvragen?aankomst=…&vertrek=…) openen daar de pop-up met dezelfde data.
export default async function VerhuurAanvragenPage({ searchParams }: Props) {
  const { aankomst, vertrek } = await searchParams
  const q = new URLSearchParams()
  if (isDateStr(aankomst)) q.set('aankomst', aankomst)
  if (isDateStr(vertrek)) q.set('vertrek', vertrek)
  const qs = q.toString()
  redirect(qs ? `/verhuur?${qs}` : '/verhuur')
}
