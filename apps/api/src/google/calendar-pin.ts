const secondaryCalendarSuffix = '@group.calendar.google.com'

// Staging UAT uses a dedicated secondary calendar, never a primary alias or account email.
export function validGoogleCalendarPin(id: unknown): id is string {
  if (typeof id !== 'string' || !id.endsWith(secondaryCalendarSuffix)) return false
  const local = id.slice(0, -secondaryCalendarSuffix.length)
  return local.length > 0 && local.length <= 255 && !/[^A-Za-z0-9._+-]/.test(local)
}
