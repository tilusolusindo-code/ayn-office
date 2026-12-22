import { createAccessVerifier } from '../api/src/access/identity'
import { runRuntimeProbe } from '../api/src/runtime-probe'
import type { RuntimeProbeBindings } from '../api/src/runtime-probe'
import { createScheduledProbe } from './scheduled'

const denied = () => new Response(null,{status:404,headers:{'Cache-Control':'no-store'}})

export function createPrivateProbe(verify=createAccessVerifier(),run=runRuntimeProbe) {
  return async (request:Request,env:RuntimeProbeBindings) => {
    const url = new URL(request.url)
    if (request.method!=='POST' || url.pathname!=='/api/runtime-probe' || request.headers.get('Origin')!==url.origin) return denied()
    const user = await verify(request.headers.get('Cf-Access-Jwt-Assertion')??undefined,env).catch(()=>undefined)
    if (!user) return denied()
    return run(env)
  }
}

export default {fetch:createPrivateProbe(),scheduled:createScheduledProbe()}
