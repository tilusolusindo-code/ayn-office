import { useEffect,useState } from 'react'

type Result<T>={endpoint:string;version:number;page?:T;error:string}
const timeout=12_000

export function useOfficePage<T>(endpoint:string,schema:{parse(value:unknown):T}) {
  const [result,setResult]=useState<Result<T>>()
  const [revision,setRevision]=useState(0)
  const current=result?.endpoint===endpoint?result:undefined
  useEffect(()=>{
    const controller=new AbortController()
    const timer=window.setTimeout(()=>controller.abort(),timeout)
    let active=true
    void (async()=>{
      try {
        const response=await fetch(endpoint,{cache:'no-store',signal:controller.signal})
        if (!response.ok) throw new Error('Data unavailable')
        const page=schema.parse(await response.json())
        if (active) setResult({endpoint,version:revision,page,error:''})
      } catch {
        if (active) setResult({endpoint,version:revision,error:controller.signal.aborted
          ? 'Koneksi terlalu lama. Coba muat ulang bagian ini.'
          : 'Data tidak dapat dimuat. Periksa akses mandat.'})
      } finally {
        window.clearTimeout(timer)
      }
    })()
    return ()=>{active=false;window.clearTimeout(timer);controller.abort()}
  },[endpoint,schema,revision])
  const loading=current?.version!==revision
  return {page:current?.page,loading,error:loading?'':current?.error??'',
    refresh:()=>setRevision(value=>value+1)}
}
