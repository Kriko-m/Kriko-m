'use client'
import { useState, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import Image from 'next/image'
import Link from 'next/link'
import { createClient } from '@/lib/supabase-browser'

const ROLES = [
  { id: 'leiding', label: 'Leiding', email: 'leiding@kriko-m.be', home: '/portaal/home' },
  { id: 'groepsleiding', label: 'Groepsleiding', email: 'groepsleiding@kriko-m.be', home: '/portaal/home' },
  { id: 'webshop', label: 'Webshop & uniformen', email: 'webshop@kriko-m.be', home: '/portaal/webshop/bestellingen' },
  { id: 'evenementen', label: 'Evenementen', email: 'evenementen@kriko-m.be', home: '/portaal/evenementen' },
  { id: 'verhuur', label: 'Verhuur', email: 'verhuur@kriko-m.be', home: '/portaal/verhuur' },
] as const

type RoleType = typeof ROLES[number]['id']

// Supabase geeft Engelstalige foutmeldingen; toon een Nederlandse versie.
function loginErrorMessage(message: string | undefined, status: number | undefined): string {
  const msg = (message || '').toLowerCase()
  if (status === 429 || msg.includes('rate limit') || msg.includes('too many')) {
    return 'Te veel inlogpogingen. Wacht enkele minuten en probeer opnieuw.'
  }
  if (msg.includes('invalid login credentials') || msg.includes('invalid') || status === 400) {
    return 'Ongeldig wachtwoord voor het gekozen account.'
  }
  if (msg.includes('fetch') || msg.includes('network')) {
    return 'Geen verbinding met de server. Controleer je internetverbinding.'
  }
  return 'Inloggen mislukt. Probeer het opnieuw.'
}

interface Props {
  loginBgUrl: string
}

// Loginformulier. Of de bezoeker al ingelogd is, wordt server-side gecontroleerd
// in page.tsx (die stuurt dan meteen door naar de startpagina van de rol).
export default function PortaalLoginClient({ loginBgUrl }: Props) {
  const router = useRouter()

  const [selectedRole, setSelectedRole] = useState<RoleType>('leiding')
  const [roleDropdownOpen, setRoleDropdownOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [status, setStatus] = useState<'idle' | 'loading'>('idle')
  const [error, setError] = useState('')
  const dropdownRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!roleDropdownOpen) return
    function handleClickOutside(e: MouseEvent | TouchEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setRoleDropdownOpen(false)
      }
    }
    document.addEventListener('click', handleClickOutside)
    return () => document.removeEventListener('click', handleClickOutside)
  }, [roleDropdownOpen])

  async function handleLogin(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!password) {
      setError('Vul een wachtwoord in.')
      return
    }

    setStatus('loading')
    setError('')

    const roleObj = ROLES.find(r => r.id === selectedRole) || ROLES[0]

    try {
      const supabase = createClient()
      const { error: authError } = await supabase.auth.signInWithPassword({
        email: roleObj.email,
        password,
      })

      if (authError) {
        setError(loginErrorMessage(authError.message, authError.status))
        setStatus('idle')
      } else {
        // Vaste bestemming per rol (geen ?redirect=-parameter: open redirect).
        router.push(roleObj.home)
        router.refresh()
      }
    } catch {
      setError('Er is een fout opgetreden bij het inloggen. Probeer het opnieuw.')
      setStatus('idle')
    }
  }

  const currentRoleObj = ROLES.find(r => r.id === selectedRole) || ROLES[0]

  return (
    <div className="p-login" style={{ minHeight: '100dvh', backgroundImage: `url(${loginBgUrl})`, backgroundSize: 'cover', backgroundPosition: 'center top', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '40px 20px', gap: 24, fontFamily: 'var(--font-body, Outfit, sans-serif)', position: 'relative' }}>
      <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(135deg, rgba(22, 37, 68, 0.65) 0%, rgba(36, 59, 107, 0.75) 100%)', pointerEvents: 'none' }} />

      {/* Logo */}
      <div className="p-login-brand" style={{ position: 'relative', zIndex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, textAlign: 'center' }}>
        <Image className="p-login-logo" src="/images/logo-finaal.png" alt="Kriko-M logo" width={68} height={68} style={{ objectFit: 'contain', filter: 'drop-shadow(0 4px 12px rgba(0,0,0,0.4))' }} unoptimized />
        <div style={{ lineHeight: 1.2 }}>
          <span className="p-login-name" style={{ display: 'block', fontFamily: 'var(--font-heading, Nunito, sans-serif)', fontWeight: 900, fontSize: '2rem', letterSpacing: '.06em', textTransform: 'uppercase', color: '#fff', textShadow: '0 2px 8px rgba(0,0,0,0.4)' }}>Kriko-M</span>
        </div>
      </div>

      {/* Card - overflow must remain visible for iOS WebKit touch responders */}
      <div style={{ position: 'relative', zIndex: 2, width: '100%', maxWidth: 440, background: '#fff', borderRadius: 20, boxShadow: '0 24px 60px rgba(0,0,0,0.35)', borderTop: '5px solid var(--color-primary, #650B19)' }}>
        <div className="p-login-card-body" style={{ padding: '36px 36px 38px' }}>
          <div style={{ fontFamily: 'var(--font-heading, Nunito, sans-serif)', fontSize: '1.4rem', fontWeight: 900, color: '#162544', marginBottom: 22, textAlign: 'center' }}>Inloggen op het Portaal</div>

          {error && <div style={{ padding: '12px 14px', borderRadius: 12, fontSize: '.88rem', fontWeight: 600, textAlign: 'center', marginBottom: 20, background: 'rgba(178,58,77,0.08)', border: '1.5px solid #B23A4D', color: '#B23A4D' }}>{error}</div>}

          <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            
            {/* Minimalist Custom Account Selector Dropdown */}
            <div style={{ position: 'relative' }} ref={dropdownRef}>
              <label style={{ display: 'block', fontSize: '.85rem', fontWeight: 700, color: '#162544', marginBottom: 8 }}>
                Selecteer Account
              </label>

              <button
                type="button"
                onClick={() => setRoleDropdownOpen(prev => !prev)}
                style={{
                  width: '100%',
                  padding: '12px 16px',
                  borderRadius: 12,
                  border: roleDropdownOpen ? '1.5px solid #243B6B' : '1.5px solid #D9D9D9',
                  background: '#FFFFFF',
                  color: '#162544',
                  fontWeight: 700,
                  fontSize: '0.95rem',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  cursor: 'pointer',
                  textAlign: 'left',
                  boxShadow: roleDropdownOpen ? '0 0 0 3px rgba(36, 59, 107, 0.12)' : 'none',
                  transition: 'all 0.15s ease',
                }}
              >
                <span>{currentRoleObj.label}</span>
                <i className="fa-solid fa-chevron-down" style={{
                  color: '#64748B',
                  fontSize: '0.78rem',
                  transition: 'transform 0.2s ease',
                  transform: roleDropdownOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                }}></i>
              </button>

              {/* Popover Dropdown Menu */}
              {roleDropdownOpen && (
                <div
                  style={{
                    position: 'absolute',
                    top: 'calc(100% + 6px)',
                    left: 0,
                    right: 0,
                    background: '#FFFFFF',
                    borderRadius: 12,
                    boxShadow: '0 10px 24px rgba(0, 0, 0, 0.12), 0 2px 6px rgba(0, 0, 0, 0.04)',
                    border: '1px solid #E2E8F0',
                    padding: '4px',
                    zIndex: 100,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 2,
                    animation: 'dropdownFadeIn 0.15s ease-out',
                  }}
                >
                  {ROLES.map((role) => {
                    const isSelected = role.id === selectedRole
                    return (
                      <button
                        key={role.id}
                        type="button"
                        onClick={() => {
                          setSelectedRole(role.id)
                          setRoleDropdownOpen(false)
                        }}
                        style={{
                          width: '100%',
                          padding: '10px 14px',
                          borderRadius: 8,
                          border: 'none',
                          background: isSelected ? 'rgba(36, 59, 107, 0.08)' : 'transparent',
                          color: isSelected ? '#243B6B' : '#162544',
                          fontWeight: isSelected ? 800 : 600,
                          fontSize: '0.92rem',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          textAlign: 'left',
                          transition: 'background 0.15s ease',
                        }}
                        className="portaal-login-role-option"
                      >
                        <span>{role.label}</span>
                        {isSelected && (
                          <i className="fa-solid fa-check" style={{ color: '#243B6B', fontSize: '0.82rem' }}></i>
                        )}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>

            <div>
              <label htmlFor="portal-password" style={{ display: 'block', fontSize: '.85rem', fontWeight: 700, color: '#162544', marginBottom: 8 }}>
                Wachtwoord
              </label>
              <div style={{ position: 'relative' }}>
                <input
                  id="portal-password"
                  type={showPassword ? 'text' : 'password'}
                  name="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="portaal-input"
                  autoComplete="current-password"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck="false"
                  style={{
                    fontSize: '16px',
                    WebkitUserSelect: 'text',
                    userSelect: 'text',
                    WebkitTouchCallout: 'default',
                    touchAction: 'manipulation',
                    cursor: 'text',
                    paddingRight: 44,
                    backgroundColor: '#FFFFFF',
                    color: '#162544',
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(p => !p)}
                  aria-label={showPassword ? "Wachtwoord verbergen" : "Wachtwoord tonen"}
                  tabIndex={-1}
                  style={{
                    position: 'absolute',
                    right: 0,
                    top: 0,
                    bottom: 0,
                    width: 44,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: 'transparent',
                    border: 'none',
                    color: '#64748B',
                    cursor: 'pointer',
                    fontSize: '1rem',
                  }}
                >
                  <i className={`fa-regular ${showPassword ? 'fa-eye-slash' : 'fa-eye'}`} />
                </button>
              </div>
            </div>

            <button type="submit" disabled={status === 'loading'} className="portaal-btn-primary" style={{ width: '100%', padding: '14px', marginTop: 8, fontSize: '0.95rem' }}>
              {status === 'loading' ? 'Inloggen…' : `Inloggen als ${currentRoleObj.label} →`}
            </button>
          </form>
        </div>
      </div>

      <Link href="/" style={{ position: 'relative', zIndex: 1, display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '.9rem', fontWeight: 700, color: 'rgba(255,255,255,0.85)', textDecoration: 'none', background: 'rgba(0,0,0,0.25)', padding: '8px 16px', borderRadius: 20, backdropFilter: 'blur(4px)' }}>
        ← Terug naar de publieke website
      </Link>
    </div>
  )
}
