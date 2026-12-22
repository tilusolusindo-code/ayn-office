import { useEffect,useState } from 'react'

type Result<T>={endpoint:string;version:number;page?:T;error:string;status?:number}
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
        if (!response.ok) {
          const error=response.status===401 ? 'Sesi berakhir. Masuk kembali untuk melanjutkan.'
            : response.status===403 ? 'Mandat ini tidak memiliki akses ke data tersebut.'
            : response.status===404 ? 'Data tidak tersedia pada cakupan aktif.'
            : 'Layanan belum dapat memuat data. Coba lagi.'
          if (active) setResult({endpoint,version:revision,error,status:response.status})
          return
        }
        const page=schema.parse(await response.json())
        if (active) setResult({endpoint,version:revision,page,error:''})
      } catch {
        if (active) setResult({endpoint,version:revision,error:controller.signal.aborted
          ? 'Koneksi terlalu lama. Coba muat ulang bagian ini.'
          : 'Data belum dapat dimuat. Periksa koneksi lalu coba lagi.'})
      } finally {
        window.clearTimeout(timer)
      }
    })()
    return ()=>{active=false;window.clearTimeout(timer);controller.abort()}
  },[endpoint,schema,revision])
  const loading=current?.version!==revision
  return {page:current?.page,loading,error:loading?'':current?.error??'',status:loading?undefined:current?.status,
    refresh:()=>setRevision(value=>value+1)}
}
