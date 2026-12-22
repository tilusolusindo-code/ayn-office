import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { agendaEntry, agendaPage, agendaPath } from '../../packages/contracts/src/index'
import { startAgendaHarness } from '../support/agenda'

const path = agendaPath('office')
const from = '2027-01-01T00:00:00.000Z'
const to = '2027-01-02T00:00:00.000Z'
const range = new URLSearchParams({ from, to })
const slot = {
  title: 'Persiapan rapat',
  location: 'Ruang Sintetis',
  notes: 'Uji penjadwalan',
  startsAt: '2027-01-01T09:00:00.000Z',
  endsAt: '2027-01-01T10:00:00.000Z',
}
let harness: Awaited<ReturnType<typeof startAgendaHarness>>

beforeAll(async () => { harness = await startAgendaHarness() }, 15_000)
afterAll(async () => { await harness?.runtime.dispose() })

describe('agenda D1 dengan IAM', () => {
  it('menyimpan, mengulang POST secara aman, dan menampilkan perubahan bagi pengguna berwenang', async () => {
    const record = { ...slot, id: crypto.randomUUID(), visibility: 'office' }
    const create = () => harness.request('assistant', path, { method: 'POST', body: record })
    const responses = await Promise.all([create(), create()])
    expect(responses.map((response) => response.status).sort()).toEqual([200, 201])

    const change = { ...slot, startsAt: '2027-01-01T11:00:00.000Z', endsAt: '2027-01-01T12:00:00.000Z', version: 1 }
    const updates = await Promise.all([
      harness.request('principal', `${path}/${record.id}`, { method: 'PATCH', body: change }),
      harness.request('assistant', `${path}/${record.id}`, { method: 'PATCH', body: change }),
    ])
    expect(updates.map((response) => response.status).sort()).toEqual([200, 409])
    const updated = agendaEntry.parse(await (await harness.request('assistant', `${path}/${record.id}`)).json())
    expect(updated).toMatchObject({ startsAt: change.startsAt, version: 2, status: 'scheduled' })

    const cancel = await harness.request('principal', `${path}/${record.id}/cancel`, { method: 'POST', body: { version: 2 } })
    expect(cancel.status).toBe(200)
    const view = agendaPage.parse(await (await harness.request('assistant', `${path}?${range}`)).json())
    expect(view.entries.find((entry) => entry.id === record.id)).toMatchObject({ status: 'cancelled', version: 3 })
    expect((await harness.request('assistant', `${path}/${record.id}`, { method: 'PATCH', body: { ...change, version: 3 } })).status).toBe(409)
    expect((await harness.request('assistant', `${path}/${record.id}/cancel`, { method: 'POST', body: { version: 2 } })).status).toBe(200)

    const events = await harness.database.prepare('SELECT action FROM agenda_audit WHERE agenda_id = ? ORDER BY version').bind(record.id).all()
    expect(events.results).toEqual([{ action: 'created' }, { action: 'rescheduled' }, { action: 'cancelled' }])
  })

  it('membatasi agenda pribadi dan indikator benturan pada pembaca yang berhak', async () => {
    const privateRecord = { ...slot, id: crypto.randomUUID(), title: 'Agenda pribadi sintetis', visibility: 'principal' }
    const shared = { ...slot, id: crypto.randomUUID(), visibility: 'office' }
    expect((await harness.request('principal', path, { method: 'POST', body: privateRecord })).status).toBe(201)
    expect((await harness.request('assistant', path, { method: 'POST', body: { ...privateRecord, id: crypto.randomUUID() } })).status).toBe(404)
    expect((await harness.request('assistant', path, { method: 'POST', body: shared })).status).toBe(201)

    for (const reader of ['assistant', 'other-owner'] as const) {
      expect((await harness.request(reader, `${path}/${privateRecord.id}`)).status).toBe(404)
      const list = agendaPage.parse(await (await harness.request(reader, `${path}?${range}`)).json())
      expect(list.entries.some((entry) => entry.id === privateRecord.id)).toBe(false)
      expect(list.entries.find((entry) => entry.id === shared.id)?.hasConflict).toBe(false)
      expect((await harness.request(reader, `${path}/${privateRecord.id}/cancel`, { method: 'POST', body: { version: 1 } })).status).toBe(404)
    }
    const principal = agendaPage.parse(await (await harness.request('principal', `${path}?${range}`)).json())
    expect(principal.entries.find((entry) => entry.id === shared.id)?.hasConflict).toBe(true)
    expect(principal.entries.find((entry) => entry.id === privateRecord.id)?.hasConflict).toBe(true)

    const adjacent = await harness.request('assistant', path, {
      method: 'POST', body: { ...shared, id: crypto.randomUUID(), startsAt: slot.endsAt, endsAt: '2027-01-01T11:00:00.000Z' },
    })
    const { id } = await adjacent.json() as { id: string }
    expect(agendaEntry.parse(await (await harness.request('principal', `${path}/${id}`)).json()).hasConflict).toBe(false)
  })

  it('menolak sesi anonim, origin asing, data tidak valid serta role dan workspace di luar cakupan', async () => {
    expect((await harness.app.request(`${path}?${range}`, undefined, harness.bindings)).status).toBe(401)
    for (const subject of ['event-lead', 'treasurer', 'other-office'] as const) {
      expect((await harness.request(subject, `${path}?${range}`)).status).toBe(404)
    }
    const record = { ...slot, id: crypto.randomUUID(), visibility: 'office' }
    expect((await harness.request('assistant', path, { method: 'POST', body: record, from: 'https://other.example.invalid' })).status).toBe(403)
    expect((await harness.request('assistant', path, { method: 'POST', body: { ...record, endsAt: record.startsAt } })).status).toBe(400)
    expect((await harness.request('assistant', path, { method: 'POST', body: { ...record, startsAt: '2027-02-30T09:00:00.000Z' } })).status).toBe(400)
    expect((await harness.request('principal', `${path}?from=${from}&to=2027-03-01T00:00:00.000Z`)).status).toBe(400)
    expect((await harness.request('principal', `${path}?${range}&afterId=${record.id}`)).status).toBe(400)
  })

  it('menjaga urutan cursor untuk waktu mulai identik dan menolak akses setelah mandat dicabut', async () => {
    const entries = Array.from({ length: 31 }, () => crypto.randomUUID()).sort()
    await harness.database.batch(entries.map((id) => harness.database.prepare(`
      INSERT INTO agenda_entries(workspace_id,id,owner_subject,visibility,title,location,notes,
        starts_at,ends_at,status,version,created_at,updated_at,updated_by) VALUES (
        'other', ?, 'other-office', 'office', 'Kegiatan Sintetis', '', '', ?, ?,
        'scheduled', 1, unixepoch(), unixepoch(), 'other-office'
      )
    `).bind(id, Date.parse(slot.startsAt), Date.parse(slot.endsAt))))
    const otherPath = agendaPath('other')
    const first = agendaPage.parse(await (await harness.request('other-office', `${otherPath}?${range}`)).json())
    expect(first.entries.map((entry) => entry.id)).toEqual(entries.slice(0, 30))
    const nextRange = new URLSearchParams(range)
    nextRange.set('afterStart', first.next!.start)
    nextRange.set('afterId', first.next!.id)
    const second = agendaPage.parse(await (await harness.request('other-office', `${otherPath}?${nextRange}`)).json())
    expect(second.entries.map((entry) => entry.id)).toEqual(entries.slice(30))
    expect(second.next).toBeNull()

    await harness.database.prepare("UPDATE mandates SET revoked_at = unixepoch() WHERE id = 'other-office-root'").run()
    expect((await harness.request('other-office', `${otherPath}?${range}`)).status).toBe(404)
  })
})
