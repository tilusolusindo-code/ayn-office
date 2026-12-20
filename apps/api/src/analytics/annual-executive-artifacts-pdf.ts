import {PDFDocument} from 'pdf-lib'
import type {AccessIdentity} from '../access/identity'
import type {QueryClient} from '../access/postgres-delegation'
import {documentPdf} from '../pdf'
import {annualExecutiveArtifactsFixture} from './annual-executive-artifacts'

/** PDF-only, local synthetic export. Reauthorize the exact final artifact on every read.
 * No request payload, rendered user text, URLs, names, or raw source rows are accepted. */
export async function exportAnnualExecutiveArtifactPdfFixture(
  db:QueryClient,identity:AccessIdentity,idHash:string,workspace:string,artifactId:string,now:()=>number,
) {
  const artifact=await annualExecutiveArtifactsFixture(db,identity,idHash,workspace,now).read(artifactId)
  if(!artifact||artifact.state!=='final'||artifact.finalizedAt===null)return null

  const {report,finalizedAt}=artifact
  const {annual,months,quarters,publications}=report
  if(report.state!=='ready_for_review'||annual.count===null||
      months.some(m=>m.count===null)||quarters.some(q=>q.count===null))return null
  const covered=(b:typeof annual)=>`${b.from} sampai < ${b.toExclusive}: ${b.count} (${b.publishedDays}/${b.expectedDays} hari)`
  const version=Number(report.metricVersion.slice(1))
  const file=await documentPdf({
    title:'Laporan tahunan Agenda kantor '+report.year,
    version,confidentiality:'confidential',
    content:[
      'FINAL FIXTURE SINTETIS - bukan laporan operasional.',
      'Zona waktu: Asia/Jakarta (WIB).',
      'Metrik: jumlah entri Agenda kantor aktif yang dimulai pada periode pilihan.',
      'Versi metrik: '+report.metricVersion,
      'Provenance final: '+finalizedAt+' (UTC).',
      'Total tahunan: '+covered(annual),
      '', 'Per kuartal:', ...quarters.map(covered),
      '', 'Per bulan:', ...months.map(covered),
      '', 'Sumber: publikasi Agenda sintetis harian. Tanggal bisnis menutup hari WIB sebelumnya.',
      'Tidak mencakup Agenda pribadi, dampak, keuangan atau laporan PORA.',
      '', 'Tanggal bisnis | revisi sumber | jumlah | publikasi (UTC) | watermark (UTC)',
      ...publications.map(p=>`${p.businessDate} | ${p.revision} | ${p.count} | ${p.publishedAt} | ${p.completedThrough}`),
    ].join('\n'),
  })
  if(!file)return null

  // Pin PDF metadata to the archive clock so exporting later does not change the artifact bytes.
  const pdf=await PDFDocument.load(file,{updateMetadata:false})
  const sealedAt=new Date(finalizedAt)
  pdf.setCreationDate(sealedAt)
  pdf.setModificationDate(sealedAt)
  return {
    filename:`ayn-agenda-fixture-${report.year}-${report.metricVersion}.pdf`,
    contentType:'application/pdf',
    bytes:await pdf.save(),
  } as const
}
