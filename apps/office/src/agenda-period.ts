export type AgendaPeriod = 'day' | 'week' | 'month'

const pad = (value: number) => String(value).padStart(2, '0')

export function dateInput(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function dateTimeInput(value: string) {
  const date = new Date(value)
  const minutes = `${dateInput(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`
  return date.getSeconds() ? `${minutes}:${pad(date.getSeconds())}` : minutes
}

export function agendaPeriod(date: string, period: AgendaPeriod) {
  const start = new Date(`${date}T00:00:00`)
  if (period === 'month') start.setDate(1)
  if (period === 'week') start.setDate(start.getDate() - (start.getDay() + 6) % 7)

  const end = new Date(start)
  if (period === 'month') end.setMonth(start.getMonth() + 1)
  else end.setDate(start.getDate() + (period === 'week' ? 7 : 1))
  return { start, end }
}
