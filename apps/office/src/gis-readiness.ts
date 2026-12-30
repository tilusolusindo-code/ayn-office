/** Map modes for the full-screen view. Only "kegiatan" has real data; the rest stay empty unless the sample preview is on. */
export const MODES=[['kesiapan','Kesiapan Operasional'],['canvasing','Canvasing'],['apk','Alat Peraga'],['saksi','Saksi TPS'],['kegiatan','Kegiatan'],['dapil','Dapil']] as const
export type Mode=(typeof MODES)[number][0]
type Part='agenda'|'saksi'|'canvasing'|'apk'
export const PARTS:readonly (readonly [Part,string])[]=[['agenda','Agenda kantor'],['saksi','Saksi TPS'],['canvasing','Canvasing'],['apk','Alat peraga']]
const WEIGHT:Record<Part,number>={agenda:30,saksi:25,canvasing:25,apk:20}
const hash=(text:string)=>[...text].reduce((h,c)=>Math.imul(h^c.charCodeAt(0),16777619)>>>0,2166136261)
const sampleValue=(part:Part,key:string)=>30+hash(part+key)%70
/** Undefined means "no data". Numbers exist only in the labelled, deterministic sample preview. */
export function areaScore(mode:Mode|Part,key:string,sample:boolean):number|undefined{
  if(!sample||mode==='kegiatan'||mode==='dapil')return undefined
  if(mode==='kesiapan')return Math.round(PARTS.reduce((sum,[part])=>sum+sampleValue(part,key)*WEIGHT[part],0)/100)
  return sampleValue(mode,key)
}
const DAPIL_COLORS=['#2a9d8f','#e9a23b','#4f7cac','#8a6fb3','#5aa469','#d1665a','#0891b2','#be185d','#65a30d','#7c3aed']
/** DPRD DKI 2024 grouping by kecamatan name. Not yet checked against the KPU attachment. */
const DAPIL:string[][]=[['gambir','tanahabang','menteng','senen','cempakaputih','joharbaru','kemayoran','sawahbesar'],['koja','cilincing','kelapagading','kepulauanseribuutara','kepulauanseribuselatan'],['penjaringan','pademangan','tanjungpriok'],['cakung','pulogadung','matraman'],['durensawit','jatinegara','kramatjati'],['makasar','cipayung','ciracas','pasarrebo'],['setiabudi','kebayoranbaru','cilandak','kebayoranlama','pesanggrahan'],['tebet','pancoran','mampangprapatan','pasarminggu','jagakarsa'],['tambora','cengkareng','kalideres'],['tamansari','grogolpetamburan','palmerah','kebonjeruk','kembangan']]
export function dapilOf(name:unknown):number|undefined{
  const key=String(name??'').toLowerCase().replace(/[^a-z]/g,'')
  const index=DAPIL.findIndex(list=>list.includes(key))
  return index<0?undefined:index+1
}
export function areaColor(mode:Mode,key:string,name:unknown,sample:boolean,events:number):string{
  if(mode==='dapil'){const n=dapilOf(name);return n?DAPIL_COLORS[n-1]!:'#b8bec6'}
  if(mode==='kegiatan')return events?'#be185d':'#b8bec6'
  const score=areaScore(mode,key,sample)
  return score===undefined?'#b8bec6':score>=75?'#16a34a':score>=50?'#eab308':'#dc2626'
}
