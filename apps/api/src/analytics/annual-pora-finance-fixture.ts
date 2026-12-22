import type {QueryClient} from '../access/postgres-delegation'
import {postgresAnnualPoraCoverage} from './postgres-annual-pora-coverage'

/** Rehearsal adapter; the native reader still resolves the exact scoped mandate. */
export async function reviewAnnualPoraFinanceFixture(db:QueryClient,workspace:string,year:number,checkedAtMs:number) {
  if(!/^fixture-[a-z0-9-]{1,60}$/.test(workspace))return null
  const result=await postgresAnnualPoraCoverage(db,workspace,year,checkedAtMs)
  return result?{synthetic:true,...result} as const:null
}
