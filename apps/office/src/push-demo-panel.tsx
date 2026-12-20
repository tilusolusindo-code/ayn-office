import {OfficeIcon} from './office-icon'
import { pushBrowserConfig,pushBrowserSubscription,pushClickResult,pushDemoDevice,pushDemoPath,pushDemoStatus } from '@ayn/contracts'
import { useEffect,useState } from 'react'
import type { FormEvent } from 'react'
import {DeskPageHeader,DeskState} from './desk-system'
import type { PushDemoPreferences } from '@ayn/contracts'
import { clearPushDemoDevice,pushDeviceKey as deviceKey } from './push-device-local'

const clock=(minute:number|null)=>minute===null?'':String(Math.floor(minute/60)).padStart(2,'0')+':'+String(minute%60).padStart(2,'0')
const minutes=(value:FormDataEntryValue|null)=>typeof value==='string'&&/^\d{2}:\d{2}$/.test(value)
  ? Number(value.slice(0,2))*60+Number(value.slice(3)) : null
function storedDevice() {
  try {
    const previous=pushDemoDevice.safeParse({deviceId:sessionStorage.getItem(deviceKey)})
    return previous.success?previous.data.deviceId:undefined
  } catch {return undefined}
}

export function PushDemoPanel() {
  const [device,setDevice]=useState<string>(()=>crypto.randomUUID())
  const [status,setStatus]=useState<{enabled:boolean;preferences:PushDemoPreferences}>()
  const [browser,setBrowser]=useState<{publicKey:string;linked:boolean}>()
  const [message,setMessage]=useState('')
  const [loadError,setLoadError]=useState('')
  const [availability,setAvailability]=useState<'loading'|'hidden'|'ready'|'retrying'>('loading')
  const [busy,setBusy]=useState(false)
  const [tick,setTick]=useState(0)
  useEffect(()=>{
    const prior=storedDevice()
    if (prior&&prior!==device) {setDevice(prior);return}
    const abort=new AbortController()
    void (async()=>{
      try {
        const result=await fetch(pushDemoPath+'/device?deviceId='+encodeURIComponent(device),{cache:'no-store',signal:abort.signal})
        if (result.ok) {
          const parsed=pushDemoStatus.parse(await result.json())
          if (!abort.signal.aborted) {setStatus(parsed);setAvailability('ready');setLoadError('')}
          if (parsed.enabled&&'Notification' in window&&'serviceWorker' in navigator&&'PushManager' in window) {
            const config=await fetch(pushDemoPath+'/browser?deviceId='+encodeURIComponent(device),{cache:'no-store',signal:abort.signal})
            if (!abort.signal.aborted) setBrowser(config.ok?pushBrowserConfig.parse(await config.json()):undefined)
          } else if (!abort.signal.aborted) setBrowser(undefined)
        } else if (!abort.signal.aborted) {
          if ([401,403,404].includes(result.status)) {setStatus(undefined);setAvailability('hidden');setLoadError('')}
          else setLoadError('Preferensi tidak dapat dimuat. Periksa koneksi dan coba lagi.')
        }
      } catch {
        if (!abort.signal.aborted) setLoadError('Preferensi tidak dapat dimuat. Periksa koneksi dan coba lagi.')
      }
    })()
    return ()=>abort.abort()
  },[device,tick])
  useEffect(()=>{
    const controller=new AbortController()
    const follow=async ()=>{
      const hash=window.location.hash
      const tag=/^#push=([a-f0-9]{32})$/.exec(hash)?.[1]
      if (!tag) return
      try {
        const response=await fetch(pushDemoPath+'/open',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({tag}),cache:'no-store',signal:controller.signal})
        if (controller.signal.aborted||window.location.hash!==hash) return
        if (response.ok) {
          const {section}=pushClickResult.parse(await response.json())
          if (controller.signal.aborted||window.location.hash!==hash) return
          window.history.replaceState(null,'',window.location.pathname+window.location.search+
            (section==='agenda'?'#agenda-title':'#access-notifications-title'))
          window.dispatchEvent(new HashChangeEvent('hashchange'))
          return
        } else if (response.status!==404) return
        window.history.replaceState(null,'',window.location.pathname+window.location.search)
      } catch { /* Preserve the fragment if the private route cannot be checked. */ }
    }
    void follow()
    window.addEventListener('hashchange',follow)
    return ()=>{controller.abort();window.removeEventListener('hashchange',follow)}
  },[])
  if (!status) return availability!=='hidden'&&(loadError||availability==='retrying')?<section className="agenda-panel office-module push-settings desk-page" aria-labelledby="push-demo-title">
    <DeskPageHeader id="push-demo-title" title="Pengaturan notifikasi simulasi" kicker="Perangkat" icon="bell"/>
    {loadError?<p role="alert">{loadError} <button type="button" onClick={()=>{setAvailability('retrying');setLoadError('');setTick(n=>n+1)}}>Coba lagi</button></p>
      :<DeskState kind="loading" title="Memuat preferensi perangkat…"/>}
  </section>:null

  async function save(path:string,method:string,body:object) {
    setBusy(true)
    setMessage('')
    try {
      const result=await fetch(pushDemoPath+path,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
      if (!result.ok) {setMessage('Perubahan tidak tersimpan. Periksa sesi, jam tenang, atau perangkat demo.');return false}
      setTick(n=>n+1)
      setMessage('Pilihan simulasi tersimpan.')
      return true
    } catch {setMessage('Sesi simulasi tidak dapat dihubungi.');return false}
    finally {setBusy(false)}
  }
  async function preferences(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data=new FormData(event.currentTarget)
    await save('/preferences','PUT',{
      access:data.has('access'),tasks:data.has('tasks'),approvals:data.has('approvals'),
      agenda:data.has('agenda'),briefing:data.has('briefing'),briefingAt:minutes(data.get('briefingAt'))??480,
      quietStart:minutes(data.get('quietStart')),quietEnd:minutes(data.get('quietEnd')),
      offsetMinutes:-new Date().getTimezoneOffset(),
    })
  }
  async function browserOptIn() {
    if (!browser||busy) return
    setBusy(true)
    setMessage('')
    try {
      // Must be called directly from the user's button click.
      if (await Notification.requestPermission()!=='granted') {setMessage('Izin notifikasi belum diberikan.');return}
      const registration=await navigator.serviceWorker.getRegistration()
      if (!registration?.active) {setMessage('Service worker belum aktif. Muat ulang halaman kemudian coba lagi.');return}
      const applicationServerKey=Uint8Array.from(atob(browser.publicKey.replace(/-/g,'+').replace(/_/g,'/')+'='),c=>c.charCodeAt(0))
      const existing=await registration.pushManager.getSubscription()
      const registered=existing??await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey})
      const activeKey=new Uint8Array(registered.options.applicationServerKey??new ArrayBuffer(0))
      if (activeKey.length!==applicationServerKey.length||activeKey.some((byte,i)=>byte!==applicationServerKey[i])) {
        setMessage('Pendaftaran browser memakai konfigurasi lain. Tidak ada pilihan lama yang diubah.')
        return
      }
      const input=pushBrowserSubscription.safeParse({
        deviceId:device,endpoint:registered.endpoint,expirationTime:registered.expirationTime,keys:registered.toJSON().keys,
      })
      if (!input.success) {
        if (!existing) await registered.unsubscribe().catch(()=>false)
        setMessage('Pendaftaran browser tidak didukung.')
        return
      }
      try {
        const result=await fetch(pushDemoPath+'/browser',{method:'PUT',
          headers:{'Content-Type':'application/json'},body:JSON.stringify(input.data)})
        if (!result.ok) {
          if (!existing) await registered.unsubscribe().catch(()=>false)
          setMessage('Pendaftaran push ditolak oleh pengaturan uji.')
          return
        }
        setTick(n=>n+1)
        setMessage('Push browser diaktifkan untuk uji development.')
      } catch {
        // An uncertain registration is retried with the same browser endpoint/device id.
        setMessage('Status pendaftaran belum pasti. Muat ulang halaman atau coba lagi.')
      }
    } catch {setMessage('Browser tidak dapat mendaftarkan notifikasi push.')}
    finally {setBusy(false)}
  }

  async function browserOptOut() {
    if (!await save('/browser','DELETE',{deviceId:device})) return
    const registration=await navigator.serviceWorker.getRegistration().catch(()=>undefined)
    const subscription=await registration?.pushManager.getSubscription().catch(()=>undefined)
    await subscription?.unsubscribe().catch(()=>false)
    setMessage('Pengiriman ke browser ini sudah dinonaktifkan di AYN.')
  }
  return <section className="agenda-panel office-module push-settings desk-page" aria-labelledby="push-demo-title">
    <DeskPageHeader id="push-demo-title" title="Pengaturan notifikasi simulasi" kicker="Perangkat" icon="bell"/>
    <div className="premium-device-strip"><span className="desk-label">Perangkat ini · Staging</span>
    <h3>{status.enabled?'Perangkat simulasi aktif.':'Perangkat simulasi belum aktif.'}</h3>
    <p>Simulasi tidak mengirim push nyata tanpa izin perangkat.</p>
    <div className="desk-toolbar"><button type="button" disabled={busy} onClick={async()=>{
      if (status.enabled) {
        if (browser?.linked) await browserOptOut()
        if (await save('/device','DELETE',{deviceId:device})) {clearPushDemoDevice();setDevice(crypto.randomUUID())}
      } else {
        // Keep the identifier before sending so a retry after an uncertain response is idempotent.
        try {sessionStorage.setItem(deviceKey,device)} catch { /* still usable in this page */ }
        await save('/device','PUT',{deviceId:device})
      }
    }}>{status.enabled?'Nonaktifkan perangkat simulasi':'Aktifkan perangkat simulasi'}</button>
    {status.enabled&&browser && (browser.linked
      ? <button disabled={busy} type="button" onClick={()=>void browserOptOut()}>Nonaktifkan push browser</button>
      : <button disabled={busy} type="button" onClick={()=>void browserOptIn()}>Izinkan push browser untuk uji</button>)}
    </div></div>
    <form className="desk-push-preferences premium-notification-settings" key={JSON.stringify(status.preferences)} onSubmit={preferences}>
      <fieldset disabled={busy}>
        <legend>Preferensi pengiriman</legend>
        <label className="desk-toggle"><input name="access" type="checkbox" defaultChecked={status.preferences.access}/> Akses</label>
        <label className="desk-toggle"><input name="tasks" type="checkbox" defaultChecked={status.preferences.tasks}/> Tugas dan tenggat</label>
        <label className="desk-toggle"><input name="approvals" type="checkbox" defaultChecked={status.preferences.approvals}/> Persetujuan</label>
        <label className="desk-toggle"><input name="agenda" type="checkbox" defaultChecked={status.preferences.agenda}/> Agenda lokal (15 menit sebelum mulai)</label>
        <label className="desk-toggle"><input name="briefing" type="checkbox" defaultChecked={status.preferences.briefing}/> Briefing agenda harian</label>
        <div className="desk-push-time"><label>Jam briefing lokal<input name="briefingAt" type="time" required defaultValue={clock(status.preferences.briefingAt)} /></label>
        <label>Mulai jam tenang<input name="quietStart" type="time" defaultValue={clock(status.preferences.quietStart)} /></label>
        <label>Akhir jam tenang<input name="quietEnd" type="time" defaultValue={clock(status.preferences.quietEnd)} /></label>
        </div><button className="agenda-primary">Simpan preferensi simulasi</button>
      </fieldset>
    </form>
    {loadError&&<p role="alert">{loadError} <button type="button" onClick={()=>{setLoadError('');setTick(n=>n+1)}}><span className="office-refresh-label"><OfficeIcon name="refresh"/>Muat ulang preferensi</span></button></p>}
    {message&&<p role="status">{message}</p>}
  </section>
}
