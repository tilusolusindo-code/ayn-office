/// <reference types="vite/client" />

import {DeskState} from './desk-system'
import type {AccessMandate} from './access-labels'

export function campaignMandates(mandates:readonly AccessMandate[]) {
  return mandates.filter(m=>m.workspaceId.startsWith('fixture-')&&!m.divisionId&&
    ((!m.eventId&&(m.role==='owner'||m.role==='assistant'))||(Boolean(m.eventId)&&m.role==='event_lead')))
}

export function V3ReadError({status,error,retry}:{status?:number;error:string;retry:()=>void}) {
  if(status===401) return <DeskState kind="error" title="Sesi berakhir" detail="Masuk kembali untuk melanjutkan."/>
  if(status===403||status===404) return <DeskState kind="error" title="Data belum tersedia untuk cakupan ini"/>
  return <DeskState kind="error" title="Data belum dapat dimuat" detail={error} action="Coba lagi" onAction={retry}/>
}
