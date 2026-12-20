import {z} from 'zod'

export const v33CapabilitiesResponse=z.strictObject({
  campaign:z.boolean(),catalogGis:z.boolean(),annualAgenda:z.boolean(),annualCash:z.boolean(),
})
export const v33CapabilitiesPath=(workspaceId:string)=>
  '/api/v1/workspaces/'+encodeURIComponent(workspaceId)+'/v33-capabilities'
