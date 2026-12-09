import { createAdminClient } from '@/lib/supabase'
import { requirePortalPage } from '@/lib/auth'
import EchoManager from '../_components/EchoManager'
import { Echo } from '@/lib/types'

export const metadata = { title: 'Kriko Echo' }

export default async function EchosPortaalPage() {
  const { isGroepsleiding } = await requirePortalPage('leiding')

  const admin = createAdminClient()
  const [echosRes, storageFilesRes] = await Promise.all([
    admin
      .from('echos')
      .select('*')
      .order('year', { ascending: false })
      .order('month', { ascending: false }),
    admin.storage.from('echos').list(),
  ])

  const sizeMap: Record<string, number> = {}
  if (storageFilesRes.data) {
    for (const f of storageFilesRes.data) {
      if (f.name && f.metadata?.size) {
        sizeMap[f.name] = f.metadata.size
      }
    }
  }

  const echos: Echo[] = (echosRes.data ?? []).map((echo) => ({
    ...echo,
    file_size: sizeMap[echo.file_name] ?? undefined,
  })) as Echo[]

  return <EchoManager initialEchos={echos} isGroepsleiding={isGroepsleiding} />
}
