import { ACCEPT_INVITATION_PATH, SESSION_PATH, invitationClaim, sessionResponse } from '@ayn/contracts'
import { useEffect, useState } from 'react'
import { AgendaPanel } from './agenda-panel'
import { mandateLabel } from './access-labels'
import type { AccessSession } from './access-labels'
import { InvitationPanel } from './invitation-panel'
import { AccessNotifications } from './access-notifications'
import { TeamPanel } from './team-panel'
import { PoraPanel } from './pora-panel'
import { FinancePanel } from './finance-panel'
import { ReimbursementPanel } from './reimbursement-panel'
import { SecretariatPanel } from './secretariat-panel'
import { CmsPanel } from './cms-panel'
import { ApprovalPanel } from './approval-panel'
import { clearPushDemoDevice,PushDemoPanel } from './push-demo-panel'

export function AccessPanel() {
  const [invitation, setInvitation] = useState<string>()
  const [session, setSession] = useState<AccessSession>()
  const [busy, setBusy] = useState(true)
  const [message, setMessage] = useState('')

  useEffect(() => {
    const fragment = new URLSearchParams(window.location.hash.slice(1))
    if (fragment.has('undangan')) {
      const claim = invitationClaim.safeParse({ token: fragment.get('undangan') })
      history.replaceState(history.state, '', window.location.pathname + window.location.search)
      if (claim.success) setInvitation(claim.data.token)
      else setMessage('Tautan undangan tidak valid.')
    }

    const controller = new AbortController()
    void (async () => {
      try {
        const response = await fetch(SESSION_PATH, { signal: controller.signal, cache: 'no-store' })
        if (response.ok) setSession(sessionResponse.parse(await response.json()))
        else if (response.status !== 401) setMessage('Status sesi tidak dapat diperiksa.')
      } catch {
        if (!controller.signal.aborted) setMessage('Status sesi tidak dapat diperiksa.')
      } finally {
        if (!controller.signal.aborted) setBusy(false)
      }
    })()
    return () => controller.abort()
  }, [])

  async function signIn() {
    setBusy(true)
    setMessage('')
    let accepted = false
    try {
      if (invitation) {
        const response = await fetch(ACCEPT_INVITATION_PATH, {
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

      const response = await fetch(SESSION_PATH, { method: 'POST' })
      if (!response.ok) {
        setMessage(response.status === 403
          ? 'Akun ini belum memiliki mandat aktif.'
          : response.status === 401
            ? 'Masuk melalui Cloudflare Access untuk melanjutkan.'
            : 'Sesi belum dapat dibuat. Coba lagi.')
        return
      }

      const result = await fetch(SESSION_PATH, { cache: 'no-store' })
      if (!result.ok) throw new Error('Session could not be read')
      setSession(sessionResponse.parse(await result.json()))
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
      const response = await fetch(SESSION_PATH, { method: 'DELETE' })
      if (!response.ok) throw new Error('Could not revoke session')
      clearPushDemoDevice()
      setSession(undefined)
    } catch {
      setMessage('Sesi belum dapat diakhiri. Coba lagi.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <section className="access-panel" aria-labelledby="access-title">
        <h2 id="access-title">Akses ruang kerja</h2>
        {session && (
          <>
            <p>{session.email}</p>
            <ul>
              {session.mandates.map((mandate) => (
                <li key={mandate.id}>
                  {mandateLabel(mandate)}
                </li>
              ))}
            </ul>
          </>
        )}
        {invitation && <p>Gunakan akun Cloudflare Access yang menerima undangan ini.</p>}
        {message && <p aria-live="polite">{message}</p>}
        {(!session || invitation) && (
          <button disabled={busy} type="button" onClick={signIn}>
            {invitation ? 'Terima undangan' : 'Masuk'}
          </button>
        )}
        {session && <button disabled={busy} type="button" onClick={signOut}>Akhiri sesi aplikasi</button>}
      </section>
      {session && (
        <>
          <AccessNotifications key={'notices:' + session.email} />
          <PushDemoPanel key={'push-demo:' + session.email} />
          <InvitationPanel key={session.email} mandates={session.mandates} />
          <TeamPanel key={'team:' + session.email} mandates={session.mandates} />
          <ApprovalPanel key={'approvals:' + session.email} mandates={session.mandates} />
          <PoraPanel key={'pora:' + session.email} mandates={session.mandates} />
          <FinancePanel key={'finance:' + session.email} mandates={session.mandates} />
          <ReimbursementPanel key={'reimbursement:' + session.email} mandates={session.mandates} />
          <SecretariatPanel key={'secretariat:' + session.email} mandates={session.mandates} />
          <CmsPanel key={'cms:' + session.email} mandates={session.mandates} />
          <AgendaPanel session={session} />
        </>
      )}
    </>
  )
}
