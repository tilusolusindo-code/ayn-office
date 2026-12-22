import { agendaBriefing, agendaPath } from '@ayn/contracts'
import { useEffect, useState } from 'react'
import { agendaPeriod, agendaZone, dateInput } from './agenda-period'

const clock = new Intl.DateTimeFormat('id-ID', { timeStyle: 'short',timeZone:agendaZone })
type Briefing = ReturnType<typeof agendaBriefing.parse>

export function AgendaBriefing({ workspace, revision }: { workspace: string; revision: number }) {
  const [briefing, setBriefing] = useState<Briefing>()
  const [unavailable, setUnavailable] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const { start, end } = agendaPeriod(dateInput(new Date()), 'day')
    const range = new URLSearchParams({ from: start.toISOString(), to: end.toISOString() })

    void (async () => {
      try {
        const response = await fetch(`${agendaPath(workspace)}/briefing?${range}`, {
          signal: controller.signal, cache: 'no-store',
        })
        if (!response.ok) throw new Error('Briefing unavailable')
        const result = agendaBriefing.parse(await response.json())
        if (!controller.signal.aborted) {
          setBriefing(result)
          setUnavailable(false)
        }
      } catch {
        if (!controller.signal.aborted) {
          setBriefing(undefined)
          setUnavailable(true)
        }
      }
    })()
    return () => controller.abort()
  }, [workspace, revision, attempt])

  return (
    <section className="agenda-briefing" aria-labelledby="briefing-heading">
      <h3 id="briefing-heading">Briefing hari ini</h3>
      {unavailable && (
        <p>Briefing belum dapat dimuat. <button type="button" onClick={() => setAttempt((value) => value + 1)}>Coba lagi</button></p>
      )}
      {!briefing && !unavailable && <p>Memuat briefing…</p>}
      {briefing && (
        <>
          <dl>
            <div><dt>Terjadwal</dt><dd>{briefing.scheduled}</dd></div>
            <div><dt>Berbenturan</dt><dd>{briefing.conflicts}</dd></div>
            <div><dt>Dibatalkan</dt><dd>{briefing.cancelled}</dd></div>
          </dl>
          {briefing.upcoming.length > 0 ? (
            <ul aria-label="Agenda berikutnya">
              {briefing.upcoming.map((item) => (
                <li key={item.id}>
                  <time dateTime={item.startsAt}>{clock.format(new Date(item.startsAt))}</time>
                  <span>{item.title}</span>
                </li>
              ))}
            </ul>
          ) : <p>Tidak ada agenda tersisa hari ini.</p>}
        </>
      )}
    </section>
  )
}
