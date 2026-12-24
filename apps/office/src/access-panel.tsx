import { ACCEPT_INVITATION_PATH, SESSION_PATH, invitationClaim, sessionResponse } from '../../../packages/contracts/src/session-shell'
import { ChangePasswordForm, PasswordLinkForm, PasswordLoginForm, SetPasswordForm } from './password-forms'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import {OfficeIcon} from './office-icon'
import type {OfficeIconName} from './office-icon'
import {NativeSheet} from './native-ui'
import { useInstallApp } from './install-app'
import { mandateLabel } from './access-labels'
import type { AccessSession } from './access-labels'
import { clearPushDemoDevice } from './push-device-local'
import { OfficeThemePicker } from './office-theme'
import { WorkspaceBoundary } from './workspace-boundary'

const stagingBuild = () => {
  const value=document.querySelector<HTMLMetaElement>('meta[name=ayn-staging-build]')?.content??''
  return /^[a-f0-9]{40}$/.test(value)?value.slice(0,7):''
}


const WorkspaceModules=lazy(()=>import('./workspace-modules'))
const requestTimeout=12_000

async function boundedRequest(url:string,options:RequestInit) {
  const controller=new AbortController()
  const timer=window.setTimeout(()=>controller.abort(),requestTimeout)
  try { return await fetch(url,{...options,signal:controller.signal}) }
  finally {window.clearTimeout(timer)}
}

interface AccessPanelProps {
  connectionProblem:boolean
  retrying:boolean
  retryConnection:()=>void
  onSessionChange:(signedIn:boolean)=>void
}

export function AccessPanel({connectionProblem,retrying,retryConnection,onSessionChange}:AccessPanelProps) {
  const [invitation, setInvitation] = useState<string>()
  const [session, setSession] = useState<AccessSession>()
  const [setupToken, setSetupToken] = useState<string>()
  const installation=useInstallApp(Boolean(session))
  const [busy, setBusy] = useState(true)
  const [message, setMessage] = useState('')
  const [focusWorkspace,setFocusWorkspace]=useState(false)
  const focusAccess=useRef(false)
  const signInButton=useRef<HTMLButtonElement>(null)

  useEffect(()=>{
    if (!busy&&!session&&focusAccess.current) {
      focusAccess.current=false
      signInButton.current?.focus()
    }
  },[busy,session])

  // A link pasted into an open tab only changes the hash, so reload to read it.
  useEffect(()=>{
    const reloadForLink=()=>{ if (window.location.hash.startsWith('#password=')) window.location.reload() }
    window.addEventListener('hashchange',reloadForLink)
    return ()=>window.removeEventListener('hashchange',reloadForLink)
  },[])

  useEffect(() => {
    const fragment = new URLSearchParams(window.location.hash.slice(1))
    if (fragment.has('undangan')) {
      const claim = invitationClaim.safeParse({ token: fragment.get('undangan') })
      history.replaceState(history.state, '', window.location.pathname + window.location.search)
      if (claim.success) setInvitation(claim.data.token)
      else setMessage('Tautan undangan tidak valid.')
    }

    if (fragment.has('password')) {
      const token = fragment.get('password') ?? ''
      history.replaceState(history.state, '', window.location.pathname + window.location.search)
      if (/^[a-f0-9]{64}$/.test(token)) setSetupToken(token)
      else setMessage('Tautan password tidak valid.')
    }

    const controller = new AbortController()
    const timer=window.setTimeout(()=>controller.abort(),requestTimeout)
    let active=true
    void (async () => {
      try {
        const response = await fetch(SESSION_PATH, { signal: controller.signal, cache: 'no-store' })
        if (response.ok) {
          const data=sessionResponse.parse(await response.json())
          if (active) setSession(data)
        } else if (active&&response.status !== 401) setMessage('Status sesi tidak dapat diperiksa.')
      } catch {
        if (active) setMessage('Status sesi tidak dapat diperiksa. Coba lagi.')
      } finally {
        window.clearTimeout(timer)
        if (active) setBusy(false)
      }
    })()
    return () => {active=false;window.clearTimeout(timer);controller.abort()}
  }, [])

  useEffect(()=>onSessionChange(Boolean(session)),[session,onSessionChange])

  async function signIn() {
    setBusy(true)
    setMessage('')
    let accepted = false
    try {
      if (invitation) {
        const response = await boundedRequest(ACCEPT_INVITATION_PATH, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: invitation }),
        })
        if (!response.ok) {
          setMessage(response.status === 401
            ? 'Masuk melalui Cloudflare Access dengan email penerima undangan.'
            : response.status === 403
              ? 'Undangan tidak dapat digunakan oleh akun ini atau sudah tidak berlaku.'
              : 'Undangan belum dapat diproses. Coba lagi.')
          return
        }
        accepted = true
        setInvitation(undefined)
      }

      const response = await boundedRequest(SESSION_PATH, { method: 'POST' })
      if (!response.ok) {
        setMessage(response.status === 403
          ? 'Belum ada akses. Buka tautan undangan dari pengelola ruang kerja.'
          : response.status === 401
            ? 'Masuk melalui Cloudflare Access untuk melanjutkan.'
            : 'Sesi belum dapat dibuat. Coba lagi.')
        return
      }

      const result = await boundedRequest(SESSION_PATH, { cache: 'no-store' })
      if (!result.ok) throw new Error('Session could not be read')
      const data=sessionResponse.parse(await result.json())
      setFocusWorkspace(true)
      setSession(data)
    } catch {
      setMessage(accepted ? 'Undangan diterima. Pilih Masuk untuk membuka sesi.' : 'Sesi belum dapat dibuka. Coba lagi.')
    } finally {
      setBusy(false)
    }
  }

  async function openPasswordSession() {
    const result = await boundedRequest(SESSION_PATH, { cache: 'no-store' })
    if (!result.ok) { setMessage('Sesi belum dapat dibuka. Masuk Cloudflare Access harus memakai email yang sama.'); return }
    const data = sessionResponse.parse(await result.json())
    setFocusWorkspace(true)
    setSession(data)
  }

  async function signOut() {
    setBusy(true)
    setMessage('')
    try {
      const response = await boundedRequest(SESSION_PATH, { method: 'DELETE' })
      if (!response.ok) throw new Error('Could not revoke session')
      clearPushDemoDevice()
      setFocusWorkspace(false)
      focusAccess.current=true
      setSession(undefined)
    } catch {
      setMessage('Sesi belum dapat diakhiri. Coba lagi.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      {!session ? (
        <section className="entry-card" aria-labelledby="entry-title">
          <div className="entry-label"><OfficeIcon name={invitation?'invite':'person'}/>AYN Office · Akses privat</div>
          <h1 id="entry-title">{invitation ? 'Terima undangan' : 'Masuk ke ruang kerja'}</h1>
          <p className="entry-description">{invitation
            ? 'Gunakan email yang menerima undangan ini.'
            : 'Buka ruang kerja privat Anda bersama tim.'}</p>
          <button ref={signInButton} className="entry-primary" disabled={busy} type="button" onClick={signIn}>
            {busy ? 'Memeriksa akses…' : invitation ? 'Terima undangan' : 'Masuk'}
          </button>
          <p className="entry-message" aria-live="polite">{message}</p>
          {setupToken
            ? <SetPasswordForm token={setupToken} onDone={()=>setSetupToken(undefined)} />
            : !invitation && <details className="entry-help"><summary>Masuk dengan email dan password</summary><PasswordLoginForm onSignedIn={openPasswordSession} /></details>}
          {!invitation && (
            <details className="entry-help">
              <summary>Belum punya akses?</summary>
              <p>Buka tautan undangan dari pengelola ruang kerja di browser yang sama, lalu pilih <strong>Terima undangan</strong>.</p>
            </details>
          )}
          {connectionProblem && (
            <div className="entry-connection">
              <p role="status">{retrying ? 'Memeriksa koneksi…' : 'Aplikasi belum bisa terhubung.'}</p>
              <button type="button" disabled={retrying} onClick={retryConnection}>Periksa ulang</button>
            </div>
          )}
        </section>
      ) : null}
      {session && (
        <WorkspaceBoundary key={session.email} recovery={
          <button type="button" disabled={busy} onClick={signOut}>Akhiri sesi aplikasi</button>
        }>
          <Suspense fallback={<p className="workspace-loading" role="status">Memuat ruang kerja…</p>}>
            {setupToken&&(
              <NativeSheet open title="Atur password" eyebrow="Pengaturan" onClose={()=>setSetupToken(undefined)}>
                <SetPasswordForm token={setupToken} onDone={()=>setSetupToken(undefined)} doneLabel="Tutup" />
              </NativeSheet>
            )}
            <WorkspaceModules session={session} focusOnMount={focusWorkspace} settings={links=>
              <div className="premium-settings">
                <section className="premium-account" aria-label="Akun aktif">
                  <span className="premium-setting-icon" data-color="neutral"><OfficeIcon name="person"/></span>
                  <div><p className="desk-label">Akun aktif</p><h3>{session.email}</h3><p>{session.mandates[0]&&mandateLabel(session.mandates[0])}</p></div>
                </section>
                <SettingsGroup title="Preferensi">
                  <SettingsRecord title="Tampilan" icon="moon" color="neutral"><OfficeThemePicker /></SettingsRecord>
                  <SettingsRow title="Kotak masuk" icon="bell" color="rose" href="#access-notifications-title"/>
                  {links.includes('push-demo-title')&&<SettingsRow title="Preferensi notifikasi" icon="tune" color="rose" href="#push-demo-title"/>}
                  {session.mandates.some(m=>!m.eventId&&!m.divisionId&&(m.role==='owner'||m.role==='assistant'))&&
                    <SettingsRow title="Google Calendar" icon="calendar" href="#agenda-title"/>}
                </SettingsGroup>
                <SettingsGroup title="Akun dan perangkat">
                  <SettingsRecord title="Workspace dan mandat" icon="approval">
                    <ul className="premium-settings-mandates">{session.mandates.map(mandate=><li key={mandate.id}>{mandateLabel(mandate)}</li>)}</ul>
                  </SettingsRecord>
                  {session.mandates.some(m=>m.role==='owner')&&
                    <SettingsRecord title="Link password" icon="invite" hint="Pemilik: buat tautan agar anggota mengatur password"><PasswordLinkForm /></SettingsRecord>}
                  <SettingsRecord title="Ganti password" icon="invite" hint="Perlu password lama; belum punya? Minta Link password"><ChangePasswordForm /></SettingsRecord>
                  <SettingsRecord title="Pemasangan aplikasi" icon="download">{installation}</SettingsRecord>
                  <SettingsRecord title="Keamanan dan bantuan" icon="shield" color="neutral">
                    <p>Sesi aplikasi mengikuti akun Cloudflare Access yang diizinkan.</p>
                    {stagingBuild()&&<p>Build staging: <code>{stagingBuild()}</code></p>}
                    <p className="access-message" aria-live="polite">{message}</p>
                    <div className="desk-session-actions">
                      {connectionProblem&&<button type="button" onClick={retryConnection} disabled={retrying}>Periksa koneksi</button>}
                      {invitation&&<button disabled={busy} type="button" onClick={signIn}>Terima undangan</button>}
                      <button disabled={busy} className="desk-signout" type="button" onClick={signOut}>Akhiri sesi aplikasi</button>
                    </div>
                  </SettingsRecord>
                </SettingsGroup>
              </div>
            } />
          </Suspense>
        </WorkspaceBoundary>
      )}
    </>
  )
}


type SettingsItem={title:string;icon:OfficeIconName;color?:'neutral'|'rose';hint?:string}

function SettingsGroup({title,children}:{title:string;children:ReactNode}) {
  return <section className="premium-settings-group" aria-label={title}><h2 className="desk-label">{title}</h2><div className="premium-settings-list">{children}</div></section>
}
function SettingsLabel({title,icon,color,hint}:SettingsItem) {
  return <><span className="premium-setting-icon" data-color={color}><OfficeIcon name={icon}/></span><span className="premium-setting-copy"><span>{title}</span>{hint&&<small className="premium-setting-hint">{hint}</small>}</span><OfficeIcon name="arrow"/></>
}
function SettingsRow({href,...item}:SettingsItem&{href:string}) {
  return <a className="premium-setting-row" href={href}><SettingsLabel {...item}/></a>
}
function SettingsRecord({children,...item}:SettingsItem&{children:ReactNode}) {
  const [open,setOpen]=useState(false)
  return <div className="premium-setting-record">
    <button type="button" className="premium-setting-row" aria-haspopup="dialog" aria-expanded={open} onClick={()=>setOpen(true)}><SettingsLabel {...item}/></button>
    <NativeSheet open={open} title={item.title} eyebrow="Pengaturan" onClose={()=>setOpen(false)}>{children}</NativeSheet>
  </div>
}
