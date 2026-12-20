import { agendaCreate, agendaPath, agendaUpdate } from '@ayn/contracts'
import type { AgendaEntry } from '@ayn/contracts'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { agendaInstant,dateTimeInput } from './agenda-period'
import { agendaMapLocations } from './agenda-map-locations'

interface EditorProps {
  entry?: AgendaEntry
  date: string
  workspace: string
  principal: boolean
  onClose: () => void
  onSaved: () => void
}

export function AgendaEditor({ entry, date, workspace, principal, onClose, onSaved }: EditorProps) {
  const [id] = useState(() => crypto.randomUUID())
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState('')

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const start = agendaInstant(String(form.get('startsAt')))
    const end = agendaInstant(String(form.get('endsAt')))
    if (!Number.isFinite(+start) || !Number.isFinite(+end) || end <= start) {
      setFeedback('Waktu selesai harus setelah waktu mulai.')
      return
    }

    const fields = {
      title: form.get('title'), location: form.get('location'), notes: form.get('notes'),
      locationId: form.get('locationId') || null,
      startsAt: entry && form.get('startsAt') === dateTimeInput(entry.startsAt) ? entry.startsAt : start.toISOString(),
      endsAt: entry && form.get('endsAt') === dateTimeInput(entry.endsAt) ? entry.endsAt : end.toISOString(),
    }
    const input = entry
      ? agendaUpdate.safeParse({ ...fields, version: entry.version })
      : agendaCreate.safeParse({ ...fields, id, visibility: form.get('visibility') ?? 'office' })
    if (!input.success) {
      setFeedback('Periksa judul dan waktu agenda.')
      return
    }

    setBusy(true)
    setFeedback('')
    try {
      const response = await fetch(agendaPath(workspace) + (entry ? `/${entry.id}` : ''), {
        method: entry ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input.data),
      })
      if (response.status === 409) {
        setFeedback('Agenda sudah berubah. Tutup formulir dan muat ulang daftar sebelum mencoba lagi.')
      } else if (response.status === 401 || response.status === 404) {
        setFeedback('Sesi atau izin agenda tidak berlaku. Masuk kembali jika sesi berakhir.')
      } else if (!response.ok) {
        setFeedback('Agenda belum tersimpan. Coba lagi.')
      } else {
        onSaved()
      }
    } catch {
      setFeedback('Agenda belum tersimpan. Periksa koneksi, lalu coba lagi.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="agenda-editor desk-planning-editor" aria-labelledby="agenda-editor-title">
      <h3 id="agenda-editor-title">{entry ? 'Ubah agenda' : 'Tambah agenda'}</h3>
      <form onSubmit={save}>
        <fieldset disabled={busy} className="agenda-fields">
          <label className="agenda-span">Judul<input name="title" required maxLength={160} defaultValue={entry?.title} /></label>
          <label>Mulai (WIB)<input name="startsAt" type="datetime-local" step="1" required defaultValue={entry ? dateTimeInput(entry.startsAt) : `${date}T09:00`} /></label>
          <label>Selesai (WIB)<input name="endsAt" type="datetime-local" step="1" required defaultValue={entry ? dateTimeInput(entry.endsAt) : `${date}T10:00`} /></label>
          <div className="agenda-span">
            <label>Lokasi<input name="location" maxLength={160} defaultValue={entry?.location} /></label>
            <label>Titik pada peta<select name="locationId" defaultValue={entry?.locationId ?? ''} aria-describedby="agenda-map-location-hint">
              <option value="">Tanpa titik peta</option>
              {agendaMapLocations.map(([id, venue]) => <option key={id} value={id}>{venue.name}</option>)}
            </select></label>
            <small id="agenda-map-location-hint">Opsional. Titik berasal dari katalog sintetis dan tidak ditentukan dari teks lokasi.</small>
          </div>
          <label className="agenda-span">Catatan<textarea name="notes" rows={3} maxLength={2000} defaultValue={entry?.notes} /></label>
          {principal && !entry && (
            <label className="agenda-span">
              Akses
              <select name="visibility">
                <option value="office">Pimpinan dan asisten ruang kerja</option>
                <option value="principal">Pribadi</option>
              </select>
            </label>
          )}
        </fieldset>
        {feedback && <p role="alert">{feedback}</p>}
        <div className="agenda-actions">
          <button className="agenda-primary" type="submit" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan agenda'}</button>
          <button type="button" disabled={busy} onClick={onClose}>Tutup formulir</button>
        </div>
      </form>
    </section>
  )
}
