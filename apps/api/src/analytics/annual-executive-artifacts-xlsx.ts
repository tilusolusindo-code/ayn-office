import type {AccessIdentity} from '../access/identity'
import type {QueryClient} from '../access/postgres-delegation'
import {annualExecutiveArtifactsFixture} from './annual-executive-artifacts'
import {annualAgendaWorkbook} from './annual-agenda-workbook'
import type {XlsxCell as Cell} from './annual-agenda-workbook'

/** Fixture-only workbook with two fixed sheets and no macros, hyperlinks, formulas, or external targets.
 * Each export reauthorizes the exact final archive and ignores live source rows. */
export async function exportAnnualExecutiveArtifactXlsxFixture(
  db:QueryClient,identity:AccessIdentity,idHash:string,workspace:string,artifactId:string,now:()=>number,
) {
  const artifact=await annualExecutiveArtifactsFixture(db,identity,idHash,workspace,now).read(artifactId)
  if(!artifact||artifact.state!=='final'||artifact.finalizedAt===null)return null
  const {report,finalizedAt}=artifact
  const {annual,months,quarters,publications}=report
  if(report.state!=='ready_for_review'||annual.count===null||
    months.some(m=>m.count===null)||quarters.some(q=>q.count===null))return null
  const partition=(label:string,b:typeof annual):Cell[]=>[
    label,b.from,b.toExclusive,b.expectedDays,b.publishedDays,b.count!,
  ]
  const summary:Cell[][]=[
    ['Laporan tahunan Agenda kantor - FINAL FIXTURE SINTETIS'],
    ['Tahun',report.year],['Zona waktu',report.timezone],['Versi metrik',report.metricVersion],
    ['Final pada (UTC)',finalizedAt],['Metrik','Entri Agenda kantor aktif yang dimulai pada periode pilihan'],
    ['Batasan','Tidak mencakup Agenda pribadi, dampak, keuangan atau PORA'],
    ['Periode','Mulai WIB','Akhir eksklusif WIB','Hari yang diperlukan','Hari terbit','Jumlah'],
    partition('Tahun',annual),
    ...quarters.map((q,i)=>partition('Kuartal '+(i+1),q)),
    ...months.map((m,i)=>partition('Bulan '+(i+1),m)),
  ]
  const sources:Cell[][]=[
    ['Tanggal bisnis menutup hari WIB sebelumnya. Waktu publikasi dan watermark dalam UTC.'],
    ['Tanggal bisnis','Revisi sumber','Jumlah','Publikasi (UTC)','Watermark (UTC)'],
    ...publications.map(p=>[p.businessDate,p.revision,p.count,p.publishedAt,p.completedThrough]),
  ]
  return {
    filename:`ayn-agenda-fixture-${report.year}-${report.metricVersion}.xlsx`,
    contentType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    bytes:annualAgendaWorkbook(summary,sources),
  } as const
}
