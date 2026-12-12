'use client'

import { useState, useEffect, useCallback, useRef, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { Settings } from '@/lib/types'
import PortaalToast from '../_components/PortaalToast'
import { SaveBar, Tabs } from '../_components/ui'

type AccountRole = 'leiding' | 'groepsleiding' | 'webshop' | 'evenementen' | 'verhuur'

interface AccountInfo {
  id: string | null
  role: AccountRole
  email: string
  naam: string
  // Wachtwoorden komen nooit mee bij het laden; enkel of er één bewaard is.
  hasPassword: boolean
}

interface AccountSaveResult {
  ok: boolean
  error?: string
  warning?: string
}

interface Props {
  initialSettings: Settings
  role?: string
  initialTab?: string
  /** De webshop-instellingen (server-side opgebouwd) voor de tab Webshop. */
  webshopPanel?: ReactNode
}

type SettingsTab = 'portaal' | 'website' | 'webshop' | 'accounts'
const SETTINGS_TABS: { id: SettingsTab; label: string; icon: string }[] = [
  { id: 'portaal', label: 'Portaal', icon: 'fa-solid fa-house' },
  { id: 'website', label: 'Website', icon: 'fa-solid fa-globe' },
  { id: 'webshop', label: 'Webshop', icon: 'fa-solid fa-store' },
  { id: 'accounts', label: 'Accounts', icon: 'fa-solid fa-key' },
]
/** Oude tabnamen (links in mails/bladwijzers) blijven werken. */
const TAB_ALIASES: Record<string, SettingsTab> = { startpagina: 'portaal', fotos: 'portaal' }

const ROLE_LABEL: Record<AccountRole, string> = { leiding: 'Leiding', groepsleiding: 'Groepsleiding', webshop: 'Webshop', evenementen: 'Evenementen', verhuur: 'Verhuur' }
const DEFAULT_HOME_FOTO = '/images/leiding_25-26.jpg'
const DEFAULT_LOGIN_FOTO = '/images/hero-nieuw.webp'

type WebsiteGegevenKey =
  | 'contact_email' | 'contact_address' | 'verhuur_email' | 'reg_fee_first'
  | 'facebook_url' | 'instagram_url' | 'kampas_url' | 'groepsadmin_inschrijf_url' | 'kbo_number'

type WebsiteGegeven = { key: WebsiteGegevenKey; label: string; type?: 'email' | 'url' | 'number'; placeholder?: string }
const WEBSITE_GEGEVENS: WebsiteGegeven[] = [
  { key: 'contact_email', label: 'Algemeen e-mailadres', type: 'email' },
  { key: 'contact_address', label: 'Adres lokaal (straat nr, postcode gemeente)', placeholder: 'Straat 1, 9100 Sint-Niklaas' },
  { key: 'verhuur_email', label: 'E-mailadres verhuur', type: 'email' },
  { key: 'reg_fee_first', label: 'Lidgeld per kind (€)', type: 'number' },
  { key: 'groepsadmin_inschrijf_url', label: 'Link inschrijvingsformulier Groepsadmin', type: 'url' },
  { key: 'kampas_url', label: 'Link verhuurpagina Kampas', type: 'url' },
  { key: 'facebook_url', label: 'Facebookpagina', type: 'url' },
  { key: 'instagram_url', label: 'Instagrampagina', type: 'url' },
  { key: 'kbo_number', label: 'Ondernemingsnummer (KBO)', placeholder: 'BE0000.000.000' },
]
/** De website-gegevens in kleine groepjes. */
const WEBSITE_GROEPEN: { title: string; icon: string; keys: WebsiteGegevenKey[] }[] = [
  { title: 'Contact', icon: 'fa-regular fa-envelope', keys: ['contact_email', 'verhuur_email', 'contact_address'] },
  { title: 'Vereniging', icon: 'fa-solid fa-building-flag', keys: ['kbo_number', 'facebook_url', 'instagram_url'] },
  { title: 'Lidgeld en verhuur', icon: 'fa-solid fa-euro-sign', keys: ['reg_fee_first', 'groepsadmin_inschrijf_url', 'kampas_url'] },
]

export default function PortaalInstellingenClient({ initialSettings, initialTab, webshopPanel }: Props) {
  const router = useRouter()
  const [tab, setTab] = useState<SettingsTab>(() => {
    const t = TAB_ALIASES[initialTab ?? ''] ?? initialTab
    return SETTINGS_TABS.some(x => x.id === t) ? (t as SettingsTab) : 'portaal'
  })
  function changeTab(next: SettingsTab) {
    setTab(next)
    // Tab in de URL zodat terugkeren/herladen op dezelfde tab uitkomt.
    const url = new URL(window.location.href)
    url.searchParams.set('tab', next)
    window.history.replaceState(null, '', url)
  }

  const [saving, setSaving] = useState(false)
  const [flashMessage, setFlashMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  // Titels & Subtitels per rol op de startpagina
  const [homeTitleLeiding, setHomeTitleLeiding] = useState<string>(
    initialSettings?.home_title_leiding || (initialSettings?.home_title && initialSettings.home_title !== 'Leidingportaal' ? initialSettings.home_title : 'Welkom leiding')
  )
  const [homeSubtitleLeiding, setHomeSubtitleLeiding] = useState<string>(
    initialSettings?.home_subtitle_leiding || initialSettings?.home_subtitle || ''
  )
  const [homeTitleGroepsleiding, setHomeTitleGroepsleiding] = useState<string>(
    initialSettings?.home_title_groepsleiding || (initialSettings?.home_title && initialSettings.home_title !== 'Leidingportaal' ? initialSettings.home_title : 'Welkom groepsleiding')
  )
  const [homeSubtitleGroepsleiding, setHomeSubtitleGroepsleiding] = useState<string>(
    initialSettings?.home_subtitle_groepsleiding || initialSettings?.home_subtitle || ''
  )
  const [homeLeidingFoto, setHomeLeidingFoto] = useState<string>(
    initialSettings?.home_leiding_foto || DEFAULT_HOME_FOTO
  )
  const [uploadingHomeFoto, setUploadingHomeFoto] = useState(false)
  const [portalLoginFoto, setPortalLoginFoto] = useState<string>(
    initialSettings?.portal_login_foto || DEFAULT_LOGIN_FOTO
  )
  const [uploadingLoginFoto, setUploadingLoginFoto] = useState(false)
  const [webshopEmail] = useState<string>(
    initialSettings?.webshop_email || 'groepsleiding@kriko-m.be'
  )

  // Website-gegevens: feiten die op de publieke site staan (enige bron = settings)
  const [siteData, setSiteData] = useState<Record<WebsiteGegevenKey, string>>(() => {
    const init = {} as Record<WebsiteGegevenKey, string>
    for (const f of WEBSITE_GEGEVENS) {
      const v = initialSettings?.[f.key]
      init[f.key] = v === null || v === undefined ? '' : String(v)
    }
    return init
  })

  const [activeTitleRoleTab, setActiveTitleRoleTab] = useState<'leiding' | 'groepsleiding'>('leiding')

  // Wijzigingen bijhouden t.o.v. de laatst bewaarde toestand (voor de opslagbalk).
  const currentSnapshot = JSON.stringify([homeTitleLeiding, homeSubtitleLeiding, homeTitleGroepsleiding, homeSubtitleGroepsleiding, homeLeidingFoto, portalLoginFoto, siteData])
  const [savedSnapshot, setSavedSnapshot] = useState(currentSnapshot)
  const settingsDirty = currentSnapshot !== savedSnapshot

  function discardSettings() {
    const [tl, sl, tg, sg, hf, lf, sd] = JSON.parse(savedSnapshot) as [string, string, string, string, string, string, Record<WebsiteGegevenKey, string>]
    setHomeTitleLeiding(tl); setHomeSubtitleLeiding(sl); setHomeTitleGroepsleiding(tg); setHomeSubtitleGroepsleiding(sg)
    setHomeLeidingFoto(hf); setPortalLoginFoto(lf); setSiteData(sd)
  }

  // Accountbeheer State
  const [accounts, setAccounts] = useState<AccountInfo[]>([])
  const [loadingAccounts, setLoadingAccounts] = useState(false)
  const [editingAccountRole, setEditingAccountRole] = useState<AccountRole>('leiding')
  const editingRoleRef = useRef<AccountRole>('leiding')
  const [editAccountName, setEditAccountName] = useState('')
  // Leeg = wachtwoord ongewijzigd laten.
  const [editAccountPassword, setEditAccountPassword] = useState('')
  // Het ontsleutelde wachtwoord zoals opgehaald via het oogje (om "ongewijzigd" te herkennen).
  const [revealedPassword, setRevealedPassword] = useState<string | null>(null)
  const [revealingPassword, setRevealingPassword] = useState(false)
  const [showAccountPassword, setShowAccountPassword] = useState(false)
  const passwordInputRef = useRef<HTMLInputElement>(null)
  const [savingAccount, setSavingAccount] = useState(false)
  const [accountSuccess, setAccountSuccess] = useState('')
  const [accountError, setAccountError] = useState('')
  const [passwordStoreMessage, setPasswordStoreMessage] = useState<string | null>(null)

  const currentAccount = accounts.find(a => a.role === editingAccountRole)
  const accountNameChanged = Boolean(currentAccount) && editAccountName.trim() !== '' && editAccountName.trim() !== currentAccount?.naam
  const accountPasswordChanged = editAccountPassword !== '' && editAccountPassword !== revealedPassword
  const accountDirty = accountNameChanged || accountPasswordChanged

  function resetPasswordField() {
    setEditAccountPassword('')
    setRevealedPassword(null)
    setShowAccountPassword(false)
  }

  const fetchAccounts = useCallback(async () => {
    setLoadingAccounts(true)
    setAccountError('')
    try {
      const res = await fetch('/api/admin/accounts', { cache: 'no-store' })
      const data = await res.json()
      if (!res.ok || !data.accounts) throw new Error(data.error || 'Kon accountgegevens niet laden.')
      setAccounts(data.accounts)
      setPasswordStoreMessage(data.passwordStore?.message ?? null)
      const target = (data.accounts as AccountInfo[]).find(a => a.role === editingRoleRef.current)
      setEditAccountName(target?.naam ?? '')
      resetPasswordField()
    } catch (err) {
      setAccountError(err instanceof Error ? err.message : 'Kon accountgegevens niet laden.')
    } finally {
      setLoadingAccounts(false)
    }
  }, [])

  useEffect(() => {
    fetchAccounts()
  }, [fetchAccounts])

  function showNotification(type: 'success' | 'error', text: string) {
    // PortaalToast beheert zelf de timer.
    setFlashMessage({ type, text })
  }

  async function handleHomeFotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return

    setUploadingHomeFoto(true)
    try {
      const formData = new FormData()
      formData.append('file', file)
      formData.append('type', 'home-leiding-foto')
      // Geen oldUrl: de vorige foto wordt pas na "Wijzigingen opslaan" server-side opgeruimd.

      const res = await fetch('/api/admin/upload', { method: 'POST', body: formData })
      if (!res.ok) {
        const err = await res.json()
        throw new Error(err.error || 'Uploaden foto mislukt')
      }
      const data = await res.json()
      if (data.url) {
        setHomeLeidingFoto(data.url)
        showNotification('success', 'Nieuwe foto klaargezet. Klik op Opslaan om ze te bewaren.')
      }
    } catch (err: unknown) {
      const errorText = err instanceof Error ? err.message : 'Fout bij uploaden foto'
      showNotification('error', errorText)
    } finally {
      setUploadingHomeFoto(false)
      e.target.value = ''
    }
  }

  async function handleLoginFotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return

    setUploadingLoginFoto(true)
    try {
      const formData = new FormData()
      formData.append('file', file)
      formData.append('type', 'portal-login-foto')

      const res = await fetch('/api/admin/upload', { method: 'POST', body: formData })
      if (!res.ok) {
        const err = await res.json()
        throw new Error(err.error || 'Uploaden foto mislukt')
      }
      const data = await res.json()
      if (data.url) {
        setPortalLoginFoto(data.url)
        showNotification('success', 'Nieuwe foto klaargezet. Klik op Opslaan om ze te bewaren.')
      }
    } catch (err: unknown) {
      const errorText = err instanceof Error ? err.message : 'Fout bij uploaden foto'
      showNotification('error', errorText)
    } finally {
      setUploadingLoginFoto(false)
      e.target.value = ''
    }
  }

  function handleSelectAccountRole(roleType: AccountRole) {
    setEditingAccountRole(roleType)
    editingRoleRef.current = roleType
    setAccountError('')
    setAccountSuccess('')
    const target = accounts.find(a => a.role === roleType)
    setEditAccountName(target?.naam ?? '')
    resetPasswordField()
  }

  // Oogje: toont/verbergt het wachtwoord. Het bewaarde wachtwoord wordt pas
  // opgehaald (en ontsleuteld) op het moment dat je erop klikt.
  async function handleTogglePasswordVisibility() {
    if (showAccountPassword) {
      setShowAccountPassword(false)
      return
    }
    if (editAccountPassword === '' && currentAccount?.hasPassword) {
      setRevealingPassword(true)
      setAccountError('')
      try {
        const res = await fetch('/api/admin/accounts/password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ role: editingAccountRole }),
          cache: 'no-store',
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok || typeof data.password !== 'string') {
          throw new Error(data.error || 'Wachtwoord kon niet opgehaald worden.')
        }
        setEditAccountPassword(data.password)
        setRevealedPassword(data.password)
      } catch (err) {
        setAccountError(err instanceof Error ? err.message : 'Wachtwoord kon niet opgehaald worden.')
        return
      } finally {
        setRevealingPassword(false)
      }
    }
    setShowAccountPassword(true)
  }

  // Slaat naam en/of wachtwoord van het gekozen account op. Het wachtwoord wordt
  // enkel meegestuurd als het effectief gewijzigd is.
  async function saveAccount(): Promise<AccountSaveResult> {
    if (!accountDirty) return { ok: true }
    setSavingAccount(true)
    setAccountError('')
    setAccountSuccess('')
    try {
      const res = await fetch('/api/admin/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          role: editingAccountRole,
          newName: accountNameChanged ? editAccountName.trim() : undefined,
          newPassword: accountPasswordChanged ? editAccountPassword : undefined,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || data.error) {
        const error = data.error || 'Fout bij opslaan van account.'
        setAccountError(error)
        return { ok: false, error }
      }
      await fetchAccounts()
      router.refresh()
      if (data.warning) setAccountError(data.warning)
      else setAccountSuccess('Account opgeslagen.')
      return { ok: true, warning: data.warning }
    } catch {
      const error = 'Netwerkfout bij opslaan van account.'
      setAccountError(error)
      return { ok: false, error }
    } finally {
      setSavingAccount(false)
    }
  }

  async function handleSaveAccount(e?: React.FormEvent) {
    if (e) e.preventDefault()
    if (!accountDirty) {
      showNotification('success', 'Geen wijzigingen aan het account.')
      return
    }
    const result = await saveAccount()
    if (!result.ok) showNotification('error', result.error || 'Fout bij opslaan van account.')
    else if (result.warning) showNotification('error', result.warning)
    else showNotification('success', 'Account opgeslagen.')
  }

  async function handleSavePortalSettings() {
    setSaving(true)
    setFlashMessage(null)
    try {
      const payload = {
        home_title_leiding: homeTitleLeiding,
        home_subtitle_leiding: homeSubtitleLeiding,
        home_title_groepsleiding: homeTitleGroepsleiding,
        home_subtitle_groepsleiding: homeSubtitleGroepsleiding,
        home_leiding_foto: homeLeidingFoto,
        portal_login_foto: portalLoginFoto,
        webshop_email: webshopEmail,
        ...Object.fromEntries(WEBSITE_GEGEVENS.map(f => [f.key, siteData[f.key].trim()])),
      }

      const res = await fetch('/api/admin/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })

      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.error || 'Opslaan mislukt')
      }

      setSavedSnapshot(currentSnapshot)
      showNotification('success', 'Instellingen opgeslagen.')
      router.refresh()
    } catch (err: unknown) {
      const errorText = err instanceof Error ? err.message : 'Fout bij opslaan'
      showNotification('error', errorText)
    } finally {
      setSaving(false)
    }
  }

  const roleLabel = ROLE_LABEL[editingAccountRole]

  /** Knoppen om een foto te vervangen of terug te zetten. */
  function photoButtons(opts: { url: string; fallback: string; uploading: boolean; onUpload: (e: React.ChangeEvent<HTMLInputElement>) => void; onReset: () => void }) {
    return (
      <div className="p-row" style={{ flexWrap: 'wrap' }}>
        <label className={`p-btn p-btn--secondary p-btn--sm${opts.uploading ? ' is-disabled' : ''}`}>
          <i className={opts.uploading ? 'fa-solid fa-spinner fa-spin' : 'fa-solid fa-upload'} />
          {opts.uploading ? 'Bezig…' : 'Andere foto'}
          <input type="file" accept="image/*" hidden disabled={opts.uploading} onChange={opts.onUpload} />
        </label>
        {opts.url && opts.url !== opts.fallback && (
          <button type="button" className="p-btn p-btn--ghost p-btn--sm" onClick={opts.onReset}>
            <i className="fa-solid fa-rotate-left" /> Standaardfoto
          </button>
        )}
      </div>
    )
  }

  function renderWebsiteField(f: WebsiteGegeven) {
    return (
      <label key={f.key} className={`p-field${f.key === 'contact_address' || f.key.endsWith('_url') ? ' p-field--wide' : ''}`}>
        <span className="p-field-label">{f.label}</span>
        <input
          className="p-input"
          type={f.type === 'number' ? 'number' : f.type ?? 'text'}
          inputMode={f.type === 'number' ? 'decimal' : undefined}
          min={f.type === 'number' ? 0 : undefined}
          step={f.type === 'number' ? '0.01' : undefined}
          value={siteData[f.key]}
          placeholder={f.placeholder}
          onChange={e => setSiteData(prev => ({ ...prev, [f.key]: e.target.value }))}
        />
      </label>
    )
  }

  const previewTitle = activeTitleRoleTab === 'leiding' ? homeTitleLeiding : homeTitleGroepsleiding
  const previewSubtitle = activeTitleRoleTab === 'leiding' ? homeSubtitleLeiding : homeSubtitleGroepsleiding

  return (
    <div className="p-page p-set">
      <Tabs label="Instellingen" value={tab} onChange={changeTab} tabs={SETTINGS_TABS} />

      {tab === 'portaal' && (
        <>
          {/* Overzicht: voorbeeld zoals het verschijnt + tekst per rol */}
          <section className="p-card p-set-card">
            <div className="p-set-card-head">
              <h2 className="p-section-title">Overzicht</h2>
              <Tabs
                label="Voor wie"
                value={activeTitleRoleTab}
                onChange={setActiveTitleRoleTab}
                tabs={[{ id: 'leiding', label: 'Leiding' }, { id: 'groepsleiding', label: 'Groepsleiding' }]}
              />
            </div>
            <div className="p-set-split">
              <div className="p-set-preview" style={{ backgroundImage: `url(${homeLeidingFoto || DEFAULT_HOME_FOTO})` }}>
                <div className="p-set-preview-text">
                  <strong>{previewTitle || 'Titel'}</strong>
                  {previewSubtitle && <span>{previewSubtitle}</span>}
                  <em>Volgende activiteit · …</em>
                </div>
              </div>
              <div className="p-form">
                <label className="p-field">
                  <span className="p-field-label">Begroeting</span>
                  <input
                    className="p-input"
                    value={previewTitle}
                    onChange={e => (activeTitleRoleTab === 'leiding' ? setHomeTitleLeiding : setHomeTitleGroepsleiding)(e.target.value)}
                  />
                </label>
                <label className="p-field">
                  <span className="p-field-label">Ondertitel</span>
                  <textarea
                    className="p-input"
                    rows={2}
                    value={previewSubtitle}
                    onChange={e => (activeTitleRoleTab === 'leiding' ? setHomeSubtitleLeiding : setHomeSubtitleGroepsleiding)(e.target.value)}
                  />
                </label>
                <div className="p-field">
                  <span className="p-field-label">Foto (voor iedereen)</span>
                  {photoButtons({
                    url: homeLeidingFoto,
                    fallback: DEFAULT_HOME_FOTO,
                    uploading: uploadingHomeFoto,
                    onUpload: handleHomeFotoUpload,
                    onReset: () => setHomeLeidingFoto(DEFAULT_HOME_FOTO),
                  })}
                </div>
              </div>
            </div>
          </section>

          {/* Loginpagina */}
          <section className="p-card p-set-card">
            <div className="p-set-card-head">
              <h2 className="p-section-title">Loginpagina</h2>
            </div>
            <div className="p-set-split">
              <div className="p-set-preview p-set-preview--login" style={{ backgroundImage: `url(${portalLoginFoto || DEFAULT_LOGIN_FOTO})` }}>
                <span className="p-set-preview-card" aria-hidden="true" />
              </div>
              <div className="p-form">
                <div className="p-field">
                  <span className="p-field-label">Achtergrondfoto</span>
                  {photoButtons({
                    url: portalLoginFoto,
                    fallback: DEFAULT_LOGIN_FOTO,
                    uploading: uploadingLoginFoto,
                    onUpload: handleLoginFotoUpload,
                    onReset: () => setPortalLoginFoto(DEFAULT_LOGIN_FOTO),
                  })}
                </div>
              </div>
            </div>
          </section>
        </>
      )}

      {tab === 'website' && (
        <>
          {WEBSITE_GROEPEN.map(g => (
            <section key={g.title} className="p-card p-set-card">
              <div className="p-set-card-head">
                <h2 className="p-section-title"><i className={g.icon} aria-hidden="true" /> {g.title}</h2>
              </div>
              <div className="p-form p-form--2">
                {g.keys.map(k => renderWebsiteField(WEBSITE_GEGEVENS.find(f => f.key === k)!))}
              </div>
            </section>
          ))}
        </>
      )}

      {tab === 'webshop' && <div className="p-set-embed">{webshopPanel}</div>}

      {tab === 'accounts' && (
        <section className="p-card p-section" id="accountbeheer">
          <div>
            <h2 className="p-section-title">Accounts en wachtwoorden</h2>
            <p className="p-section-sub">Het portaal heeft vijf gedeelde accounts. Wijzig hier de naam of het wachtwoord.</p>
          </div>
          {loadingAccounts ? (
            <p className="p-section-sub"><i className="fa-solid fa-spinner fa-spin" /> Accounts laden…</p>
          ) : (
            <form onSubmit={handleSaveAccount} className="p-form">
              {accountError && <div role="alert" className="p-alert p-alert--danger"><i className="fa-solid fa-circle-exclamation" /><span>{accountError}</span></div>}
              {passwordStoreMessage && <div className="p-alert p-alert--warning"><i className="fa-solid fa-triangle-exclamation" /><span>{passwordStoreMessage}</span></div>}
              {accountSuccess && <div className="p-alert p-alert--success"><i className="fa-solid fa-circle-check" /><span>{accountSuccess}</span></div>}

              <Tabs
                block
                label="Account"
                value={editingAccountRole}
                onChange={handleSelectAccountRole}
                tabs={(Object.keys(ROLE_LABEL) as AccountRole[]).map(r => ({ id: r, label: ROLE_LABEL[r] }))}
              />

              <div className="p-form p-form--2">
                <label className="p-field">
                  <span className="p-field-label">Weergavenaam</span>
                  <input className="p-input" value={editAccountName} onChange={e => setEditAccountName(e.target.value)} required maxLength={60} disabled={savingAccount} />
                </label>
                <div className="p-field">
                  <label className="p-field-label" htmlFor="account-password">Wachtwoord</label>
                  <div className="p-input-group">
                    <input
                      id="account-password"
                      ref={passwordInputRef}
                      className="p-input"
                      type={showAccountPassword ? 'text' : 'password'}
                      value={editAccountPassword}
                      onChange={e => setEditAccountPassword(e.target.value)}
                      placeholder={currentAccount?.hasPassword ? 'Ongewijzigd' : 'Nieuw wachtwoord (min. 8 tekens)'}
                      autoComplete="new-password"
                      maxLength={72}
                      disabled={savingAccount}
                    />
                    <button
                      type="button"
                      className="p-btn p-btn--ghost p-btn--icon p-btn--sm"
                      onClick={handleTogglePasswordVisibility}
                      disabled={revealingPassword}
                      title={showAccountPassword ? 'Wachtwoord verbergen' : 'Wachtwoord tonen'}
                      aria-label={showAccountPassword ? 'Wachtwoord verbergen' : 'Wachtwoord tonen'}
                    >
                      <i className={revealingPassword ? 'fa-solid fa-spinner fa-spin' : `fa-regular ${showAccountPassword ? 'fa-eye-slash' : 'fa-eye'}`} />
                    </button>
                  </div>
                  <span className="p-field-hint">Laat leeg om het wachtwoord te behouden. Nieuw wachtwoord: minstens 8 tekens.</span>
                </div>
              </div>

              <div className="p-row" style={{ justifyContent: 'flex-end' }}>
                <button type="submit" className="p-btn p-btn--primary" disabled={savingAccount || !editAccountName.trim() || !accountDirty}>
                  {savingAccount ? 'Bezig…' : `Account ${roleLabel} opslaan`}
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      <SaveBar visible={settingsDirty && tab !== 'webshop'} saving={saving} onSave={handleSavePortalSettings} onCancel={discardSettings} />
      <PortaalToast toast={flashMessage} onClose={() => setFlashMessage(null)} />
    </div>
  )
}
