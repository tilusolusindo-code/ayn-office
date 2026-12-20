import {strToU8,zipSync} from 'fflate'
import type {AccessIdentity} from '../access/identity'
import type {QueryClient} from '../access/postgres-delegation'
import {annualExecutiveArtifactsFixture} from './annual-executive-artifacts'

const main='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const pack='http://schemas.openxmlformats.org/package/2006'
const declaration='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const sheetNames=['Ringkasan','Sumber'] as const
const escapeXml=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const columns='ABCDEFGHIJK'
type Cell=string|number
const worksheet=(rows:readonly (readonly Cell[])[])=>`${declaration}<worksheet xmlns="${main}"><sheetData>${
  rows.map((row,i)=>`<row r="${i+1}">${row.map((value,j)=>{
    const coordinate=columns[j]+String(i+1)
    if(typeof value==='number'){
      if(!Number.isSafeInteger(value))throw new Error('Invalid workbook integer')
      return `<c r="${coordinate}" t="n"><v>${value}</v></c>`
    }
    // Inline string cells are never evaluated as formulas, even if text starts with =,+,-,@.
    return `<c r="${coordinate}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`
  }).join('')}</row>`).join('')
}</sheetData></worksheet>`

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
  const sheets=sheetNames.map((name,i)=>`<sheet name="${name}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')
  const relationships=sheetNames.map((_,i)=>`<Relationship Id="rId${i+1}" Type="${rel}/worksheet" Target="worksheets/sheet${i+1}.xml"/>`).join('')
  const overrides=sheetNames.map((_,i)=>`<Override PartName="/xl/worksheets/sheet${i+1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')
  const bytes=zipSync({
    '[Content_Types].xml':strToU8(`${declaration}<Types xmlns="${pack}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${overrides}</Types>`),
    '_rels/.rels':strToU8(`${declaration}<Relationships xmlns="${pack}/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    'xl/workbook.xml':strToU8(`${declaration}<workbook xmlns="${main}" xmlns:r="${rel}"><sheets>${sheets}</sheets></workbook>`),
    'xl/_rels/workbook.xml.rels':strToU8(`${declaration}<Relationships xmlns="${pack}/relationships">${relationships}</Relationships>`),
    'xl/worksheets/sheet1.xml':strToU8(worksheet(summary)),
    'xl/worksheets/sheet2.xml':strToU8(worksheet(sources)),
  },{mtime:new Date(2000,0,1,0,0,0)})
  return {
    filename:`ayn-agenda-fixture-${report.year}-${report.metricVersion}.xlsx`,
    contentType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    bytes,
  } as const
}
