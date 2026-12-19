import type { WorkerBindings } from './env'

// The prior/isolated staging audiences and Hyperdrive bindings may not be reused.
const stagingAudiences = new Set([
  '83db40efde7626e23ab4fee89c82ac3cea371ca06ded47eb769a9eb025d62bad',
  '7e89f4eaf4f1d5a7d720cc73761212b98c362bc7ff3c53b8038948927cdea40a',
])
const stagingHyperdrives = new Set([
  '150d76123c9341019f239602b89a05c0',
  '74a53463107a439c9da8856c03f3ab4c',
  '62a2c0b759734c7c8bb42d648a3f8228',
])

export const productionAudience = (value:string|undefined): value is string =>
  Boolean(value && /^[a-f0-9]{64}$/.test(value) && !stagingAudiences.has(value))

export const productionHyperdrive = (value:string|undefined): value is string =>
  Boolean(value && /^[a-f0-9]{32}$/.test(value) && !stagingHyperdrives.has(value))

export const accessTeam = (value:string|undefined): value is string =>
  Boolean(value && /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.cloudflareaccess\.com$/.test(value))

/** Require exactly one named private HTTPS origin; no preview host, wildcard, path or port. */
export function productionOrigin(value:string|undefined): value is string {
  if (!value || !/^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(value)) return false
  return !/\.(?:workers\.dev|pages\.dev|cloudflareaccess\.com)$/.test(value)
}

export interface PostgresProductionBindings {
  AYN_POSTGRES_PRODUCTION_ORIGIN?: string
}

export function productionEnvironment(env:WorkerBindings & PostgresProductionBindings & {
  ASSETS?:unknown;AYN_PUSH_HYPERDRIVE?:unknown;ENABLE_POSTGRES_STAGING_GOOGLE?:string
}, origin:string) {
  const pinned = env.AYN_POSTGRES_PRODUCTION_ORIGIN
  return env.APP_MODE==='production' && productionOrigin(pinned) && origin===pinned &&
    accessTeam(env.ACCESS_TEAM_DOMAIN) && productionAudience(env.ACCESS_AUDIENCE) &&
    Boolean(env.ASSETS) && !env.AYN_PUSH_HYPERDRIVE &&
    (env.ENABLE_DEMO===undefined||env.ENABLE_DEMO==='false') &&
    [env.ENABLE_PUSH_SIMULATION,env.ENABLE_WEB_PUSH_TRANSPORT,env.ENABLE_POSTGRES_STAGING_GOOGLE]
      .every(flag=>flag===undefined||flag==='false') &&
    // Exclude complete and partial provider configurations until the respective release gates pass.
    [env.ATTACHMENT_PROVIDER,env.SUPABASE_PROJECT_REF,env.SUPABASE_STORAGE_SECRET_KEY,env.SUPABASE_STORAGE_SERVICE_ROLE_KEY,
      env.WEB_PUSH_VAPID_SUBJECT,env.WEB_PUSH_VAPID_PUBLIC_KEY,env.WEB_PUSH_VAPID_PRIVATE_KEY,
      env.GOOGLE_CLIENT_ID,env.GOOGLE_CLIENT_SECRET,env.GOOGLE_REDIRECT_URI,env.GOOGLE_TOKEN_KEY]
      .every(binding=>binding===undefined)
}
