import { HEALTH_PATH, healthResponse } from '@ayn/contracts'
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { officeDefaults } from '../../../configs/defaults'
import { AccessPanel } from './access-panel'
import './styles.css'

type Connection = { state: 'loading' | 'error' } | { state: 'ready'; appName: string }

function App() {
  const [connection, setConnection] = useState<Connection>({ state: 'loading' })
  const [attempt, setAttempt] = useState(0)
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

  const status = {
    loading: 'Memeriksa koneksi',
    ready: 'Terhubung',
    error: 'API tidak tersedia',
  }[connection.state]

  return (
    <div className="office-shell">
      <a className="skip-link" href="#main-content">Langsung ke konten</a>
      <header className="office-header">
        <div className="page-width header-content">
          <span className="monogram" aria-hidden="true">A</span>
          <span>{appName}</span>
        </div>
      </header>
      <main id="main-content" tabIndex={-1} className="page-width">
        <AccessPanel
          connectionProblem={connection.state==='error'||(attempt>0&&connection.state==='loading')}
          retrying={connection.state==='loading'}
          retryConnection={retryHealth}
          workspaceOverview={<>
            <section className="intro" aria-labelledby="office-title">
              <p className="eyebrow">V0.8 · Lingkungan pengembangan</p>
              <h1 id="office-title">{appName}</h1>
              <p>Ruang kerja privat untuk administrasi pimpinan dan tim.</p>
            </section>
            <section className="connection-panel" aria-labelledby="connection-title">
              <div>
                <h2 id="connection-title">Koneksi aplikasi</h2>
                <p role="status" className="connection-status" data-state={connection.state}>
                  <span aria-hidden="true" />{status}
                </p>
              </div>
              <button
                type="button"
                disabled={connection.state === 'loading'}
                onClick={retryHealth}
              >
                Periksa ulang
              </button>
            </section>
          </>}
        />
      </main>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<App />)

if (window.isSecureContext && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch((error: unknown) => {
    console.error('Pendaftaran service worker gagal', error)
  })
}
