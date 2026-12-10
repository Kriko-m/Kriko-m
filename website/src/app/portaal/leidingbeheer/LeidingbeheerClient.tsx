'use client'

import { useState, useRef } from 'react'
import Image from 'next/image'
import { useRouter } from 'next/navigation'
import { Leader, Settings, TakConfig } from '@/lib/types'
import { LeidingbeheerKolom, LeidingbeheerTak, TAK_NAMEN } from '@/lib/constants'
import PortaalToast from '../_components/PortaalToast'
import ConfirmDialog from '../_components/ConfirmDialog'
import { IconLabel, PopoverMenu, PortaalModal, SaveBar, TopbarActions } from '../_components/ui'

interface Props {
  initialSettings: Settings
}

interface ColumnConfig {
  id: LeidingbeheerKolom
  name: string
  color: string
}

// 4 Hoofdtakken met de officiële takkleuren
const ACTIVE_COLUMNS: ColumnConfig[] = [
  {
    id: 'kapoenen',
    name: 'Kapoenen',
    color: '#F4C842', // Geel
  },
  {
    id: 'welpen',
    name: 'Welpen',
    color: '#2E8B3A', // Groen
  },
  {
    id: 'jonggivers',
    name: 'Jonggivers',
    color: '#E07B1A', // Oranje
  },
  {
    id: 'givers',
    name: 'Givers',
    color: '#1A3FB5', // Blauw
  },
]

export default function LeidingbeheerClient({ initialSettings }: Props) {
  const router = useRouter()
  // Helper om leidinglijst per tak veilig te initialiseren
  const buildInitialData = () => {
    const cols: Record<LeidingbeheerTak, Leader[]> = {
      kapoenen: [],
      welpen: [],
      jonggivers: [],
      givers: [],
      groepsleiding: [],
      opslag: [],
    }

    const takken = initialSettings?.takken ?? {}
    const grlList = takken.groepsleiding?.leaders ?? []

    const isNameGroepsleiding = (name: string, role?: string, isGrlFlag?: boolean) => {
      if (isGrlFlag) return true
      if (role && role.toLowerCase().includes('groepsleiding')) return true
      const lower = name.trim().toLowerCase()
      if (grlList.some(g => g.name.toLowerCase().trim() === lower)) return true
      return false
    }

    // 1. Laad actieve takken + opslag
    const allTakKeys: LeidingbeheerTak[] = ['kapoenen', 'welpen', 'jonggivers', 'givers', 'opslag']
    for (const col of allTakKeys) {
      const branchLeaders = takken[col]?.leaders ?? []
      cols[col] = branchLeaders.map((l: Leader, idx: number) => {
        const isGrl = isNameGroepsleiding(l.name, l.role, l.is_groepsleiding)
        const cleanKey = (l.name || '').toLowerCase().replace(/[^a-z0-9]/g, '') || String(idx)
        return {
          id: l.id || `${col}-${idx}-${cleanKey}`,
          name: l.name || '',
          totem: l.totem || '',
          phone: l.phone || '',
          role: l.role || (isGrl ? 'Groepsleiding' : ''),
          is_groepsleiding: isGrl,
        }
      })
    }

    // 2. Laad leiding die eventueel enkel in 'groepsleiding' staat
    const directGrlLeaders = takken.groepsleiding?.leaders ?? []
    for (let i = 0; i < directGrlLeaders.length; i++) {
      const dgl = directGrlLeaders[i]
      const isAlreadyInAny = allTakKeys.some(tk =>
        cols[tk].some(l => l.name.trim().toLowerCase() === dgl.name.trim().toLowerCase())
      )
      if (!isAlreadyInAny && dgl.name?.trim()) {
        const cleanKey = dgl.name.toLowerCase().replace(/[^a-z0-9]/g, '') || String(i)
        cols.groepsleiding.push({
          id: dgl.id || `grl-only-${cleanKey}`,
          name: dgl.name,
          totem: dgl.totem || '',
          phone: dgl.phone || '',
          role: dgl.role || 'Groepsleiding',
          is_groepsleiding: true,
        })
      }
    }

    // Sorteer alle takken en opslag initieel alfabetisch op naam
    for (const key of ['kapoenen', 'welpen', 'jonggivers', 'givers', 'groepsleiding', 'opslag'] as LeidingbeheerTak[]) {
      cols[key].sort((a, b) => a.name.localeCompare(b.name, 'nl', { sensitivity: 'base' }))
    }

    // 3. Foto's ophalen
    const initPhotos: Record<string, string> = {
      groepsleiding: takken?.groepsleiding?.photo || '',
      kapoenen: takken?.kapoenen?.photo || '',
      welpen: takken?.welpen?.photo || '',
      jonggivers: takken?.jonggivers?.photo || '',
      givers: takken?.givers?.photo || '',
    }

    return { initialCols: cols, initialPhotos: initPhotos }
  }

  const { initialCols, initialPhotos } = buildInitialData()

  // State
  const [columns, setColumns] = useState<Record<LeidingbeheerTak, Leader[]>>(initialCols)
  const [photos, setPhotos] = useState<Record<string, string>>(initialPhotos)
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false)

  // Drag & Drop State
  const [draggedItem, setDraggedItem] = useState<{ leader: Leader; fromCol: LeidingbeheerTak; index: number } | null>(null)
  const [dragOverCol, setDragOverCol] = useState<LeidingbeheerTak | null>(null)

  // Modals & Forms State
  const [isEditModalOpen, setIsEditModalOpen] = useState(false)
  const [editingTargetCol, setEditingTargetCol] = useState<LeidingbeheerTak>('kapoenen')
  const [editingLeader, setEditingLeader] = useState<Leader | null>(null)
  const [isNewLeader, setIsNewLeader] = useState(false)

  // Photo Upload State
  const [uploadingCol, setUploadingCol] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [activePhotoCol, setActivePhotoCol] = useState<string | null>(null)

  // Feedback State
  const [saving, setSaving] = useState(false)
  const [toastMessage, setToastMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null)
  const [deleteConfirm, setDeleteConfirm] = useState<{ col: LeidingbeheerTak; leader: Leader } | null>(null)

  const showToast = (text: string, type: 'success' | 'error' = 'success') => {
    // PortaalToast sluit zichzelf; een eigen timer kan een nieuwere melding te vroeg wissen.
    setToastMessage({ text, type })
  }

  // Annuleren: herstel alles naar originele server state
  const handleDiscardChanges = () => {
    const { initialCols: resetCols, initialPhotos: resetPhotos } = buildInitialData()
    setColumns(resetCols)
    setPhotos(resetPhotos)
    setHasUnsavedChanges(false)
    showToast('Wijzigingen geannuleerd', 'success')
  }

  // Opslaan: sla huidige state op naar backend
  const handleSaveToBackend = async () => {
    setSaving(true)
    try {
      const takkenPayload: Record<string, Partial<TakConfig>> = {}
      const allTakKeys: LeidingbeheerTak[] = ['kapoenen', 'welpen', 'jonggivers', 'givers', 'groepsleiding', 'opslag']

      for (const col of allTakKeys) {
        takkenPayload[col] = {
          leaders: columns[col] || [],
          photo: photos[col] !== undefined ? photos[col] : '',
        }
      }

      const res = await fetch('/api/admin/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ takken: takkenPayload }),
      })

      if (!res.ok) {
        const data = await res.json()
        throw new Error(data.error || 'Fout bij opslaan')
      }

      setHasUnsavedChanges(false)
      showToast('Alle wijzigingen succesvol opgeslagen!')
      router.refresh()
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Fout bij opslaan', 'error')
    } finally {
      setSaving(false)
    }
  }

  // Bereken alle huidige groepsleidingleden op alfabetische volgorde
  const getGroepsleidingMembers = () => {
    const list: Array<{ leader: Leader; branch: LeidingbeheerTak }> = []

    // 1. Directe groepsleiding (enkel groepsleiding)
    for (const leader of columns.groepsleiding || []) {
      list.push({ leader, branch: 'groepsleiding' })
    }

    // 2. Leiding uit takken en opslag met is_groepsleiding = true
    const searchCols: LeidingbeheerTak[] = ['kapoenen', 'welpen', 'jonggivers', 'givers', 'opslag']
    for (const col of searchCols) {
      for (const leader of columns[col] || []) {
        if (leader.is_groepsleiding) {
          if (!list.some(item => item.leader.id === leader.id || (item.leader.name.toLowerCase() === leader.name.toLowerCase() && leader.name.trim() !== ''))) {
            list.push({ leader, branch: col })
          }
        }
      }
    }

    // Sorteer groepsleiding altijd alfabetisch op naam
    return list.sort((a, b) => a.leader.name.localeCompare(b.leader.name, 'nl', { sensitivity: 'base' }))
  }

  const groepsleidingMembers = getGroepsleidingMembers()

  // --- DRAG & DROP HANDLERS ---
  const handleDragStart = (e: React.DragEvent, leader: Leader, fromCol: LeidingbeheerTak, index: number) => {
    setDraggedItem({ leader, fromCol, index })
    e.dataTransfer.setData('text/plain', leader.id || leader.name)
    e.dataTransfer.effectAllowed = 'move'
  }

  const handleDragOverColumn = (e: React.DragEvent, colId: LeidingbeheerTak) => {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    if (dragOverCol !== colId) {
      setDragOverCol(colId)
    }
  }

  const handleDragLeaveColumn = (colId: LeidingbeheerTak) => {
    if (dragOverCol === colId) {
      setDragOverCol(null)
    }
  }

  const handleDrop = (e: React.DragEvent, targetCol: LeidingbeheerTak, targetIndex?: number) => {
    e.preventDefault()
    setDragOverCol(null)

    if (!draggedItem) return

    const { leader, fromCol, index: sourceIndex } = draggedItem
    setDraggedItem(null)

    if (fromCol === targetCol && (targetIndex === undefined || targetIndex === sourceIndex)) {
      return
    }

    const newColumns = { ...columns }
    newColumns[fromCol] = newColumns[fromCol].filter((_, i) => i !== sourceIndex)

    const targetList = [...(newColumns[targetCol] || [])]

    if (targetIndex !== undefined && targetIndex >= 0) {
      // Doelbewust op een specifieke positie gesleept (bv. naar boven)
      targetList.splice(targetIndex, 0, leader)
    } else if (fromCol !== targetCol) {
      // Nieuwe leiding naar een kolom gesleept: voeg in op alfabetische volgorde
      targetList.push(leader)
      targetList.sort((a, b) => a.name.localeCompare(b.name, 'nl', { sensitivity: 'base' }))
    } else {
      targetList.push(leader)
    }

    newColumns[targetCol] = targetList
    setColumns(newColumns)
    setHasUnsavedChanges(true)
  }

  // --- MODAL HANDLERS ---
  const openAddLeaderModal = (defaultCol: LeidingbeheerTak = 'kapoenen', forceGrl = false) => {
    setEditingTargetCol(defaultCol)
    setEditingLeader({
      id: `${defaultCol}-${Date.now()}`,
      name: '',
      totem: '',
      phone: '',
      role: forceGrl ? 'Groepsleiding' : '',
      is_groepsleiding: forceGrl || defaultCol === 'groepsleiding',
    })
    setIsNewLeader(true)
    setIsEditModalOpen(true)
  }

  const openEditLeaderModal = (leader: Leader, currentCol: LeidingbeheerTak) => {
    setEditingTargetCol(currentCol)
    setEditingLeader({ ...leader })
    setIsNewLeader(false)
    setIsEditModalOpen(true)
  }

  const handleSaveLeaderModal = (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingLeader || !editingLeader.name.trim()) {
      showToast('Naam is verplicht', 'error')
      return
    }

    const newColumns = { ...columns }

    if (isNewLeader) {
      const targetList = [...(newColumns[editingTargetCol] || []), editingLeader]
      targetList.sort((a, b) => a.name.localeCompare(b.name, 'nl', { sensitivity: 'base' }))
      newColumns[editingTargetCol] = targetList
    } else {
      let foundInCol: LeidingbeheerTak = editingTargetCol
      const allCols: LeidingbeheerTak[] = ['kapoenen', 'welpen', 'jonggivers', 'givers', 'groepsleiding', 'opslag']
      for (const col of allCols) {
        if (newColumns[col]?.some(l => l.id === editingLeader.id)) {
          foundInCol = col
          break
        }
      }

      if (foundInCol === editingTargetCol) {
        newColumns[foundInCol] = newColumns[foundInCol].map(l =>
          l.id === editingLeader.id ? editingLeader : l
        )
      } else {
        newColumns[foundInCol] = newColumns[foundInCol].filter(l => l.id !== editingLeader.id)
        const targetList = [...(newColumns[editingTargetCol] || []), editingLeader]
        targetList.sort((a, b) => a.name.localeCompare(b.name, 'nl', { sensitivity: 'base' }))
        newColumns[editingTargetCol] = targetList
      }
    }

    setColumns(newColumns)
    setIsEditModalOpen(false)
    setEditingLeader(null)
    setHasUnsavedChanges(true)
  }

  const handleConfirmDelete = () => {
    if (!deleteConfirm) return
    // Wis op id uit alle kolommen: in de bewerkpopup kan de tak al gewijzigd zijn,
    // dus de kolom in deleteConfirm is niet altijd de kolom waar de leiding nu staat.
    const { leader } = deleteConfirm
    const newColumns = { ...columns }
    for (const key of Object.keys(newColumns) as LeidingbeheerTak[]) {
      newColumns[key] = newColumns[key].filter(l => l.id !== leader.id)
    }
    setColumns(newColumns)
    setDeleteConfirm(null)
    setHasUnsavedChanges(true)
  }

  // --- PHOTO UPLOAD & DELETE ---
  const triggerPhotoUpload = (colId: string) => {
    setActivePhotoCol(colId)
    if (fileInputRef.current) {
      fileInputRef.current.click()
    }
  }

  const handleRemovePhoto = (colId: string) => {
    const newPhotos = { ...photos, [colId]: '' }
    setPhotos(newPhotos)
    setHasUnsavedChanges(true)
    const name = colId === 'groepsleiding' ? 'Groepsleiding' : TAK_NAMEN[colId]
    showToast(`Foto voor ${name} verwijderd. Klik op Opslaan.`)
  }

  const handlePhotoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file || !activePhotoCol) return

    // 1. Client-side grootte controle (iPhone foto's / ProRAW kunnen makkelijk > 10 MB zijn)
    const MAX_MB = 10
    if (file.size > MAX_MB * 1024 * 1024) {
      showToast(`Foto is te groot (${(file.size / (1024 * 1024)).toFixed(1)} MB). Maximaal ${MAX_MB} MB toegestaan. Maak evt. een screenshot van de foto om te uploaden.`, 'error')
      if (e.target) e.target.value = ''
      setActivePhotoCol(null)
      return
    }

    setUploadingCol(activePhotoCol)
    try {
      const formData = new FormData()
      formData.append('file', file)
      formData.append('type', `tak-foto-${activePhotoCol}`)
      // Geen oldUrl: de vorige foto wordt pas na "Opslaan" server-side opgeruimd.

      const res = await fetch('/api/admin/upload', {
        method: 'POST',
        body: formData,
      })

      // Veilig de response parsen (voorkomt Safari "The string did not match the expected pattern" bij HTML foutpagina's)
      const resText = await res.text()
      let data: any = {}
      try {
        data = JSON.parse(resText)
      } catch {
        // Indien geen JSON (bv. 413 Payload Too Large HTML of server crash)
        throw new Error(
          res.status === 413
            ? 'Foto is te groot voor de server (max 10 MB).'
            : 'Serverfout bij uploaden foto. Probeer een kleiner formaat of screenshot.'
        )
      }

      if (!res.ok) {
        throw new Error(data.error || 'Upload mislukt')
      }

      const newPhotos = { ...photos, [activePhotoCol]: data.url }
      setPhotos(newPhotos)
      setHasUnsavedChanges(true)
      const name = activePhotoCol === 'groepsleiding' ? 'Groepsleiding' : TAK_NAMEN[activePhotoCol]
      showToast(`Foto voor ${name} klaargezet! Klik op Opslaan.`)
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Fout bij uploaden foto', 'error')
    } finally {
      setUploadingCol(null)
      setActivePhotoCol(null)
      if (e.target) e.target.value = ''
    }
  }

  const LEADER_COLUMNS: Array<{ id: LeidingbeheerTak; name: string }> = [
    ...ACTIVE_COLUMNS.map(c => ({ id: c.id as LeidingbeheerTak, name: c.name })),
    { id: 'groepsleiding', name: 'Enkel groepsleiding' },
    { id: 'opslag', name: 'Opslag' },
  ]

  /** Takfoto als klein voorbeeld; klikken opent een menu met wijzigen/verwijderen. */
  function renderPhotoThumb(colId: string, label: string) {
    const url = photos[colId]
    const has = Boolean(url && url.trim() !== '')
    const busy = uploadingCol === colId
    return (
      <PopoverMenu
        align="start"
        label={`Foto ${label}`}
        buttonClassName={`p-lb-thumb${has ? '' : ' is-empty'}`}
        trigger={
          busy ? <i className="fa-solid fa-spinner fa-spin" /> :
          has ? <Image src={url} alt="" fill sizes="96px" style={{ objectFit: 'cover' }} /> :
          <i className="fa-solid fa-camera" />
        }
      >
        {close => (
          <>
            <button type="button" className="p-menu-item" onClick={() => { close(); triggerPhotoUpload(colId) }}>
              <i className="fa-solid fa-camera" /> {has ? 'Andere foto kiezen' : 'Foto toevoegen'}
            </button>
            {has && (
              <a className="p-menu-item" href={url} target="_blank" rel="noreferrer" onClick={close}>
                <i className="fa-regular fa-image" /> Foto bekijken
              </a>
            )}
            {has && (
              <button type="button" className="p-menu-item p-menu-item--danger" onClick={() => { close(); handleRemovePhoto(colId) }}>
                <i className="fa-regular fa-trash-can" /> Foto verwijderen
              </button>
            )}
          </>
        )}
      </PopoverMenu>
    )
  }

  function renderLeaderRow(leader: Leader, col: LeidingbeheerTak, index: number, showPhone = false, grlBadge = true) {
    const isDragging = draggedItem?.leader.id === leader.id
    // In de groepsleidingsectie niet slepen: de index daar hoort niet bij de tak-kolom.
    const draggable = !showPhone
    return (
      <li
        key={leader.id || `${col}-${index}`}
        className={`p-lb-row${isDragging ? ' is-dragging' : ''}`}
        draggable={draggable}
        onDragStart={draggable ? e => handleDragStart(e, leader, col, index) : undefined}
        onDragEnd={() => { setDraggedItem(null); setDragOverCol(null) }}
        onDragOver={draggable ? e => { e.preventDefault(); e.stopPropagation(); handleDragOverColumn(e, col) } : undefined}
        onDrop={draggable ? e => { e.preventDefault(); e.stopPropagation(); handleDrop(e, col, index) } : undefined}
      >
        {draggable && <i className="fa-solid fa-grip-vertical p-lb-grip" aria-hidden="true" />}
        <button type="button" className="p-lb-main" onClick={() => openEditLeaderModal(leader, col)} title="Bewerken">
          <span className="p-lb-name">
            <span className="p-truncate">{leader.name}</span>
            {grlBadge && leader.is_groepsleiding && <span className="p-badge p-lb-grl" title="Ook groepsleiding">GRL</span>}
          </span>
          {(leader.totem || (showPhone && leader.phone)) && (
            <span className="p-lb-sub">
              {leader.totem && <span className="p-truncate" style={{ fontStyle: 'italic' }}>{leader.totem}</span>}
              {showPhone && leader.phone && <span className="p-lb-phone"><i className="fa-solid fa-phone" /> {leader.phone}</span>}
            </span>
          )}
        </button>
        <i className="fa-solid fa-pen p-lb-edit" aria-hidden="true" />
      </li>
    )
  }

  return (
    <div className="p-page">
      <input type="file" ref={fileInputRef} onChange={handlePhotoFileChange} accept="image/*,.heic,.heif" hidden />

      <TopbarActions>
        <button type="button" className="p-btn p-btn--primary" onClick={() => openAddLeaderModal('kapoenen')} title="Nieuwe leiding toevoegen">
          <IconLabel icon="fa-solid fa-user-plus" label="Leiding toevoegen" />
        </button>
      </TopbarActions>

      <p className="p-section-sub p-hide-touch" style={{ margin: 0 }}>
        Sleep leiding naar een andere tak of naar Opslag, of klik op een naam om te bewerken. Wijzigingen staan pas online na <strong>Opslaan</strong>.
      </p>
      <p className="p-section-sub p-show-touch" style={{ margin: 0 }}>
        Tik op een naam om te bewerken of naar een andere tak te verplaatsen. Wijzigingen staan pas online na <strong>Opslaan</strong>.
      </p>

      {/* Groepsleiding */}
      <section className="p-card p-lb-col" style={{ ['--tak' as string]: 'var(--color-primary, #650B19)' }}>
        <header className="p-lb-head">
          {renderPhotoThumb('groepsleiding', 'groepsleiding')}
          <h2 className="p-section-title">Groepsleiding <span className="p-badge p-badge--neutral">{groepsleidingMembers.length}</span></h2>
          <button type="button" className="p-btn p-btn--ghost p-btn--sm" onClick={() => openAddLeaderModal('groepsleiding', true)} title="Groepsleiding toevoegen">
            <i className="fa-solid fa-plus" /><span className="p-hide-phone">Toevoegen</span>
          </button>
        </header>
        {groepsleidingMembers.length === 0 ? (
          <p className="p-section-sub" style={{ padding: '4px 16px 16px' }}>Nog geen groepsleiding ingesteld.</p>
        ) : (
          <ul className="p-lb-list p-lb-list--grid">
            {groepsleidingMembers.map(({ leader, branch }, index) => (
              renderLeaderRow(leader, branch, index, true, false)
            ))}
          </ul>
        )}
      </section>

      {/* Takken */}
      <div className="p-lb-takken">
        {ACTIVE_COLUMNS.map(col => {
          const list = columns[col.id] || []
          const isTarget = dragOverCol === col.id
          return (
            <section
              key={col.id}
              className={`p-card p-lb-col${isTarget ? ' is-target' : ''}`}
              style={{ ['--tak' as string]: col.color }}
              onDragOver={e => handleDragOverColumn(e, col.id)}
              onDragLeave={() => handleDragLeaveColumn(col.id)}
              onDrop={e => handleDrop(e, col.id)}
            >
              <header className="p-lb-head">
                {renderPhotoThumb(col.id, col.name)}
                <h2 className="p-section-title">{col.name} <span className="p-badge p-badge--neutral">{list.length}</span></h2>
                <button type="button" className="p-btn p-btn--ghost p-btn--sm p-btn--icon" onClick={() => openAddLeaderModal(col.id)} title={`Leiding toevoegen aan ${col.name}`} aria-label={`Leiding toevoegen aan ${col.name}`}>
                  <i className="fa-solid fa-plus" />
                </button>
              </header>
              {list.length === 0 ? (
                <p className="p-lb-empty">Geen leiding in deze tak</p>
              ) : (
                <ul className="p-lb-list">
                  {list.map((leader, index) => (
                    renderLeaderRow(leader, col.id, index)
                  ))}
                </ul>
              )}
            </section>
          )
        })}
      </div>

      {/* Opslag */}
      <section
        className={`p-card p-lb-col${dragOverCol === 'opslag' ? ' is-target' : ''}`}
        style={{ ['--tak' as string]: '#64748B' }}
        onDragOver={e => handleDragOverColumn(e, 'opslag')}
        onDragLeave={() => handleDragLeaveColumn('opslag')}
        onDrop={e => handleDrop(e, 'opslag')}
      >
        <header className="p-lb-head">
          <h2 className="p-section-title">Opslag <span className="p-badge p-badge--neutral">{(columns.opslag || []).length}</span></h2>
          <span className="p-section-sub p-hide-phone" style={{ margin: 0 }}>Leiding die stopt of pauzeert. Niet zichtbaar op de website.</span>
        </header>
        {(columns.opslag || []).length === 0 ? (
          <p className="p-lb-empty">Niemand in opslag.</p>
        ) : (
          <ul className="p-lb-list p-lb-list--grid">
            {(columns.opslag || []).map((leader, index) => (
              renderLeaderRow(leader, 'opslag', index)
            ))}
          </ul>
        )}
      </section>

      {/* Leiding toevoegen / bewerken */}
      {isEditModalOpen && editingLeader && (
        <PortaalModal
          title={isNewLeader ? 'Leiding toevoegen' : 'Leiding bewerken'}
          onClose={() => setIsEditModalOpen(false)}
          footer={
            <>
              {!isNewLeader && (
                <button
                  type="button"
                  className="p-btn p-btn--danger-ghost"
                  onClick={() => { setIsEditModalOpen(false); setDeleteConfirm({ col: editingTargetCol, leader: editingLeader }) }}
                >
                  <i className="fa-regular fa-trash-can" /> Verwijderen
                </button>
              )}
              <span className="p-modal-foot-spacer" />
              <button type="button" className="p-btn p-btn--ghost" onClick={() => setIsEditModalOpen(false)}>Annuleren</button>
              <button type="submit" form="leader-form" className="p-btn p-btn--primary">{isNewLeader ? 'Toevoegen' : 'Klaar'}</button>
            </>
          }
        >
          <form id="leader-form" onSubmit={handleSaveLeaderModal} className="p-form">
            <label className="p-field">
              <span className="p-field-label">Naam *</span>
              <input className="p-input" required autoFocus={isNewLeader} placeholder="Voornaam en naam" value={editingLeader.name} onChange={e => setEditingLeader({ ...editingLeader, name: e.target.value })} />
            </label>
            <label className="p-field">
              <span className="p-field-label">Totem</span>
              <input className="p-input" value={editingLeader.totem || ''} onChange={e => setEditingLeader({ ...editingLeader, totem: e.target.value })} />
            </label>
            <label className="p-field">
              <span className="p-field-label">Telefoonnummer</span>
              <input className="p-input" type="tel" inputMode="tel" placeholder="04xx xx xx xx" value={editingLeader.phone || ''} onChange={e => setEditingLeader({ ...editingLeader, phone: e.target.value })} />
            </label>
            <label className="p-field">
              <span className="p-field-label">Tak</span>
              <select className="p-input" value={editingTargetCol} onChange={e => setEditingTargetCol(e.target.value as LeidingbeheerTak)}>
                {LEADER_COLUMNS.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <label className="p-check">
              <input
                type="checkbox"
                checked={Boolean(editingLeader.is_groepsleiding || editingTargetCol === 'groepsleiding')}
                disabled={editingTargetCol === 'groepsleiding'}
                onChange={e => setEditingLeader({ ...editingLeader, is_groepsleiding: e.target.checked })}
              />
              <span>
                <strong>Ook groepsleiding</strong>
                <small>Verschijnt bij Groepsleiding bovenaan en op de contactpagina.</small>
              </span>
            </label>
          </form>
        </PortaalModal>
      )}

      {deleteConfirm && (
        <ConfirmDialog
          title="Leiding verwijderen"
          message={`${deleteConfirm.leader.name} verwijderen? Dit staat pas online na Opslaan.`}
          onConfirm={handleConfirmDelete}
          onCancel={() => setDeleteConfirm(null)}
        />
      )}

      <SaveBar
        visible={hasUnsavedChanges}
        saving={saving}
        onSave={handleSaveToBackend}
        onCancel={handleDiscardChanges}
        saveLabel="Opslaan"
      />

      <PortaalToast toast={toastMessage} onClose={() => setToastMessage(null)} />
    </div>
  )
}
