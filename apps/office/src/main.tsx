import { HEALTH_PATH, healthResponse } from '../../../packages/contracts/src/session-shell'
import { useEffect, useState } from 'react'
import type { MouseEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { officeDefaults } from '../../../configs/defaults'
import { AccessPanel } from './access-panel'
import { OfficeIcon } from './office-icon'
import { initializeTheme } from './office-theme'
import './styles.css'

type Connection = { state: 'loading' | 'error' } | { state: 'ready'; appName: string }

function App() {
  const [connection, setConnection] = useState<Connection>({ state: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [signedIn, setSignedIn] = useState(false)
  const appName = connection.state === 'ready' ? connection.appName : officeDefaults.appName

  useEffect(() => {
    const controller = new AbortController()
    const signal = controller.signal
    const timer=window.setTimeout(()=>controller.abort(),8_000)
    let active=true

    async function checkHealth() {
      try {
        const response = await fetch(HEALTH_PATH, { signal, cache: 'no-store' })
        if (!response.ok) throw new Error('API unavailable')
        const { appName } = healthResponse.parse(await response.json())
        if (active) setConnection({ state: 'ready', appName })
      } catch {
        if (active) setConnection({ state: 'error' })
      } finally {
        window.clearTimeout(timer)
      }
    }

    void checkHealth()
    return () => {active=false;window.clearTimeout(timer);controller.abort()}
  }, [attempt])

  useEffect(() => {
    document.title = appName
  }, [appName])

  function retryHealth() {
    setConnection({ state: 'loading' })
    setAttempt((previous) => previous + 1)
  }

  function skipToContent(event: MouseEvent<HTMLAnchorElement>) {
    const destination = document.getElementById(event.currentTarget.hash.slice(1)) ?? document.getElementById('main-content')
    if (!destination) return
    event.preventDefault()
    destination.focus({ preventScroll: true })
    destination.scrollIntoView({ block: 'start', behavior: 'instant' })
  }

  return (
    <div className="office-shell">
      <a className="skip-link" href={signedIn ? '#workspace-main-content' : '#main-content'} onClick={skipToContent}>Langsung ke konten</a>
      <svg className="office-ink-filter" width="0" height="0" aria-hidden="true" focusable="false">
        <defs>
          <filter id="office-brand-dark-ink" colorInterpolationFilters="sRGB">
            <feColorMatrix type="matrix" values="0 -1 0 0 1  -1 0 0 0 1  -1 0 0 0 1  0 0 0 1 0" />
          </filter>
        </defs>
      </svg>
      <header className="office-header">
        <div className="page-width header-content">
          <a className="office-brand" href={window.location.pathname} aria-label={appName}>
            <img className="office-wordmark" src="/brand/adiyoga-nusjirwan-compact.webp" alt="Adiyoga Nusyirwan" width="44" height="35" />
            <span>{appName}</span>
          </a>
          {signedIn&&<nav className="header-actions" aria-label="Pintasan akun">
            <a href="#access-notifications-title" aria-label="Notifikasi"><OfficeIcon name="bell" /></a>
            <a href="#workspace-account" aria-label="Profil dan pengaturan"><OfficeIcon name="person" /></a>
          </nav>}
        </div>
      </header>
      <main id="main-content" tabIndex={-1} className="page-width">
        <AccessPanel
          connectionProblem={connection.state==='error'||(attempt>0&&connection.state==='loading')}
          retrying={connection.state==='loading'}
          retryConnection={retryHealth}
          onSessionChange={setSignedIn}
        />
      </main>
    </div>
  )
}

initializeTheme()
createRoot(document.getElementById('root')!).render(<App />)

if (window.isSecureContext && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch((error: unknown) => {
    console.error('Pendaftaran service worker gagal', error)
  })
}
