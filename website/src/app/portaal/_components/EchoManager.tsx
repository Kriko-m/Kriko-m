'use client'

import { useState, useRef } from 'react'
import { Echo } from '@/lib/types'
import { TAK_NAMEN, MAANDEN } from '@/lib/constants'
import ConfirmDialog from './ConfirmDialog'
import PortaalToast, { ToastState } from './PortaalToast'
import { EmptyState, IconLabel, PortaalModal, Tabs, TopbarActions } from './ui'

const WERKJAAR_MAANDEN = [
  { monthNum: 9, label: 'September' },
  { monthNum: 10, label: 'Oktober' },
  { monthNum: 11, label: 'November' },
  { monthNum: 12, label: 'December' },
  { monthNum: 1, label: 'Januari' },
  { monthNum: 2, label: 'Februari' },
  { monthNum: 3, label: 'Maart' },
  { monthNum: 4, label: 'April' },
  { monthNum: 5, label: 'Mei' },
  { monthNum: 6, label: 'Juni' },
  { monthNum: 7, label: 'Juli' },
  { monthNum: 8, label: 'Augustus' },
]

// EXACTLY 4 TAKKEN: Kapoenen, Welpen, Jonggivers, Givers
const FOUR_TAKKEN = ['kapoenen', 'welpen', 'jonggivers', 'givers']

/**
 * Standaardjaar voor een gekozen Echo-maand: het jaar waarin die maand het dichtst bij
 * vandaag ligt (tot 3 maanden terug, tot 8 maanden vooruit). In december 2026 wordt
 * "Januari" dus 2027, terwijl een late upload van "November" 2026 blijft.
 */
function defaultEchoYear(month: number, now: Date = new Date()): number {
  const year = now.getFullYear()
  const diff = month - (now.getMonth() + 1)
  if (diff < -3) return year + 1
  if (diff > 8) return year - 1
  return year
}

function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return ''
  if (bytes < 1024 * 1024) {
    return `${Math.round(bytes / 1024)} KB`
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

interface Props {
  initialEchos: Echo[]
  isGroepsleiding?: boolean
}

export default function EchoManager({ initialEchos, isGroepsleiding = false }: Props) {
  const [activeTak, setActiveTak] = useState('kapoenen')
  const [echos, setEchos] = useState<Echo[]>(initialEchos)
  const [loading, setLoading] = useState(false)
  const [toast, setToast] = useState<ToastState | null>(null)
  const [confirmDialog, setConfirmDialog] = useState<{ message: string; onConfirm: () => void } | null>(null)
  const [uploadOpen, setUploadOpen] = useState(false)

  // Upload Form State (Left Column)
  const currentYear = new Date().getFullYear()
  const currentMonth = new Date().getMonth() + 1
  const [uploadMonth, setUploadMonth] = useState<number>(currentMonth)
  const [uploadYear, setUploadYear] = useState<number>(() => defaultEchoYear(currentMonth))
  const [echoDroppedFile, setEchoDroppedFile] = useState<File | null>(null)
  const [echoDragOver, setEchoDragOver] = useState(false)
  const echoFileInputRef = useRef<HTMLInputElement>(null)

  const [uploadFlash, setUploadFlash] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null)
  const uploadFlashTimeoutRef = useRef<NodeJS.Timeout | null>(null)

  function showFlash(msg: string, type: 'success' | 'error' = 'success') {
    setToast({ text: msg, type })
  }

  function showUploadFlash(msg: string, type: 'success' | 'error' | 'info' = 'success') {
    if (uploadFlashTimeoutRef.current) clearTimeout(uploadFlashTimeoutRef.current)
    setUploadFlash({ message: msg, type })
    const duration = type === 'error' ? 9000 : 4500
    uploadFlashTimeoutRef.current = setTimeout(() => setUploadFlash(null), duration)
  }


  function validateAndSetEchoFile(f: File) {
    const isPdf = f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')
    if (!isPdf) {
      showUploadFlash('Enkel PDF bestanden (.pdf) zijn toegestaan.', 'error')
      return false
    }

    const sizeMB = f.size / (1024 * 1024)
    if (sizeMB > 25) {
      showUploadFlash(`Het gekozen bestand is te groot (${sizeMB.toFixed(1)} MB). Het maximum is 25 MB.`, 'error')
      return false
    }

    setEchoDroppedFile(f)
    return true
  }

  async function handleUploadEchoSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setLoading(true)

    const file = echoDroppedFile
    if (!file || !file.size) {
      showUploadFlash('Selecteer a.u.b. eerst een PDF bestand.', 'error')
      setLoading(false)
      return
    }

    const sizeMB = file.size / (1024 * 1024)
    if (sizeMB > 25) {
      showUploadFlash(`Het gekozen bestand is te groot (${sizeMB.toFixed(1)} MB). Het maximum is 25 MB.`, 'error')
      setLoading(false)
      return
    }

    const alreadyExists = echos.some(
      echo => echo.tak === activeTak && echo.month === uploadMonth && echo.year === uploadYear
    )

    if (alreadyExists) {
      const maandLabel = WERKJAAR_MAANDEN.find(m => m.monthNum === uploadMonth)?.label || uploadMonth
      showUploadFlash(isGroepsleiding
        ? `Er bestaat al een Kriko Echo voor ${maandLabel} ${uploadYear}. Verwijder eerst de bestaande Echo.`
        : `Er bestaat al een Kriko Echo voor ${maandLabel} ${uploadYear}. Vraag groepsleiding om de bestaande Echo te verwijderen.`, 'error')
      setLoading(false)
      return
    }

    try {
      // Stap 1: Vraag een veilige signed upload URL aan bij de server
      const urlRes = await fetch('/api/admin/echos/upload-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tak: activeTak,
          month: uploadMonth,
          year: uploadYear,
          fileSize: file.size,
          fileName: file.name,
        }),
      })

      if (!urlRes.ok) {
        let errorMsg = `Initialisatie van upload mislukt (HTTP ${urlRes.status})`
        try {
          const errData = await urlRes.json()
          if (errData?.error) errorMsg = errData.error
        } catch {
          const text = await urlRes.text().catch(() => '')
          if (text) errorMsg = `Serverfout (${urlRes.status}): ${text.slice(0, 160)}`
        }
        showUploadFlash(errorMsg, 'error')
        setLoading(false)
        return
      }

      const { signedUrl, filename, title } = await urlRes.json()

      // Stap 2: Upload bestand rechtstreeks naar Supabase Storage (bypasst Vercel serverless limiet)
      const uploadRes = await fetch(signedUrl, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/pdf',
        },
        body: file,
      })

      if (!uploadRes.ok) {
        let uploadError = `Upload naar opslag mislukt (HTTP ${uploadRes.status}: ${uploadRes.statusText || 'Fout'})`
        try {
          const upErrData = await uploadRes.json()
          if (upErrData?.message || upErrData?.error) {
            uploadError = `Opslagfout: ${upErrData.message || upErrData.error}`
          }
        } catch {
          const text = await uploadRes.text().catch(() => '')
          if (text) uploadError = `Opslagfout (${uploadRes.status}): ${text.slice(0, 160)}`
        }
        showUploadFlash(uploadError, 'error')
        setLoading(false)
        return
      }

      // Stap 3: Registreer de geüploade Echo in de database
      const registerRes = await fetch('/api/admin/echos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          tak: activeTak,
          month: uploadMonth,
          year: uploadYear,
          filename,
        }),
      })

      if (!registerRes.ok) {
        let regError = `Fout bij registreren in database (HTTP ${registerRes.status})`
        try {
          const regData = await registerRes.json()
          if (regData?.error) regError = regData.error
        } catch {
          const text = await registerRes.text().catch(() => '')
          if (text) regError = `Databasefout (${registerRes.status}): ${text.slice(0, 160)}`
        }
        showUploadFlash(regError, 'error')
        setLoading(false)
        return
      }

      const newEcho = await registerRes.json()
      setEchos(prev => [{ ...newEcho, file_size: file.size }, ...prev])
      setEchoDroppedFile(null)
      setUploadOpen(false)
      showFlash(isGroepsleiding ? 'Echo geüpload en gepubliceerd.' : 'Echo geüpload. Groepsleiding keurt ze nog goed.')
    } catch (err: unknown) {
      console.error('Upload catch error:', err)
      const errorText = err instanceof Error ? err.message : String(err)
      showUploadFlash(`Netwerkfout bij uploaden: ${errorText}`, 'error')
    } finally {
      setLoading(false)
    }
  }

  async function handleApproveEcho(id: string) {
    try {
      const res = await fetch(`/api/admin/echos/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ approved: true }),
      })
      const updated = await res.json().catch(() => null)
      if (res.ok && updated && !updated.error) {
        setEchos(prev => prev.map(e => e.id === id ? { ...e, approved: true } : e))
        showFlash('Echo goedgekeurd en gepubliceerd!')
      } else {
        showFlash(updated?.error || 'Fout bij goedkeuren.', 'error')
      }
    } catch (err) {
      console.error('Approve Echo error:', err)
      showFlash('Netwerkfout bij goedkeuren.', 'error')
    }
  }

  // Verwijderen mag enkel groepsleiding (ook afgedwongen in de API).
  function handleDeleteEcho(id: string) {
    if (!isGroepsleiding) return
    setConfirmDialog({
      message: 'Wil je deze Echo definitief verwijderen?',
      onConfirm: async () => {
        setConfirmDialog(null)
        try {
          const res = await fetch(`/api/admin/echos/${id}`, { method: 'DELETE' })
          if (res.ok) {
            setEchos(prev => prev.filter(e => e.id !== id))
            showFlash('Echo verwijderd.')
          } else {
            const err = await res.json().catch(() => null)
            showFlash(err?.error || 'Fout bij verwijderen.', 'error')
          }
        } catch (err) {
          console.error('Delete Echo error:', err)
          showFlash('Netwerkfout bij verwijderen.', 'error')
        }
      },
    })
  }

  const now = new Date()
  const thisMonth = now.getMonth() + 1
  const thisYear = now.getFullYear()
  const pdfUrl = (echo: Echo) => `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/echos/${echo.file_name}`
  const teKeuren = echos.filter(e => !e.approved)
  const archief = echos.filter(e => e.tak === activeTak && e.approved)

  function openUpload(tak?: string) {
    if (tak) setActiveTak(tak)
    setUploadMonth(thisMonth)
    setUploadYear(defaultEchoYear(thisMonth))
    setEchoDroppedFile(null)
    setUploadFlash(null)
    setUploadOpen(true)
  }

  function renderEchoRow(echo: Echo, pending = false) {
    return (
      <li key={echo.id} className="p-echo-row">
        <a href={pdfUrl(echo)} target="_blank" rel="noreferrer" className="p-echo-link" title="PDF openen">
          <i className="fa-solid fa-file-pdf" aria-hidden="true" />
          <span className="p-echo-name">
            {pending && <span className="p-chip-dot" style={{ ['--chip-color' as string]: `var(--color-${echo.tak})` }} />}
            {pending && `${TAK_NAMEN[echo.tak]} · `}
            <span style={{ textTransform: 'capitalize' }}>{MAANDEN[echo.month]} {echo.year}</span>
          </span>
          {echo.file_size ? <span className="p-muted" style={{ fontSize: '0.8rem' }}>{formatFileSize(echo.file_size)}</span> : null}
        </a>
        {pending && isGroepsleiding && (
          <button type="button" className="p-btn p-btn--primary p-btn--sm" onClick={() => handleApproveEcho(echo.id)}>
            <i className="fa-solid fa-check" /> Goedkeuren
          </button>
        )}
        {pending && !isGroepsleiding && <span className="p-badge"><i className="fa-regular fa-clock" /> Wacht op goedkeuring</span>}
        {isGroepsleiding && (
          <button type="button" className="p-btn p-btn--ghost p-btn--sm p-btn--icon p-echo-delete" onClick={() => handleDeleteEcho(echo.id)} aria-label="Echo verwijderen" title="Verwijderen">
            <i className="fa-regular fa-trash-can" />
          </button>
        )}
      </li>
    )
  }

  return (
    <div className="p-page">
      <TopbarActions>
        <button type="button" className="p-btn p-btn--primary" onClick={() => openUpload()}>
          <IconLabel icon="fa-solid fa-upload" label="Echo uploaden" />
        </button>
      </TopbarActions>

      {/* Status van deze maand per tak */}
      <section className="p-section">
        <div className="p-section-head">
          <h2 className="p-section-title" style={{ textTransform: 'none' }}>Kriko Echo <span style={{ textTransform: 'capitalize' }}>{MAANDEN[thisMonth]}</span> {thisYear}</h2>
        </div>
        <div className="p-echo-tiles">
          {FOUR_TAKKEN.map(tak => {
            const echo = echos.find(e => e.tak === tak && e.month === thisMonth && e.year === thisYear)
            return (
              <div key={tak} className="p-card p-echo-tile" style={{ ['--tak' as string]: `var(--color-${tak})` }}>
                <div className="p-row" style={{ justifyContent: 'space-between' }}>
                  <strong className="p-row"><span className="p-chip-dot" style={{ ['--chip-color' as string]: `var(--color-${tak})` }} />{TAK_NAMEN[tak]}</strong>
                  {!echo ? (
                    <span className="p-badge p-badge--warning">Ontbreekt</span>
                  ) : echo.approved ? (
                    <span className="p-badge p-badge--success"><i className="fa-solid fa-check" /> Online</span>
                  ) : (
                    <span className="p-badge">Te keuren</span>
                  )}
                </div>
                {echo ? (
                  <a href={pdfUrl(echo)} target="_blank" rel="noreferrer" className="p-btn p-btn--secondary p-btn--sm p-btn--block">
                    <i className="fa-solid fa-file-pdf" /> Bekijken
                  </a>
                ) : (
                  <button type="button" className="p-btn p-btn--primary p-btn--sm p-btn--block" onClick={() => openUpload(tak)}>
                    <i className="fa-solid fa-upload" /> Uploaden
                  </button>
                )}
              </div>
            )
          })}
        </div>
      </section>

      {/* Nog goed te keuren (alle takken) */}
      {teKeuren.length > 0 && (
        <section className="p-card p-section">
          <div className="p-section-head">
            <h2 className="p-section-title">
              {isGroepsleiding ? 'Nog goed te keuren' : 'Wacht op goedkeuring door groepsleiding'}
              <span className="p-badge">{teKeuren.length}</span>
            </h2>
          </div>
          <ul className="p-echo-list">
            {teKeuren.map(echo => renderEchoRow(echo, true))}
          </ul>
        </section>
      )}

      {/* Archief per tak */}
      <section className="p-section">
        <div className="p-section-head">
          <h2 className="p-section-title">Archief</h2>
          <Tabs
            label="Tak"
            value={activeTak}
            onChange={setActiveTak}
            tabs={FOUR_TAKKEN.map(tak => ({ id: tak, label: TAK_NAMEN[tak], count: echos.filter(e => e.tak === tak && e.approved).length }))}
          />
        </div>
        {archief.length === 0 ? (
          <EmptyState icon="fa-regular fa-newspaper" title={`Nog geen edities voor de ${TAK_NAMEN[activeTak].toLowerCase()}`} />
        ) : (
          <ul className="p-card p-echo-list">
            {archief.map(echo => renderEchoRow(echo))}
          </ul>
        )}
      </section>

      {uploadOpen && (
        <PortaalModal
          title="Kriko Echo uploaden"
          onClose={() => { if (!loading) setUploadOpen(false) }}
          footer={
            <>
              <span className="p-modal-foot-spacer" />
              <button type="button" className="p-btn p-btn--ghost" onClick={() => setUploadOpen(false)} disabled={loading}>Annuleren</button>
              <button type="submit" form="echo-upload-form" className="p-btn p-btn--primary" disabled={loading || !echoDroppedFile} title={!echoDroppedFile ? 'Kies eerst een PDF' : undefined}>
                {loading ? <><i className="fa-solid fa-spinner fa-spin" /> Bezig…</> : <><i className="fa-solid fa-upload" /> Uploaden</>}
              </button>
            </>
          }
        >
          {uploadFlash && (
            <div role="alert" className={`p-alert ${uploadFlash.type === 'error' ? 'p-alert--danger' : 'p-alert--success'}`}>
              <i className={`fa-solid ${uploadFlash.type === 'error' ? 'fa-circle-exclamation' : 'fa-circle-check'}`} />
              <span>{uploadFlash.message}</span>
            </div>
          )}
          <form id="echo-upload-form" onSubmit={handleUploadEchoSubmit} className="p-form">
            <div className="p-field">
              <span className="p-field-label">Tak</span>
              <Tabs block label="Tak" value={activeTak} onChange={setActiveTak} tabs={FOUR_TAKKEN.map(tak => ({ id: tak, label: TAK_NAMEN[tak] }))} />
            </div>
            <div className="p-form-row">
              <label className="p-field">
                <span className="p-field-label">Maand</span>
                <select className="p-input" value={uploadMonth} onChange={e => { const m = Number(e.target.value); setUploadMonth(m); setUploadYear(defaultEchoYear(m)) }}>
                  {WERKJAAR_MAANDEN.map(m => <option key={m.monthNum} value={m.monthNum}>{m.label}</option>)}
                </select>
              </label>
              <label className="p-field">
                <span className="p-field-label">Jaar</span>
                <select className="p-input" value={uploadYear} onChange={e => setUploadYear(Number(e.target.value))}>
                  {[currentYear - 1, currentYear, currentYear + 1].map(y => <option key={y} value={y}>{y}</option>)}
                </select>
              </label>
            </div>
            <div
              className={`p-dropzone${echoDragOver ? ' is-over' : ''}${echoDroppedFile ? ' has-file' : ''}`}
              onClick={() => echoFileInputRef.current?.click()}
              onDragOver={e => { e.preventDefault(); setEchoDragOver(true) }}
              onDragLeave={() => setEchoDragOver(false)}
              onDrop={e => {
                e.preventDefault()
                setEchoDragOver(false)
                const f = e.dataTransfer.files?.[0]
                if (f) validateAndSetEchoFile(f)
              }}
              role="button"
              tabIndex={0}
              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); echoFileInputRef.current?.click() } }}
            >
              <i className={`fa-solid ${echoDroppedFile ? 'fa-file-pdf' : 'fa-cloud-arrow-up'}`} aria-hidden="true" />
              {echoDroppedFile ? (
                <>
                  <strong className="p-truncate" style={{ maxWidth: '100%' }}>{echoDroppedFile.name}</strong>
                  <span>{formatFileSize(echoDroppedFile.size)} · klik om een ander bestand te kiezen</span>
                </>
              ) : (
                <>
                  <strong>Kies een PDF of sleep ze hierheen</strong>
                  <span>Maximaal 25 MB</span>
                </>
              )}
              <input
                ref={echoFileInputRef}
                type="file"
                accept=".pdf,application/pdf"
                hidden
                onChange={e => { const f = e.target.files?.[0]; if (f) validateAndSetEchoFile(f); e.target.value = '' }}
              />
            </div>
            {!isGroepsleiding && <p className="p-field-hint">Na het uploaden keurt groepsleiding de Echo goed; daarna staat ze online.</p>}
          </form>
        </PortaalModal>
      )}

      {confirmDialog && (
        <ConfirmDialog
          title="Echo verwijderen"
          message={confirmDialog.message}
          onConfirm={confirmDialog.onConfirm}
          onCancel={() => setConfirmDialog(null)}
        />
      )}
      <PortaalToast toast={toast} onClose={() => setToast(null)} />
    </div>
  )
}
