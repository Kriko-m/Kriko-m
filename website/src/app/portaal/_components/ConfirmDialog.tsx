'use client'

import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { useScrollLock } from '@/lib/useScrollLock'
import { useEscapeKey } from './ui'

// Boven alle portaalvensters (.p-modal-overlay: 2000, menu's: 2100), onder de toast (99999).
const CONFIRM_Z_INDEX = 4000

interface Props {
  title?: string
  message: string
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
  showCancel?: boolean
  onConfirm: () => void
  onCancel?: () => void
}

export default function ConfirmDialog({
  title,
  message,
  confirmLabel = 'Verwijderen',
  cancelLabel = 'Annuleren',
  danger = true,
  showCancel = true,
  onConfirm,
  onCancel,
}: Props) {
  useScrollLock(true)
  const handleCancel = onCancel || onConfirm
  useEscapeKey(handleCancel)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter') { e.preventDefault(); onConfirm() }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onConfirm])

  if (typeof document === 'undefined') return null

  // Via een portal op <body>, zodat de dialoog altijd boven bovenbalk en andere vensters ligt.
  return createPortal(
    <div className="p-modal-overlay" style={{ zIndex: CONFIRM_Z_INDEX }} onClick={handleCancel}>
      <div className="p-modal p-modal--sm" role="alertdialog" aria-modal="true" onClick={e => e.stopPropagation()}>
        <div className="p-modal-body" style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 14, paddingTop: 24 }}>
          <div style={{ width: 38, height: 38, borderRadius: '50%', background: danger ? 'var(--p-danger-bg)' : 'var(--p-navy-soft)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <i className={`fa-solid ${danger ? 'fa-triangle-exclamation' : 'fa-circle-info'}`} style={{ color: danger ? 'var(--p-danger)' : 'var(--p-navy-2)' }} />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, paddingTop: 4 }}>
            {title && <h4 style={{ margin: 0, fontSize: '1rem', fontWeight: 800 }}>{title}</h4>}
            <p style={{ margin: 0, fontSize: '0.94rem', color: 'var(--p-muted)', lineHeight: 1.5 }}>{message}</p>
          </div>
        </div>
        <div className="p-modal-foot" style={{ justifyContent: 'flex-end' }}>
          {showCancel && onCancel && (
            <button type="button" className="p-btn p-btn--ghost" onClick={onCancel}>{cancelLabel}</button>
          )}
          <button type="button" className={`p-btn ${danger ? 'p-btn--danger' : 'p-btn--primary'}`} onClick={onConfirm} autoFocus>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}
