import { useState } from 'react'
import {
  runtimeCampaignPoraContext,runtimeCampaignPoraContextPath,
} from '../../../packages/contracts/src/campaign-runtime-pora-context'
import { runtimeCampaignId,runtimeCampaignWorkspace } from '../../../packages/contracts/src/campaign-runtime'
import { delegationId } from '../../../packages/contracts/src/delegation'
import { poraLocations,poraRegions } from '../../../packages/contracts/src/pora-gis'
import { DeskState } from './desk-system'
import { useOfficePage } from './office-page'

type Props={workspaceId:string;mandateId:string;campaignId:string;eventId:string;enabled:boolean}
const unavailable='Konteks lokasi PORA tidak tersedia untuk pilihan ini.'

export function CampaignRuntimePoraContext({workspaceId,mandateId,campaignId,eventId,enabled}:Props) {
  if(!enabled||!runtimeCampaignWorkspace.safeParse(workspaceId).success||!delegationId.safeParse(mandateId).success||
    !runtimeCampaignId.safeParse(campaignId).success||!delegationId.safeParse(eventId).success)return null
  const endpoint=runtimeCampaignPoraContextPath(workspaceId,mandateId,campaignId.toLowerCase())
  return <ContextDisclosure key={endpoint+'#'+eventId} endpoint={endpoint} campaignId={campaignId.toLowerCase()} eventId={eventId}/>
}

export default CampaignRuntimePoraContext

function ContextDisclosure({endpoint,campaignId,eventId}:{endpoint:string;campaignId:string;eventId:string}) {
  const [open,setOpen]=useState(false)
  return <details onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>Konteks lokasi PORA</summary>
    {open&&<ContextLabel endpoint={endpoint} campaignId={campaignId} eventId={eventId}/>}
  </details>
}

function ContextLabel({endpoint,campaignId,eventId}:{endpoint:string;campaignId:string;eventId:string}) {
  const result=useOfficePage(endpoint,runtimeCampaignPoraContext)
  if(result.loading)return <DeskState kind="loading" title="Memeriksa konteks lokasi…"/>
  if(result.status===401||result.status===403||result.status===404)return <DeskState kind="empty" title={unavailable}/>
  const page=result.page
  if(!page)return <DeskState kind="error" title="Konteks lokasi belum dapat dimuat." action="Muat ulang" onAction={result.refresh}/>
  if(page.campaignId!==campaignId||page.eventId!==eventId)return <DeskState kind="empty" title={unavailable}/>
  const location=poraLocations[page.catalogId]
  return <>
    <p>{location.name} · {poraRegions[location.region].name}</p>
    <p className="desk-page-description">Katalog sintetis saat ini untuk event PORA ini. Bukan lokasi realisasi rencana.</p>
  </>
}
