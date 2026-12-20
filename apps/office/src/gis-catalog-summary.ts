import {poraLocations} from '@ayn/contracts'
import type {catalogGisResponse} from '../../../packages/contracts/src/catalog-gis'

type Catalog=ReturnType<typeof catalogGisResponse.parse>
type Period=Catalog['period']

/** A catalog response can replace the paged counts, not the paged markers. */
export function currentGisCatalogSummary(page:Catalog|undefined,workspaceId:string,period:Period) {
  if(!page||page.workspaceId!==workspaceId||page.period.from!==period.from||
    page.period.toExclusive!==period.toExclusive)return undefined
  const summary={north:{pora:0,agenda:0,points:0},south:{pora:0,agenda:0,points:0}}
  for(const cell of page.cells){
    const region=summary[poraLocations[cell.catalogId].region]
    region.pora+=cell.poraEvents
    region.agenda+=cell.officeAgenda
    if(cell.poraEvents>0||cell.officeAgenda>0)region.points++
  }
  return summary
}
