import {approvalTaskFollowUpCommand} from '@ayn/contracts'
import {useRef,useState} from 'react'
import type {FormEvent} from 'react'

type Source={version:number}
type Command={id:string;title:string;dueAt:string;sourceVersion:number;confirm:true}

export function ApprovalTaskForm({item,path,simulation=false,onSaved}:{item:Source;path:string;simulation?:boolean;onSaved?:()=>void}) {
  const draft=useRef<Command|undefined>(undefined)
  const pending=useRef(false)
  const [state,setState]=useState<'closed'|'edit'|'pending'|'retry'|'saved'|'blocked'>('closed')
  const [message,setMessage]=useState('')
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if(pending.current||(state!=='edit'&&state!=='retry'))return
    if(!draft.current){
      const values=new FormData(event.currentTarget)
      const due=Date.parse(String(values.get('due')??'')+':00+07:00')
      const parsed=approvalTaskFollowUpCommand.safeParse({
        id:crypto.randomUUID(),title:values.get('title'),dueAt:Number.isFinite(due)?new Date(due).toISOString():null,
        sourceVersion:item.version,confirm:values.get('confirmed')==='on',
      })
      if(!parsed.success||due<=Date.now()){
        setMessage('Isi judul baru, pilih tenggat mendatang, lalu konfirmasi.')
        return
      }
      draft.current=parsed.data
    }
    const command=draft.current
    pending.current=true
    setState('pending');setMessage('')
    try{
      const response=await fetch(path,{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},
        body:JSON.stringify(command),signal:AbortSignal.timeout(12_000)})
      if(response.status===409){
        setState('blocked')
        setMessage('Tindak lanjut sudah terkait atau pengajuan berubah. Perbarui persetujuan sebelum melanjutkan.')
      }else if([401,403,404].includes(response.status)){
        setState('blocked')
        setMessage('Tindak lanjut tidak tersedia untuk sesi atau mandat ini.')
      }else{
        if(![200,201].includes(response.status)||(await response.json()).id!==command.id)throw new Error('receipt')
        setState('saved')
        onSaved?.()
      }
    }catch{
      setState('retry');setMessage('Hasil belum terkonfirmasi. Coba lagi dengan permintaan yang sama.')
    }finally{pending.current=false}
  }

  if(state==='closed')return <button type="button" className="queue-quiet" onClick={()=>setState('edit')}>Siapkan tindak lanjut{simulation?' simulasi':''}</button>
  if(state==='saved')return <p role="status">Tugas{simulation?' simulasi':''} tercatat untuk pengaju.</p>
  if(state==='blocked')return <p role="alert">{message}</p>
  return <form className="approval-composer" onSubmit={submit}>
    <p className="queue-notice">Tugas{simulation?' simulasi':''} untuk pengaju. Isi pengajuan dan catatan keputusan tidak disalin.</p>
    {message&&<p className="approval-state" role="alert">{message}</p>}
    <div className="approval-fields">
      <label>Judul tugas<input name="title" maxLength={160} required disabled={state!=='edit'}/></label>
      <label>Tenggat (WIB)<input type="datetime-local" name="due" required disabled={state!=='edit'}/></label>
      <label><input type="checkbox" name="confirmed" required disabled={state!=='edit'}/> Konfirmasi buat tugas untuk pengaju</label>
    </div>
    <button type="submit" className="agenda-primary" disabled={state==='pending'}>
      {state==='pending'?'Menyimpan…':state==='retry'?'Coba lagi':simulation?'Buat tugas simulasi':'Buat tugas'}
    </button>
  </form>
}
