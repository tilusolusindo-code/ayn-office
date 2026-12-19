import { useEffect, useRef, useState } from 'react'

interface InstallChoice {
  outcome: 'accepted' | 'dismissed'
}

interface InstallPromptEvent extends Event {
  prompt(): Promise<InstallChoice | undefined>
  userChoice?: Promise<InstallChoice>
}

type InstallState = 'idle' | 'waiting' | 'accepted' | 'dismissed' | 'error'

const messages: Record<InstallState, string> = {
  idle: '',
  waiting: 'Menunggu pilihan Anda di dialog browser…',
  accepted: 'Permintaan diterima. Tunggu browser menyelesaikan pemasangan.',
  dismissed: 'Pemasangan dibatalkan. Anda tetap bisa memakai AYN Office di browser.',
  error: 'Dialog pemasangan tidak dapat dibuka. Ikuti panduan di bawah.',
}

function isInstalled() {
  const ios = navigator as Navigator & { standalone?: boolean }
  return window.matchMedia('(display-mode: standalone)').matches || ios.standalone === true
}

export function InstallApp({visible}:{visible:boolean}) {
  const [installed, setInstalled] = useState(isInstalled)
  const [prompt, setPrompt] = useState<InstallPromptEvent>()
  const [state, setState] = useState<InstallState>('idle')
  const busy = useRef(false)
  const appleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

  useEffect(() => {
    const displayMode = window.matchMedia('(display-mode: standalone)')
    const onInstall = () => {
      setInstalled(true)
      setPrompt(undefined)
      setState('idle')
    }
    const onDisplayModeChange = () => setInstalled(isInstalled())
    const onPrompt = (event: Event) => {
      const candidate = event as InstallPromptEvent
      if (typeof candidate.prompt !== 'function') return
      event.preventDefault()
      setPrompt(candidate)
    }

    window.addEventListener('appinstalled', onInstall)
    window.addEventListener('beforeinstallprompt', onPrompt)
    displayMode.addEventListener('change', onDisplayModeChange)
    return () => {
      window.removeEventListener('appinstalled', onInstall)
      window.removeEventListener('beforeinstallprompt', onPrompt)
      displayMode.removeEventListener('change', onDisplayModeChange)
    }
  }, [])

  if (!visible || !window.isSecureContext || !('serviceWorker' in navigator)) return null

  const waiting = state === 'waiting'
  const fallback = state === 'dismissed' || state === 'error'

  const install = async () => {
    if (!prompt || busy.current) return
    busy.current = true
    setPrompt(undefined)
    setState('waiting')
    try {
      const result = await prompt.prompt() ?? await prompt.userChoice
      setState(result?.outcome === 'accepted' ? 'accepted' : result?.outcome === 'dismissed' ? 'dismissed' : 'error')
    } catch {
      setState('error')
    } finally {
      busy.current = false
    }
  }

  return (
    <>
      <p className={installed || state !== 'idle' ? 'text-sm' : 'sr-only'} aria-live="polite" aria-atomic="true">
        {installed ? 'AYN Office terpasang.' : messages[state]}
      </p>
      {!installed && (
        <>
          {(prompt || waiting) && (
            <button className="install-button" type="button" aria-disabled={waiting} onClick={install}>
              {waiting ? 'Menunggu pilihan browser…' : 'Instal aplikasi'}
            </button>
          )}
          <details className="install-guide" open={fallback || undefined}>
            <summary>Cara memasang aplikasi</summary>
            {appleMobile ? (
              <p>Buka di Safari. Pilih <strong>Bagikan</strong>, lalu <strong>Tambahkan ke Layar Utama</strong>. Aktifkan <strong>Buka sebagai App Web</strong> jika opsi tersedia, lalu pilih <strong>Tambah</strong>.</p>
            ) : (
              <p>Di Chrome atau Edge, buka menu browser dan cari <strong>Instal aplikasi</strong> atau <strong>Tambahkan ke layar utama</strong>. Jika opsi belum tersedia, Anda tetap bisa memakai AYN Office di browser.</p>
            )}
          </details>
        </>
      )}
    </>
  )
}
