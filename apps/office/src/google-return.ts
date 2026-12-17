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
  window.history.replaceState(window.history.state, '', url.href)
  if (error && googleOAuthState.safeParse(state).success) return { denied: true } as const
  const result = googleOAuthComplete.safeParse({ state, code })
  if (result.success) return { denied: false, data: result.data } as const
}

let pending = readReturn()

export function takeGoogleReturn() {
  const result = pending
  pending = undefined
  return result
}
