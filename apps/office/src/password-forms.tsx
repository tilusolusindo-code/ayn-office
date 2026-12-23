import { useState } from 'react'
import type { FormEvent } from 'react'
import './password-forms.css'

async function post(path: string, body: object) {
  return fetch(`/api/v1/auth/${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(15_000),
  })
}

function useSubmit(action: (data: FormData) => Promise<string>) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setBusy(true)
    setMessage('')
    try { setMessage(await action(data)) }
    catch { setMessage('Permintaan gagal. Coba lagi.') }
    finally { setBusy(false) }
  }
  return { busy, message, onSubmit }
}

const text = (data: FormData, name: string) => String(data.get(name) ?? '')

export function PasswordLoginForm({ onSignedIn }: { onSignedIn: () => Promise<void> }) {
  const form = useSubmit(async (data) => {
    const response = await post('login', { email: text(data, 'email'), password: text(data, 'password') })
    if (response.status === 429) return 'Terlalu banyak percobaan. Coba lagi dalam 15 menit.'
    if (!response.ok) return 'Email atau password salah.'
    await onSignedIn()
    return ''
  })
  return (
    <form className="password-form" onSubmit={form.onSubmit}>
      <label>Email<input name="email" type="email" autoComplete="username" required /></label>
      <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
      <button type="submit" disabled={form.busy}>Masuk dengan password</button>
      <p aria-live="polite">{form.message}</p>
    </form>
  )
}

export function SetPasswordForm({ token, onDone, doneLabel = 'Lanjut masuk' }: { token: string; onDone: () => void; doneLabel?: string }) {
  const [saved, setSaved] = useState(false)
  const form = useSubmit(async (data) => {
    const password = text(data, 'password')
    if (password !== text(data, 'repeat')) return 'Kedua password tidak sama.'
    const response = await post('password', { token, password })
    if (response.status === 403) return 'Link sudah dipakai atau kedaluwarsa. Minta link baru.'
    if (!response.ok) return 'Password belum dapat disimpan.'
    setSaved(true)
    return 'Password tersimpan.'
  })
  if (saved) return <div className="password-form"><p role="status">{form.message}</p><button type="button" onClick={onDone}>{doneLabel}</button></div>
  return (
    <form className="password-form" onSubmit={form.onSubmit}>
      <p className="password-intro">Atur password untuk masuk dengan email dan password. Tautan ini hanya berlaku sekali.</p>
      <label>Password baru (minimal 12 karakter)<input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required /></label>
      <label>Ulangi password<input name="repeat" type="password" autoComplete="new-password" minLength={12} maxLength={128} required /></label>
      <button type="submit" disabled={form.busy}>Simpan password</button>
      <p aria-live="polite">{form.message}</p>
    </form>
  )
}

export function ChangePasswordForm() {
  const [saved, setSaved] = useState(false)
  const form = useSubmit(async (data) => {
    const password = text(data, 'password')
    if (password !== text(data, 'repeat')) return 'Kedua password baru tidak sama.'
    const response = await post('password-change', { current: text(data, 'current'), password })
    if (response.status === 403) return 'Password lama salah.'
    if (response.status === 429) return 'Terlalu banyak percobaan. Coba lagi dalam 15 menit.'
    if (!response.ok) return 'Password belum dapat diganti.'
    setSaved(true)
    return 'Password diganti. Semua sesi diakhiri.'
  })
  if (saved) return <div className="password-form"><p role="status">{form.message}</p><button type="button" onClick={() => window.location.reload()}>Masuk lagi</button></div>
  return (
    <form className="password-form" onSubmit={form.onSubmit}>
      <p className="password-intro">Untuk mengganti password yang sudah ada dan perlu password lama. Belum pernah mengatur password? Minta pemilik membuat Link password untuk Anda.</p>
      <label>Password lama<input name="current" type="password" autoComplete="current-password" required /></label>
      <label>Password baru (minimal 12 karakter)<input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required /></label>
      <label>Ulangi password baru<input name="repeat" type="password" autoComplete="new-password" minLength={12} maxLength={128} required /></label>
      <button type="submit" disabled={form.busy}>Ganti password</button>
      <p aria-live="polite">{form.message}</p>
    </form>
  )
}

export function PasswordLinkForm() {
  const [link, setLink] = useState('')
  const form = useSubmit(async (data) => {
    setLink('')
    const response = await post('password-links', { email: text(data, 'email') })
    if (!response.ok) return 'Link tidak dapat dibuat untuk email ini.'
    const { token } = await response.json() as { token: string }
    setLink(`${window.location.origin}/#password=${token}`)
    return 'Kirim link ini hanya kepada orangnya. Berlaku 24 jam, sekali pakai.'
  })
  return (
    <form className="password-form" onSubmit={form.onSubmit}>
      <p className="password-intro">Buat tautan sekali pakai agar seorang anggota, termasuk Anda sendiri, dapat mengatur password. Berlaku 24 jam. Kirim hanya kepada orangnya.</p>
      <label>Email anggota<input name="email" type="email" required /></label>
      <button type="submit" disabled={form.busy}>Buat link password</button>
      {link && <label>Link<input readOnly value={link} onFocus={(event) => event.currentTarget.select()} /></label>}
      <p aria-live="polite">{form.message}</p>
    </form>
  )
}
