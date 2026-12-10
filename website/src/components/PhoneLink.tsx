import type { CSSProperties, ReactNode } from 'react'

interface PhoneLinkProps {
  phone: string
  className?: string
  style?: CSSProperties
  children?: ReactNode
}

/** Klikbaar gsm-nummer (tel:-link). Het nummer staat bewust gewoon leesbaar op de site. */
export default function PhoneLink({ phone, className, style, children }: PhoneLinkProps) {
  if (!phone) return null

  return (
    <a
      href={`tel:${phone.replace(/\s+/g, '')}`}
      className={className}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        fontSize: '0.86rem',
        fontWeight: 700,
        color: 'var(--color-primary)',
        backgroundColor: '#fff',
        padding: '6px 12px',
        borderRadius: 'var(--border-radius-md)',
        border: '1px solid var(--color-border)',
        textDecoration: 'none',
        boxShadow: 'var(--shadow-sm)',
        flexShrink: 0,
        whiteSpace: 'nowrap',
        ...style,
      }}
    >
      <i className="fa-solid fa-phone" style={{ color: 'var(--color-primary)', fontSize: '0.85em' }} aria-hidden="true"></i>
      {children || phone}
    </a>
  )
}
