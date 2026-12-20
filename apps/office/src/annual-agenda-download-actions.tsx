import {annualAgendaDownloadPath} from '@ayn/contracts'
import type {AnnualAgendaDownloadFormat} from '@ayn/contracts'
import {useEffect,useRef,useState} from 'react'
import {AnnualAgendaManifest} from './annual-agenda-manifest'

type Props={workspaceId:string;mandateId:string;artifactId:string;year:number}
type Notice={kind:'status'|'alert';text:string}
const mime:Record<AnnualAgendaDownloadFormat,string>={
  pdf:'application/pdf',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
}

export function AnnualAgendaDownloadActions(scope:Props) {
  return <ScopedDownloads key={JSON.stringify(scope)} {...scope}/>
}

function ScopedDownloads({workspaceId,mandateId,artifactId,year}:Props) {
  const request=useRef<AbortController|null>(null)
  const urls=useRef(new Map<string,number>())
  const [busy,setBusy]=useState<AnnualAgendaDownloadFormat|null>(null)
  const [notice,setNotice]=useState<Notice>()
  useEffect(()=>{
    const activeUrls=urls.current
    return ()=>{
      request.current?.abort()
      request.current=null
      for(const [url,timer] of activeUrls){
        window.clearTimeout(timer)
        URL.revokeObjectURL(url)
      }
      activeUrls.clear()
    }
  },[])

  async function download(format:AnnualAgendaDownloadFormat) {
    if(request.current)return
    const controller=new AbortController()
    request.current=controller
    const timer=window.setTimeout(()=>controller.abort(),12_000)
    setBusy(format)
    setNotice(undefined)
    try {
      const response=await fetch(annualAgendaDownloadPath(workspaceId,artifactId,format,mandateId),{
        method:'POST',cache:'no-store',credentials:'same-origin',signal:controller.signal,
      })
      if(request.current!==controller)return
      if(!response.ok){
        const text=response.status===404||response.status===403?'Unduhan tidak tersedia untuk arsip atau mandat ini.'
          :response.status===401?'Sesi berakhir. Masuk kembali untuk mengunduh.'
          :'Layanan unduhan belum tersedia. Coba lagi.'
        setNotice({kind:'alert',text})
        return
      }
      if(response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()!==mime[format]){
        setNotice({kind:'alert',text:'Format berkas tidak sesuai. Unduhan dibatalkan.'})
        return
      }
      const bytes=await response.blob()
      if(request.current!==controller)return
      if(bytes.size===0){
        setNotice({kind:'alert',text:'Berkas kosong. Unduhan dibatalkan.'})
        return
      }
      const local=URL.createObjectURL(bytes)
      const release=window.setTimeout(()=>{
        URL.revokeObjectURL(local)
        urls.current.delete(local)
      },15_000)
      urls.current.set(local,release)
      const anchor=document.createElement('a')
      anchor.href=local
      // Neither the artifact ID nor a server-supplied filename is exposed.
      anchor.download='ayn-agenda-tahunan-'+year+'.'+format
      document.body.append(anchor)
      try {anchor.click()} finally {anchor.remove()}
      setNotice({kind:'status',text:'Unduhan '+format.toUpperCase()+' dimulai.'})
    } catch {
      if(request.current===controller)setNotice({kind:'alert',text:'Unduhan belum dimulai. Coba lagi.'})
    } finally {
      window.clearTimeout(timer)
      if(request.current===controller){request.current=null;setBusy(null)}
    }
  }

  return <>
    <div className="agenda-actions">
      {(['pdf','xlsx'] as const).map(format=><button key={format} className="native-secondary" type="button"
        disabled={busy!==null} onClick={()=>void download(format)}>
        {busy===format?'Menyiapkan '+format.toUpperCase()+'…':'Unduh '+format.toUpperCase()}
      </button>)}
    </div>
    <AnnualAgendaManifest workspaceId={workspaceId} mandateId={mandateId} artifactId={artifactId} year={year}/>
    {notice&&<p className="desk-page-description" role={notice.kind}>{notice.text}</p>}
  </>
}
