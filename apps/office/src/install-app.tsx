import { useEffect, useState } from 'react'

interface InstallPromptEvent extends Event {
  prompt(): Promise<{ outcome: 'accepted' | 'dismissed' }>
}

function isInstalled() {
  const ios = navigator as Navigator & { standalone?: boolean }
  return window.matchMedia('(display-mode: standalone)').matches || ios.standalone === true
}

export function InstallApp() {
  const [installed, setInstalled] = useState(isInstalled)
  const [prompt, setPrompt] = useState<InstallPromptEvent>()
  const [manual, setManual] = useState(false)
  const appleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

  useEffect(() => {
    const displayMode = window.matchMedia('(display-mode: standalone)')
    const onInstall = () => {
      setInstalled(true)
      setPrompt(undefined)
    }
    const onDisplayModeChange = () => setInstalled(isInstalled())
    const onPrompt = (event: Event) => {
      event.preventDefault()
      setPrompt(event as InstallPromptEvent)
      setManual(false)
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

  if (installed || !window.isSecureContext || !('serviceWorker' in navigator)) return null

  if (prompt) {
    return (
      <button className="install-button" type="button" onClick={async () => {
        setPrompt(undefined)
        try {
          const result = await prompt.prompt()
          if (result.outcome === 'accepted') setInstalled(true)
        } catch {
          setManual(true)
        }
      }}>
        Instal aplikasi
      </button>
    )
  }

  return (
    <details className="install-guide" open={manual || undefined}>
      <summary>Cara memasang aplikasi</summary>
      {appleMobile ? (
        <p>Buka di Safari. Pilih <strong>Bagikan</strong>, lalu <strong>Tambahkan ke Layar Utama</strong>. Aktifkan <strong>Buka sebagai App Web</strong> jika opsi tersedia, lalu pilih <strong>Tambah</strong>.</p>
      ) : (
        <p>Di menu Chrome, pilih <strong>Tambahkan ke layar utama</strong> atau <strong>Instal aplikasi</strong>, lalu ikuti petunjuk.</p>
      )}
    </details>
  )
}
