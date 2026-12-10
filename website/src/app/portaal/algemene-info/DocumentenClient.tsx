'use client'

import { useState, useEffect, useMemo } from 'react'
import { PortalResource } from '@/lib/types'
import ConfirmDialog from '../_components/ConfirmDialog'
import PortaalToast, { ToastState } from '../_components/PortaalToast'
import { EmptyState, IconLabel, PopoverMenu, PortaalModal, TopbarActions } from '../_components/ui'

// Categorieën bestaan enkel als waarde van `portal_resources.category`: een categorie
// is zichtbaar zolang er een item in zit. Uitzonderingen die altijd getoond worden:
//   - 'Algemeen': hier komen items van een verwijderde categorie terecht
//   - 'Groeps'  : enkel voor groepsleiding (afgeschermd in de pagina en de API)
// Beide kunnen niet hernoemd of verwijderd worden, en geen categorie mag 'Groeps' heten
// (anders zou gewone leiding die items plots niet meer zien).
const GENERAL_CATEGORY = 'Algemeen'
const GROEPS_CATEGORY = 'Groeps'

function isReservedCategory(name: string): boolean {
  const n = name.trim().toLowerCase()
  return n === GENERAL_CATEGORY.toLowerCase() || n === GROEPS_CATEGORY.toLowerCase()
}

async function readError(res: Response, fallback: string): Promise<string> {
  const data = await res.json().catch(() => null)
  return (data && typeof data.error === 'string' && data.error) || fallback
}

interface Props {
  initialResources: PortalResource[]
  isGroepsleiding?: boolean
}

function ScoutsLelieIcon() {
  return (
    <svg width="1.15em" height="1.15em" viewBox="0 0 100 100" fill="currentColor" style={{ display: 'inline-block', verticalAlign: 'middle' }}>
      <path d="M50 8 C54 22 66 28 66 40 C66 48 59 55 50 55 C41 55 34 48 34 40 C34 28 46 22 50 8 Z" />
      <path d="M40 34 C28 30 17 37 18 49 C19 57 27 61 35 57 C43 53 45 43 40 34 Z" />
      <path d="M60 34 C72 30 83 37 82 49 C81 57 73 61 65 57 C57 53 55 43 60 34 Z" />
      <rect x="32" y="57" width="36" height="7" rx="3.5" />
      <path d="M44 64 C44 73 50 79 50 79 C50 79 56 73 56 64 Z" />
    </svg>
  )
}

function RenderIcon({ icon }: { icon: string }) {
  if (icon === 'scouts-lelie') {
    return <ScoutsLelieIcon />
  }
  if (icon === 'kampas') {
    return <i className="fa-solid fa-tent" />
  }
  if (icon === 'scouts-gidsen-vl') {
    return <i className="fa-solid fa-compass" />
  }
  return <i className={icon || 'fa-solid fa-file'} />
}

/** Weergavenaam van een categorie ("Groeps" heet in de interface "Groepsleiding"). */
function displayCategory(cat: string): string {
  return cat.toLowerCase() === GROEPS_CATEGORY.toLowerCase() ? 'Groepsleiding' : cat
}

function slug(cat: string): string {
  return 'cat-' + cat.toLowerCase().replace(/[^a-z0-9]+/g, '-')
}

function ResourceCard({
  item,
  showEditControls,
  onEdit,
  onDelete,
}: {
  item: PortalResource
  showEditControls: boolean
  onEdit: (item: PortalResource) => void
  onDelete: (item: PortalResource) => void
}) {
  const body = (
    <>
      <span className="p-doc-icon"><RenderIcon icon={item.icon} /></span>
      <span className="p-doc-text">
        <strong>{item.label}</strong>
        {item.description && <span>{item.description}</span>}
      </span>
    </>
  )
  return (
    <div className="p-doc">
      {item.url ? (
        <a href={item.url} target="_blank" rel="noopener noreferrer" className="p-doc-link">
          {body}
          {!showEditControls && <i className="fa-solid fa-arrow-up-right-from-square p-doc-ext" aria-hidden="true" />}
        </a>
      ) : (
        <div className="p-doc-link">{body}</div>
      )}
      {showEditControls && (
        <PopoverMenu label={`Acties voor ${item.label}`}>
          {close => (
            <>
              <button type="button" className="p-menu-item" onClick={() => { close(); onEdit(item) }}>
                <i className="fa-solid fa-pen" /> Bewerken
              </button>
              <button type="button" className="p-menu-item p-menu-item--danger" onClick={() => { close(); onDelete(item) }}>
                <i className="fa-regular fa-trash-can" /> Verwijderen
              </button>
            </>
          )}
        </PopoverMenu>
      )}
    </div>
  )
}

const AVAILABLE_ICONS = [
  { id: 'scouts-lelie', label: 'Scouts Lelie' },
  { id: 'kampas', label: 'Kampas' },
  { id: 'scouts-gidsen-vl', label: 'Groepsadmin / SGV' },
  { id: 'fa-solid fa-file', label: 'Document' },
  { id: 'fa-solid fa-file-pdf', label: 'PDF Bestand' },
  { id: 'fa-solid fa-file-excel', label: 'Excel / Sheet' },
  { id: 'fa-solid fa-file-word', label: 'Word Document' },
  { id: 'fa-solid fa-link', label: 'Link / Externe Site' },
  { id: 'fa-solid fa-folder', label: 'Map / Drive' },
  { id: 'fa-brands fa-google-drive', label: 'Google Drive' },
  { id: 'fa-brands fa-facebook', label: 'Facebook' },
  { id: 'fa-solid fa-users-gear', label: 'Administratie' },
  { id: 'fa-solid fa-tent', label: 'Kamp' },
  { id: 'fa-solid fa-clipboard-check', label: 'Checklist' },
  { id: 'fa-solid fa-calculator', label: 'Kasboek' },
  { id: 'fa-solid fa-receipt', label: 'Afrekening' },
  { id: 'fa-solid fa-file-pen', label: 'Spelvoorbereiding' },
  { id: 'fa-solid fa-list-check', label: 'Spel Checklist' },
  { id: 'fa-solid fa-lightbulb', label: 'Spelideeën' },
  { id: 'fa-solid fa-notes-medical', label: 'Medische Fiche' },
  { id: 'fa-solid fa-phone-volume', label: 'Noodnummers' },
  { id: 'fa-solid fa-shield-halved', label: 'Veiligheid' },
  { id: 'fa-solid fa-calendar-days', label: 'Agenda' },
  { id: 'fa-solid fa-location-dot', label: 'Locatie' },
  { id: 'fa-solid fa-graduation-cap', label: 'Vorming' },
  { id: 'fa-solid fa-utensils', label: 'Kookploeg' },
  { id: 'fa-solid fa-bus', label: 'Transport' },
  { id: 'fa-solid fa-shirt', label: 'Uniform' },
  { id: 'fa-solid fa-bullhorn', label: 'Aankondiging' },
  { id: 'fa-solid fa-coins', label: 'Lidgeld' },
]

function IconPickerGrid({ selectedIcon, onSelect }: { selectedIcon: string; onSelect: (icon: string) => void }) {
  return (
    <div className="p-icon-picker">
      {AVAILABLE_ICONS.map(item => (
        <button
          key={item.id}
          type="button"
          title={item.label}
          aria-label={item.label}
          aria-pressed={selectedIcon === item.id}
          className={selectedIcon === item.id ? 'is-active' : ''}
          onClick={() => onSelect(item.id)}
        >
          <RenderIcon icon={item.id} />
        </button>
      ))}
    </div>
  )
}

function ResourceModal({
  item,
  categories,
  defaultCategory,
  saving,
  onSave,
  onClose,
}: {
  item: PortalResource | null
  categories: string[]
  defaultCategory: string
  saving: boolean
  onSave: (data: Partial<PortalResource>) => void
  onClose: () => void
}) {
  const [label, setLabel] = useState(item?.label || '')
  const [url, setUrl] = useState(item?.url || '')
  const [description, setDescription] = useState(item?.description || '')
  const [category, setCategory] = useState(item?.category || defaultCategory)
  const [icon, setIcon] = useState(item?.icon || 'fa-solid fa-file')

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    let formattedUrl = url.trim()
    if (formattedUrl && !/^https?:\/\//i.test(formattedUrl) && !/^mailto:/i.test(formattedUrl)) {
      formattedUrl = `https://${formattedUrl}`
    }
    onSave({ label: label.trim(), url: formattedUrl, description: description.trim(), category, icon, type: item?.type || 'document' })
  }

  return (
    <PortaalModal
      title={item ? 'Document of link bewerken' : 'Nieuw document of link'}
      onClose={onClose}
      footer={
        <>
          <span className="p-modal-foot-spacer" />
          <button type="button" className="p-btn p-btn--ghost" onClick={onClose}>Annuleren</button>
          <button type="submit" form="resource-form" className="p-btn p-btn--primary" disabled={saving}>{saving ? 'Bezig…' : 'Opslaan'}</button>
        </>
      }
    >
      <form id="resource-form" onSubmit={handleSubmit} className="p-form">
        <label className="p-field">
          <span className="p-field-label">Titel *</span>
          <input className="p-input" value={label} onChange={e => setLabel(e.target.value)} required placeholder="bv. Kampgids 2026" />
        </label>
        <label className="p-field">
          <span className="p-field-label">Link</span>
          <input className="p-input" value={url} onChange={e => setUrl(e.target.value)} placeholder="https://… of www.voorbeeld.be" />
        </label>
        <label className="p-field">
          <span className="p-field-label">Beschrijving</span>
          <textarea className="p-input" rows={2} value={description} onChange={e => setDescription(e.target.value)} placeholder="Korte toelichting…" />
        </label>
        <label className="p-field">
          <span className="p-field-label">Categorie</span>
          <select className="p-input" value={category} onChange={e => setCategory(e.target.value)}>
            {categories.map(cat => <option key={cat} value={cat}>{displayCategory(cat)}</option>)}
          </select>
        </label>
        <div className="p-field">
          <span className="p-field-label">Icoon</span>
          <IconPickerGrid selectedIcon={icon} onSelect={setIcon} />
        </div>
      </form>
    </PortaalModal>
  )
}

function CategoryModal({
  oldName,
  onSave,
  onDelete,
  onClose,
}: {
  oldName: string | null
  onSave: (name: string) => void
  onDelete: (name: string) => void
  onClose: () => void
}) {
  const [name, setName] = useState(oldName || '')
  const [error, setError] = useState('')

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) return
    if (isReservedCategory(trimmed) && trimmed.toLowerCase() !== (oldName ?? '').toLowerCase()) {
      if (trimmed.toLowerCase() === GROEPS_CATEGORY.toLowerCase()) {
        setError(`"${GROEPS_CATEGORY}" is gereserveerd voor groepsleiding. Kies een andere naam.`)
        return
      }
    }
    onSave(trimmed)
  }

  return (
    <PortaalModal
      title={oldName ? 'Categorie wijzigen' : 'Nieuwe categorie'}
      size="sm"
      onClose={onClose}
      footer={
        <>
          {oldName && (
            <button type="button" className="p-btn p-btn--danger-ghost" onClick={() => onDelete(oldName)}>
              <i className="fa-regular fa-trash-can" /> Verwijderen
            </button>
          )}
          <span className="p-modal-foot-spacer" />
          <button type="button" className="p-btn p-btn--ghost" onClick={onClose}>Annuleren</button>
          <button type="submit" form="category-form" className="p-btn p-btn--primary">Opslaan</button>
        </>
      }
    >
      <form id="category-form" onSubmit={handleSubmit} className="p-form">
        <label className="p-field">
          <span className="p-field-label">Naam *</span>
          <input className="p-input" value={name} onChange={e => { setName(e.target.value); setError('') }} required maxLength={80} placeholder="bv. Kampen, Spellen, Financieel…" />
        </label>
        {error && <div role="alert" className="p-alert p-alert--danger"><i className="fa-solid fa-circle-exclamation" /><span>{error}</span></div>}
        {!oldName && <p className="p-field-hint">Een categorie wordt bewaard zodra er een item in staat.</p>}
      </form>
    </PortaalModal>
  )
}

export default function DocumentenClient({ initialResources, isGroepsleiding }: Props) {
  const [resources, setResources] = useState<PortalResource[]>(initialResources)
  const [editMode, setEditMode] = useState(false)
  const [toast, setToast] = useState<ToastState | null>(null)

  useEffect(() => {
    // Opruimen: vroeger werden verwijderde categorieën per browser hier bewaard.
    try { localStorage.removeItem('kriko_deleted_categories') } catch {}
  }, [])

  // Modal States
  const [itemModalOpen, setItemModalOpen] = useState(false)
  const [editingItem, setEditingItem] = useState<PortalResource | null>(null)
  const [defaultCatForNewItem, setDefaultCatForNewItem] = useState<string>(GENERAL_CATEGORY)

  const [categoryModalOpen, setCategoryModalOpen] = useState(false)
  const [editingCategoryOldName, setEditingCategoryOldName] = useState<string | null>(null)

  const [savingItem, setSavingItem] = useState(false)
  const [confirmDialog, setConfirmDialog] = useState<{ message: string; onConfirm: () => void } | null>(null)

  // Nieuwe, nog lege categorieën: enkel in deze sessie (een categorie wordt pas bewaard
  // als er een item in staat). Bewust NIET in localStorage: alles komt van de server.
  const [newEmptyCategories, setNewEmptyCategories] = useState<string[]>([])

  function notify(type: ToastState['type'], text: string) {
    setToast({ type, text })
  }

  const visibleResources = isGroepsleiding
    ? resources
    : resources.filter(r => (r.category || '').toLowerCase() !== GROEPS_CATEGORY.toLowerCase())

  // Exact de waarde uit de database (de API's hernoemen/verwijderen met een exacte match).
  const categoryOf = (r: PortalResource) => r.category || GENERAL_CATEGORY
  // Weergave: categorieën die enkel in hoofdletters verschillen ("Algemeen" en "ALGEMEEN")
  // vallen samen onder één naam. De eerste naam die we tegenkomen wint; "Algemeen" eerst.
  const canonical = (cat: string) => {
    const key = cat.trim().toLowerCase()
    if (key === GENERAL_CATEGORY.toLowerCase()) return GENERAL_CATEGORY
    if (key === GROEPS_CATEGORY.toLowerCase()) return GROEPS_CATEGORY
    return canonicalNames.get(key) ?? cat
  }
  const canonicalNames = new Map<string, string>()
  for (const r of resources) {
    const c = categoryOf(r)
    if (!canonicalNames.has(c.trim().toLowerCase())) canonicalNames.set(c.trim().toLowerCase(), c)
  }

  const nonGroepsCategories = Array.from(new Set([
    GENERAL_CATEGORY,
    ...visibleResources.map(r => canonical(categoryOf(r))),
    ...newEmptyCategories,
  ])).filter(c => c.toLowerCase() !== GROEPS_CATEGORY.toLowerCase())

  const allCategoriesList = isGroepsleiding
    ? [GROEPS_CATEGORY, ...nonGroepsCategories]
    : nonGroepsCategories

  const categoriesMap = allCategoriesList.reduce((acc, cat) => {
    acc[cat] = visibleResources.filter(r => canonical(categoryOf(r)) === cat)
    return acc
  }, {} as Record<string, PortalResource[]>)

  const showEditControls = Boolean(isGroepsleiding && editMode)

  function openNewItemModal(cat?: string) {
    setEditingItem(null)
    setDefaultCatForNewItem(cat || GENERAL_CATEGORY)
    setItemModalOpen(true)
  }

  function openEditItemModal(item: PortalResource) {
    setEditingItem(item)
    setItemModalOpen(true)
  }

  function openCategoryModal() {
    setEditingCategoryOldName(null)
    setCategoryModalOpen(true)
  }

  function openEditCategoryModal(oldName: string) {
    if (isReservedCategory(oldName)) return
    setEditingCategoryOldName(oldName)
    setCategoryModalOpen(true)
  }

  async function handleSaveItem(formData: Partial<PortalResource>) {
    if (savingItem) return
    setSavingItem(true)
    try {
      const payload = {
        type: editingItem?.type || 'document',
        ...formData,
      }
      const res = editingItem
        ? await fetch(`/api/admin/portal-resources/${editingItem.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          })
        : await fetch('/api/admin/portal-resources', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          })

      if (!res.ok) {
        notify('error', await readError(res, 'Opslaan mislukt. Probeer het opnieuw.'))
        return
      }

      const saved = await res.json() as PortalResource
      setResources(prev => editingItem
        ? prev.map(r => (r.id === saved.id ? saved : r))
        : [...prev, saved])
      // De categorie heeft nu een item en komt dus van de server.
      setNewEmptyCategories(prev => prev.filter(c => c !== categoryOf(saved)))
      setItemModalOpen(false)
      notify('success', editingItem ? `"${saved.label}" bijgewerkt.` : `"${saved.label}" toegevoegd.`)
    } catch (err) {
      console.error(err)
      notify('error', 'Netwerkfout bij opslaan. Probeer het opnieuw.')
    } finally {
      setSavingItem(false)
    }
  }

  function requestDeleteItem(item: PortalResource) {
    setConfirmDialog({
      message: `Weet je zeker dat je "${item.label}" wilt verwijderen?`,
      onConfirm: async () => {
        setConfirmDialog(null)
        try {
          const res = await fetch(`/api/admin/portal-resources/${item.id}`, { method: 'DELETE' })
          if (!res.ok) {
            notify('error', await readError(res, 'Verwijderen mislukt.'))
            return
          }
          setResources(prev => prev.filter(r => r.id !== item.id))
          notify('success', `"${item.label}" verwijderd.`)
        } catch (err) {
          console.error(err)
          notify('error', 'Netwerkfout bij verwijderen.')
        }
      },
    })
  }

  async function handleSaveCategory(name: string) {
    // Bestaat de categorie al (hoofdletters negeren)? Dan die naam gebruiken.
    const existing = allCategoriesList.find(c => c.toLowerCase() === name.toLowerCase())

    if (editingCategoryOldName) {
      const oldName = editingCategoryOldName
      const newName = existing ?? name
      if (newName === oldName) {
        setCategoryModalOpen(false)
        return
      }
      try {
        // Alle schrijfwijzen van deze categorie meenemen (de API hernoemt op exacte naam).
        const variants = Array.from(new Set(resources.map(categoryOf).filter(c => canonical(c) === oldName)))
        for (const variant of variants.length > 0 ? variants : [oldName]) {
          const res = await fetch('/api/admin/portal-resources/rename-category', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ oldCategory: variant, newCategory: newName }),
          })
          if (!res.ok) {
            notify('error', await readError(res, 'Hernoemen mislukt.'))
            return
          }
        }
        setResources(prev => prev.map(r => (canonical(categoryOf(r)) === oldName ? { ...r, category: newName } : r)))
        setNewEmptyCategories(prev => prev.map(c => (c === oldName ? newName : c)))
        setCategoryModalOpen(false)
        notify('success', `Categorie "${oldName}" hernoemd naar "${newName}".`)
      } catch (err) {
        console.error(err)
        notify('error', 'Netwerkfout bij hernoemen.')
      }
      return
    }

    if (existing) {
      notify('info', `De categorie "${existing}" bestaat al.`)
    } else {
      setNewEmptyCategories(prev => [...prev, name])
      notify('success', `Categorie "${name}" aangemaakt. Voeg er een item aan toe om ze te bewaren.`)
    }
    setCategoryModalOpen(false)
  }

  function handleDeleteCategory(name: string) {
    if (isReservedCategory(name)) return
    setCategoryModalOpen(false)

    // Nog lege categorie (enkel lokaal): gewoon weghalen.
    if (!resources.some(r => canonical(categoryOf(r)) === name)) {
      setNewEmptyCategories(prev => prev.filter(c => c !== name))
      notify('success', `Categorie "${name}" verwijderd.`)
      return
    }

    setConfirmDialog({
      message: `Weet je zeker dat je de categorie "${name}" wilt verwijderen? De items erin worden verplaatst naar "${GENERAL_CATEGORY}".`,
      onConfirm: async () => {
        setConfirmDialog(null)
        try {
          const variants = Array.from(new Set(resources.map(categoryOf).filter(c => canonical(c) === name)))
          for (const variant of variants.length > 0 ? variants : [name]) {
            const res = await fetch('/api/admin/portal-resources/delete-category', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ category: variant }),
            })
            if (!res.ok) {
              notify('error', await readError(res, 'Categorie verwijderen mislukt.'))
              return
            }
          }
          setResources(prev => prev.map(r => (canonical(categoryOf(r)) === name ? { ...r, category: GENERAL_CATEGORY } : r)))
          setNewEmptyCategories(prev => prev.filter(c => c !== name))
          notify('success', `Categorie "${name}" verwijderd. De items staan nu onder "${GENERAL_CATEGORY}".`)
        } catch (err) {
          console.error(err)
          notify('error', 'Netwerkfout bij verwijderen van de categorie.')
        }
      },
    })
  }

  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const sections = useMemo(() => {
    return Object.entries(categoriesMap)
      .map(([cat, items]) => [cat, q ? items.filter(i => `${i.label} ${i.description ?? ''}`.toLowerCase().includes(q)) : items] as const)
      .filter(([cat, items]) => items.length > 0 || (!q && (showEditControls || cat === GROEPS_CATEGORY)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resources, newEmptyCategories, q, showEditControls, isGroepsleiding])

  return (
    <div className="p-page">
      {isGroepsleiding && (
        <TopbarActions>
          {editMode && (
            <>
              <button type="button" className="p-btn p-btn--secondary" onClick={openCategoryModal} title="Nieuwe categorie">
                <IconLabel icon="fa-solid fa-folder-plus" label="Categorie" />
              </button>
              <button type="button" className="p-btn p-btn--secondary" onClick={() => openNewItemModal()} title="Nieuw item">
                <IconLabel icon="fa-solid fa-plus" label="Item" />
              </button>
            </>
          )}
          <button
            type="button"
            className={`p-btn ${editMode ? 'p-btn--primary' : 'p-btn--secondary'}`}
            onClick={() => setEditMode(!editMode)}
            title={editMode ? 'Klaar met bewerken' : 'Documenten bewerken'}
          >
            <IconLabel icon={editMode ? 'fa-solid fa-check' : 'fa-solid fa-pen'} label={editMode ? 'Klaar' : 'Bewerken'} />
          </button>
        </TopbarActions>
      )}

      <div className="p-toolbar">
        <div className="p-search">
          <i className="fa-solid fa-magnifying-glass" aria-hidden="true" />
          <input
            className="p-input"
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Zoek een document of link…"
            aria-label="Zoeken in documenten"
          />
        </div>
        {!q && sections.length > 2 && (
          <div className="p-chips p-hide-phone" aria-label="Spring naar categorie">
            {sections.map(([cat]) => (
              <a key={cat} href={`#${slug(cat)}`} className="p-chip">
                {cat === GROEPS_CATEGORY && <i className="fa-solid fa-lock" aria-hidden="true" />}
                {displayCategory(cat)}
              </a>
            ))}
          </div>
        )}
      </div>

      {q && sections.length === 0 && (
        <EmptyState
          icon="fa-solid fa-magnifying-glass"
          title={`Niets gevonden voor "${query}"`}
          action={<button type="button" className="p-btn p-btn--secondary p-btn--sm" onClick={() => setQuery('')}>Zoekterm wissen</button>}
        />
      )}

      {sections.map(([catName, items]) => {
        const isGroeps = catName === GROEPS_CATEGORY
        return (
          <section key={catName} id={slug(catName)} className="p-section p-doc-section">
            <div className="p-section-head">
              <h2 className="p-section-title">
                {displayCategory(catName)}
                <span className="p-badge p-badge--neutral">{items.length}</span>
                {isGroeps && <span className="p-badge"><i className="fa-solid fa-lock" /> Alleen groepsleiding</span>}
              </h2>
              {showEditControls && (
                <div className="p-row">
                  {!isReservedCategory(catName) && (
                    <button type="button" className="p-btn p-btn--ghost p-btn--sm" onClick={() => openEditCategoryModal(catName)}>
                      <i className="fa-solid fa-pen" /> Wijzigen
                    </button>
                  )}
                  <button type="button" className="p-btn p-btn--ghost p-btn--sm" onClick={() => openNewItemModal(catName)}>
                    <i className="fa-solid fa-plus" /> Item
                  </button>
                </div>
              )}
            </div>
            {items.length === 0 ? (
              <p className="p-section-sub">
                {isGroeps
                  ? 'Nog geen documenten of links voor groepsleiding.'
                  : newEmptyCategories.includes(catName)
                    ? 'Nog leeg. Voeg een item toe, anders verdwijnt de categorie als je de pagina herlaadt.'
                    : 'Nog geen documenten in deze categorie.'}
              </p>
            ) : (
              <div className="p-grid p-grid--3">
                {items.map(item => (
                  <ResourceCard
                    key={item.id}
                    item={item}
                    showEditControls={showEditControls}
                    onEdit={openEditItemModal}
                    onDelete={requestDeleteItem}
                  />
                ))}
              </div>
            )}
          </section>
        )
      })}

      {itemModalOpen && (
        <ResourceModal
          item={editingItem}
          categories={allCategoriesList}
          defaultCategory={defaultCatForNewItem}
          saving={savingItem}
          onSave={handleSaveItem}
          onClose={() => setItemModalOpen(false)}
        />
      )}

      {categoryModalOpen && (
        <CategoryModal
          oldName={editingCategoryOldName}
          onSave={handleSaveCategory}
          onDelete={handleDeleteCategory}
          onClose={() => setCategoryModalOpen(false)}
        />
      )}

      {confirmDialog && (
        <ConfirmDialog
          message={confirmDialog.message}
          onConfirm={confirmDialog.onConfirm}
          onCancel={() => setConfirmDialog(null)}
        />
      )}

      <PortaalToast toast={toast} onClose={() => setToast(null)} />
    </div>
  )
}
