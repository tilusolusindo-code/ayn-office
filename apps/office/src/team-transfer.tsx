import { teamTransferInput, teamTransferOptions } from '@ayn/contracts'
import type { TeamTasksPage, TeamTransferOptions } from '@ayn/contracts'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { roleNames } from './access-labels'

type Task = TeamTasksPage['entries'][number]
const dateTime = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
const localDate = (iso: string) => {
  const date = new Date(iso)
  return new Date(date.valueOf() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

export function TaskTransfer({ task, taskPath, busy, onResult }: {
  task: Task; taskPath: string; busy: boolean; onResult: (saved: boolean) => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <section className="mt-3 border-t border-office-line pt-3 desk-task-section" aria-label={'Pengalihan ' + task.title}>
      <button type="button" aria-expanded={open} disabled={busy} onClick={() => setOpen(!open)}>
        {open ? 'Tutup pengalihan' : 'Alihkan tugas'}
      </button>
      {open && <TransferForm key={task.version} task={task} taskPath={taskPath} busy={busy} onResult={onResult} />}
    </section>
  )
}

function TransferForm({ task, taskPath, busy, onResult }: {
  task: Task; taskPath: string; busy: boolean; onResult: (saved: boolean) => void
}) {
  const [options, setOptions] = useState<TeamTransferOptions>()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [selected, setSelected] = useState('')
  const [error, setError] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const endpoint = taskPath + '/transfer-options'
  const target = options?.entries.find(({ mandateId }) => mandateId === selected)
  const stale = options !== undefined && options.version !== task.version

  useEffect(() => {
    const controller = new AbortController()
    void (async () => {
      try {
        const response = await fetch(endpoint, { cache: 'no-store', signal: controller.signal })
        if (!response.ok) throw new Error('Transfer options unavailable')
        const page = teamTransferOptions.parse(await response.json())
        if (!controller.signal.aborted) setOptions(page)
      } catch {
        if (!controller.signal.aborted) setError('Pilihan penerima belum dapat dimuat. Perbarui tugas.')
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    })()
    return () => controller.abort()
  }, [endpoint])

  async function more() {
    if (loading || saving || !options?.next) return
    setLoading(true)
    setError('')
    try {
      const response = await fetch(endpoint + '?' + new URLSearchParams({ after: options.next }), { cache: 'no-store' })
      if (!response.ok) throw new Error('Options unavailable')
      const page = teamTransferOptions.parse(await response.json())
      if (page.version !== task.version) {
        setOptions(page)
        return
      }
      setOptions({ ...page, entries: [...options.entries, ...page.entries] })
    } catch {
      setError('Pilihan berikutnya belum dapat dimuat.')
    } finally {
      setLoading(false)
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || loading || saving || stale || !target || !confirmed) return
    const values = new FormData(event.currentTarget)
    const due = new Date(String(values.get('dueAt')))
    if (!Number.isFinite(due.valueOf()) || due.valueOf() <= Date.now() || due.valueOf() > Date.parse(target.expiresAt)) {
      setError('Pilih tenggat mendatang dalam masa mandat penerima baru.')
      return
    }
    const input = teamTransferInput.safeParse({
      version: task.version, newAssigneeMandateId: target.mandateId, dueAt: due.toISOString(), reason: values.get('reason'),
    })
    if (!input.success) {
      setError('Periksa alasan pengalihan dan tenggat.')
      return
    }
    setSaving(true)
    setError('')
    try {
      const response = await fetch(taskPath + '/transfer', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input.data),
      })
      if (response.ok) onResult(true)
      else if (response.status === 404 || response.status === 409) onResult(false)
      else setError('Pengalihan belum dapat disimpan.')
    } catch {
      setError('Hasil pengalihan belum dapat dikonfirmasi. Perbarui tugas sebelum mencoba ulang.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="mt-3">
      {loading && <p role="status">Memuat pilihan penerima…</p>}
      {error && <p role="alert">{error}</p>}
      {stale && <p role="alert">Versi tugas sudah berubah. Perbarui daftar tugas.</p>}
      {options && !stale && (options.entries.length ? (
        <form className="agenda-editor" onSubmit={submit}>
          <label>Penerima baru
            <select required value={selected} disabled={busy || saving || loading} onChange={(event) => { setSelected(event.target.value); setConfirmed(false) }}>
              <option value="">Pilih anggota dengan jabatan dan cakupan sama</option>
              {options.entries.map((person) => <option key={person.mandateId} value={person.mandateId}>{person.email} · {roleNames[person.role]}</option>)}
            </select>
          </label>
          {target && <p>Masa akses sampai {dateTime.format(new Date(target.expiresAt))}</p>}
          {options.next && <button type="button" disabled={busy || saving || loading} onClick={() => void more()}>Muat penerima lain</button>}
          <label className="mt-3">Tenggat baru (waktu perangkat)
            <input type="datetime-local" name="dueAt" defaultValue={Date.parse(task.dueAt) > Date.now() ? localDate(task.dueAt) : ''}
              required disabled={busy || saving || loading} />
          </label>
          <label className="mt-3">Alasan pengalihan<textarea name="reason" rows={2} maxLength={1000} required disabled={busy || saving || loading} /></label>
          <label className="mt-3">
            <span className="flex items-start gap-2">
              <input className="!w-5 !min-h-5" type="checkbox" checked={confirmed} disabled={busy || saving || loading}
                onChange={(event) => setConfirmed(event.target.checked)} required />
              <span>Saya memahami checklist, riwayat komentar dan lampiran ikut dialihkan, status kembali Ditugaskan, serta penerima lama kehilangan akses.</span>
            </span>
          </label>
          <button type="submit" className="agenda-primary mt-3" disabled={busy || loading || saving || !selected || !confirmed}>Konfirmasi pengalihan</button>
        </form>
      ) : <p>Tidak ada anggota lain yang aktif dengan jabatan dan cakupan sama.</p>)}
    </div>
  )
}
