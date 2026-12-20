import {DeskState} from './desk-system'
import {NativeSheet} from './native-ui'
import { demoCatalog,demoCheckout,demoDashboard,demoGift } from '@ayn/contracts'
import { useRef,useState } from 'react'
import { useOfficePage } from './office-page'

const entries=Object.entries(demoCatalog) as [keyof typeof demoCatalog,(typeof demoCatalog)[keyof typeof demoCatalog]][]
export function CommerceDemo({endpoint}:{endpoint:string}) {
  const [open,setOpen]=useState(false)
  return <div className="desk-admin-mandates">
    <button type="button" aria-expanded={open} onClick={()=>setOpen(!open)}>{open?'Tutup perdagangan demo':'Buka perdagangan demo'}</button>
    {open&&<CommerceBody endpoint={endpoint} />}
  </div>
}
function CommerceBody({endpoint}:{endpoint:string}) {
  const {page,loading,error,refresh}=useOfficePage(endpoint,demoDashboard)
  const pending=useRef(false)
  const giftId=useRef(crypto.randomUUID())
  const orderId=useRef(crypto.randomUUID())
  const [busy,setBusy]=useState(false)
  const [notice,setNotice]=useState('')
  const [action,setAction]=useState<'card'|'order'>()
  async function place(path:string,data:object) {
    if (pending.current) return false
    pending.current=true
    setBusy(true)
    setNotice('')
    try {
      const result=await fetch(endpoint+'/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
      if (!result.ok) {
        setNotice(result.status===409?'Simulasi ditolak. Periksa saldo gift card atau permintaan sebelumnya.':'Simulasi tidak dapat disimpan.')
        return false
      }
      setNotice('Simulasi tersimpan. Tidak ada pembayaran nyata.')
      refresh()
      return true
    } catch {
      setNotice('Hasil belum pasti. Muat ulang daftar sebelum mengirim ulang.')
      return false
    } finally {
      pending.current=false
      setBusy(false)
    }
  }
  return <section className="desk-admin-flow" aria-label="Perdagangan demo">
    <header className="desk-toolbar desk-admin-toolbar"><div><p className="desk-page-kicker">Simulasi</p><h3>Perdagangan demo</h3></div><button type="button" disabled={busy||loading} onClick={refresh}>Perbarui perdagangan demo</button></header>
    <p className="desk-admin-note">Kredit sintetis. Tidak ada pembayaran atau pengiriman barang.</p>
    {!action&&notice&&<p role="status">{notice}</p>}
    {loading&&<DeskState kind="loading" title="Memuat simulasi…"/>}
    {error&&<DeskState kind="error" title="Perdagangan demo belum tersedia" detail={error} action="Coba lagi" onAction={refresh}/>}
    <div className="desk-toolbar desk-admin-actions">
      {page?.canIssue&&<button type="button" disabled={busy||loading} onClick={()=>{setNotice('');setAction('card')}}>Terbitkan gift card</button>}
      {page&&<button type="button" className="agenda-primary" disabled={busy||loading} onClick={()=>{setNotice('');setAction('order')}}>Buat pesanan demo</button>}
    </div>
    {page?.canIssue&&<NativeSheet open={action==='card'} title="Terbitkan gift card" onClose={()=>{if(!busy)setAction(undefined)}}><form className="agenda-editor" onSubmit={async e=>{
      e.preventDefault()
      const input=demoGift.safeParse({id:giftId.current,credits:Number(new FormData(e.currentTarget).get('credits'))})
      if (input.success&&await place('gifts',input.data)) {giftId.current=crypto.randomUUID();setAction(undefined)}
    }}>
      {notice&&<p role="status">{notice}</p>}
      <label>Kredit gift card demo<select name="credits"><option>25</option><option>50</option><option>100</option></select></label>
      <button disabled={busy||loading}>Buat gift card demo</button>
    </form></NativeSheet>}
    {page&&<NativeSheet open={action==='order'} title="Buat pesanan demo" onClose={()=>{if(!busy)setAction(undefined)}}><form className="agenda-editor" onSubmit={async e=>{
      e.preventDefault()
      const form=e.currentTarget
      const data=new FormData(form)
      const input=demoCheckout.safeParse({id:orderId.current,giftId:data.get('gift')||null,
        items:entries.map(([sku])=>({sku,quantity:Number(data.get(sku))})).filter(row=>row.quantity>0)})
      if (!input.success) {setNotice('Pilih minimal satu produk dengan jumlah 1–5.');return}
      if (await place('orders',input.data)) {orderId.current=crypto.randomUUID();form.reset();setAction(undefined)}
    }}>
      {notice&&<p role="status">{notice}</p>}
      <fieldset className="agenda-fields" disabled={busy||loading}>
        <legend>Keranjang demo</legend>
        {entries.map(([sku,item])=><label key={sku}>{item.label} ({item.credits} kredit)
          <input type="number" name={sku} min={0} max={5} step={1} defaultValue={0} required />
        </label>)}
        <label>Gift card demo<select name="gift"><option value="">Tanpa gift card</option>
          {page.cards.filter(card=>card.balance>0).map(card=><option key={card.id} value={card.id}>Kartu {card.id.slice(0,8)} · {card.balance} kredit</option>)}
        </select></label>
        <button>Simpan pesanan simulasi</button>
      </fieldset>
    </form></NativeSheet>}
    {page&&<div className="desk-admin-demo-grid"><div className="desk-worklist">
      <h4>Saldo gift card demo</h4>
      {!page.cards.length&&<DeskState kind="empty" title="Belum ada gift card."/>}<ul>{page.cards.map(card=><li key={card.id}>Kartu {card.id.slice(0,8)}: {card.balance}/{card.initial} kredit</li>)}</ul>
      </div><div className="desk-worklist"><h4>Pesanan simulasi terbaru</h4>
      {!page.orders.length&&<DeskState kind="empty" title="Belum ada pesanan demo."/>}<ul>{page.orders.map(item=><li key={item.id}>{item.total} kredit · {item.items.map(line=>line.quantity+' × '+demoCatalog[line.sku].label).join(', ')}</li>)}</ul>
      </div></div>}
  </section>
}
