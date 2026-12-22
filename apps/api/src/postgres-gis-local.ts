import {createPostgresStaging} from './postgres-staging'

type Worker=Pick<ReturnType<typeof createPostgresStaging>,'fetch'>
const allowed=new Set(['localhost','127.0.0.1','[::1]'])
const gisPath=/^\/api\/v1\/workspaces\/fixture-[a-z0-9-]{1,60}\/gis\/fixture\/fixture-[a-z0-9-]{1,60}(?:\/boundary-pair|\/replays\/[a-f0-9]{64}|\/area-aggregates\/(?:registered_electors|polling_places|population)(?:\/fixture-[a-z0-9-]{1,60})?)?$/

/** Separate loopback Worker. Never mount ordinary staging actions or schedules. */
export function createPostgresGisLocal(
  worker:Worker=createPostgresStaging(undefined,undefined,undefined,undefined,'development',{gisFixtureReads:true}),
):Worker {
  return {
    async fetch(request,env,context){
      const {hostname,pathname}=new URL(request.url)
      if(request.method!=='GET'||!allowed.has(hostname)||!gisPath.test(pathname)||env.APP_MODE!=='development'){
        return Response.json({error:{code:'not_found'}},{status:404,headers:{
          'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow','X-Content-Type-Options':'nosniff',
        }})
      }
      return worker.fetch(request,env,context)
    },
  }
}

export default createPostgresGisLocal()
