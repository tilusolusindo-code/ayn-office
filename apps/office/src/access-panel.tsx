import { ACCEPT_INVITATION_PATH, SESSION_PATH, invitationClaim, sessionResponse } from '@ayn/contracts'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import {OfficeIcon} from './office-icon'
import type {OfficeIconName} from './office-icon'
import { useInstallApp } from './install-app'
import { mandateLabel } from './access-labels'
import type { AccessSession } from './access-labels'
import { clearPushDemoDevice } from './push-device-local'
import { OfficeThemePicker } from './office-theme'
import { WorkspaceBoundary } from './workspace-boundary'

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

  useEffect(() => {
    const fragment = new URLSearchParams(window.location.hash.slice(1))
    if (fragment.has('undangan')) {
      const claim = invitationClaim.safeParse({ token: fragment.get('undangan') })
      history.replaceState(history.state, '', window.location.pathname + window.location.search)
      if (claim.success) setInvitation(claim.data.token)
      else setMessage('Tautan undangan tidak valid.')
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
            <WorkspaceModules session={session} focusOnMount={focusWorkspace} settings={links=>
              <div className="desk-settings-hub">
                <SettingsGroup title="Akun dan akses">
                  <div className="desk-settings-record">
                    <h3>Profil pengguna</h3><p>{session.email}</p>
                  </div>
                  <SettingsRecord title="Workspace dan mandat" icon="approval">
                    <ul>{session.mandates.map(mandate=><li key={mandate.id}>{mandateLabel(mandate)}</li>)}</ul>
                  </SettingsRecord>
                  <SettingsRecord title="Keamanan dan bantuan" icon="person">
                    <p>Sesi aplikasi mengikuti akun Cloudflare Access yang diizinkan.</p>
                    <p className="access-message" aria-live="polite">{message}</p>
                    <div className="desk-session-actions">
                      {connectionProblem&&<button type="button" onClick={retryConnection} disabled={retrying}>Periksa koneksi</button>}
                      {invitation&&<button disabled={busy} type="button" onClick={signIn}>Terima undangan</button>}
                      <button disabled={busy} className="desk-signout" type="button" onClick={signOut}>Akhiri sesi aplikasi</button>
                    </div>
                  </SettingsRecord>
                </SettingsGroup>
                <SettingsGroup title="Personalisasi dan perangkat">
                  <div className="desk-settings-record"><h3>Tampilan</h3><OfficeThemePicker /></div>
                  <SettingsRecord title="Notifikasi dan integrasi" icon="bell">
                    <div className="settings-links">
                      <a href="#access-notifications-title">Kotak masuk</a>
                      {links.includes('push-demo-title')&&<a href="#push-demo-title">Preferensi notifikasi</a>}
                      {session.mandates.some(m=>!m.eventId&&!m.divisionId&&(m.role==='owner'||m.role==='assistant'))&&
                        <a href="#agenda-title">Google Calendar</a>}
                    </div>
                  </SettingsRecord>
                  <SettingsRecord title="Pemasangan aplikasi" icon="screen">{installation}</SettingsRecord>
                </SettingsGroup>
              </div>
            } />
          </Suspense>
        </WorkspaceBoundary>
      )}
    </>
  )
}


function SettingsGroup({title,children}:{title:string;children:ReactNode}) {
  return <section className="desk-settings-group" aria-label={title}><h2 className="desk-label">{title}</h2><div className="desk-worklist">{children}</div></section>
}

function SettingsRecord({title,icon,children}:{title:string;icon:OfficeIconName;children:ReactNode}) {
  return <details className="desk-settings-record">
    <summary><span className="desk-settings-label"><OfficeIcon name={icon}/><span>{title}</span></span><OfficeIcon name="arrow"/></summary>
    <div className="desk-settings-content">{children}</div>
  </details>
}
