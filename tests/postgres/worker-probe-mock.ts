import {createLocalJWKSet} from 'jose'
import {createAccessVerifier} from '../../apps/api/src/access/identity'
import {createPrivateProbe} from '../../apps/runtime-probe/index'
import {runRuntimeProbe} from '../../apps/api/src/runtime-probe'
import type {RuntimeProbeBindings} from '../../apps/api/src/runtime-probe'

const mockKey = 'sb_secret_synthetic_fixture'

export default {
  async fetch(request:Request,env:RuntimeProbeBindings & {AYN_TEST_ACCESS_JWKS:string}) {
    const blobs = new Map<string,Blob>()
    const prefix = '/storage/v1/object/'
    const bucket = 'ayn-office-private'
    const mockStorage:typeof fetch = async (target,init)=>{
      const url = new URL(String(target))
      const headers = new Headers(init?.headers)
      if (url.hostname!==env.SUPABASE_PROJECT_REF+'.supabase.co' || !url.pathname.startsWith(prefix)
          || headers.get('apikey')!==mockKey || headers.has('authorization')) return new Response(null,{status:403})
      const path = url.pathname.slice(prefix.length)
      if (init?.method==='POST' && path.startsWith(bucket+'/') && headers.get('x-upsert')==='false') {
        blobs.set(path.slice(bucket.length+1),await new Response(init.body).blob())
        return new Response(null,{status:201})
      }
      if (init?.method==='DELETE' && path===bucket && typeof init.body==='string') {
        for (const key of JSON.parse(init.body).prefixes as string[]) blobs.delete(key)
        return new Response(null)
      }
      if (init?.method==='GET' && path.startsWith('authenticated/'+bucket+'/')) {
        const blob = blobs.get(path.slice(('authenticated/'+bucket+'/').length))
        return blob ? new Response(blob) :
          Response.json({statusCode:'404',code:'NoSuchKey'},{status:400})
      }
      return new Response(null,{status:403})
    }
    const keys = createLocalJWKSet(JSON.parse(env.AYN_TEST_ACCESS_JWKS))
    return createPrivateProbe(createAccessVerifier(()=>keys),async bindings=>{
      const result = await runRuntimeProbe({...bindings,SUPABASE_STORAGE_SECRET_KEY:mockKey},mockStorage)
      return blobs.size===0 ? result : Response.json({storage:'fixture-leaked'},{status:502})
    })(request,env)
  },
}
