import { googleOAuthComplete, googleOAuthState } from '@ayn/contracts'

function readReturn() {
  const url = new URL(window.location.href)
  const state = url.searchParams.get('state')
  const code = url.searchParams.get('code')
  const error = url.searchParams.get('error')
  if (!state || (!code && !error)) return

  for (const key of ['state', 'code', 'error', 'error_description', 'error_uri', 'scope', 'authuser', 'prompt', 'hd']) {
    url.searchParams.delete(key)
  }
  const denied = Boolean(error && googleOAuthState.safeParse(state).success)
  const result = googleOAuthComplete.safeParse({ state, code })
  if ((denied || result.success) && !url.hash) url.hash = '#agenda-title'
  window.history.replaceState(window.history.state, '', url.href)
  if (denied) return { denied: true } as const
  if (result.success) return { denied: false, data: result.data } as const
}

let pending = readReturn()

export const hasGoogleReturn=()=>Boolean(pending)

export function takeGoogleReturn() {
  const result = pending
  pending = undefined
  return result
}
