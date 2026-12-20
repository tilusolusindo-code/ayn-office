import type {AnnualAgendaDownloadFormat} from '../../../../packages/contracts/src/annual-agenda-download'
import {annualAgendaWorkbook} from './annual-agenda-workbook'
import type {XlsxCell} from './annual-agenda-workbook'

export type SealedAnnualAgenda={year:number;capturedAt:string;finalizedAt:string;monthly:readonly number[]}
const source='Entri Agenda kantor aktif pada saat pengambilan; waktu mulai dihitung dalam WIB.'
const boundaries='Tidak mencakup agenda pribadi, kas, dampak, atau histori di luar Agenda kantor.'
export async function renderSealedAnnualAgenda(archive:SealedAnnualAgenda,format:AnnualAgendaDownloadFormat) {
  const {year,monthly,capturedAt,finalizedAt}=archive
  const quarter=Array.from({length:4},(_,i)=>monthly.slice(i*3,i*3+3).reduce((a,b)=>a+b,0))
  const annual=quarter.reduce((a,b)=>a+b,0)
  const title='Laporan tahunan Agenda kantor '+year
  const summary:XlsxCell[][]=[
    [title],['Status','Arsip final'],['Tahun',year],['Zona waktu','Asia/Jakarta (WIB)'],
    ['Awal inklusif WIB',year+'-01-01'],['Akhir eksklusif WIB',(year+1)+'-01-01'],
    ['Total entri',annual],['Periode','Jumlah'],
    ...quarter.map((n,i)=>['Kuartal '+(i+1),n]),...monthly.map((n,i)=>['Bulan '+(i+1),n]),
  ]
  const provenance:XlsxCell[][]=[
    ['Sumber',source],['Diambil (UTC)',capturedAt],['Final (UTC)',finalizedAt],
    ['Cakupan',boundaries],['Sifat arsip','Angka tidak dihitung ulang saat unduh.'],
  ]
  const filename='ayn-agenda-tahunan-'+year+'.'+format
  if(format==='xlsx')return {
    filename,contentType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    bytes:annualAgendaWorkbook(summary,provenance),
  }
  const [{documentPdf},{PDFDocument}]=await Promise.all([import('../pdf'),import('pdf-lib')])
  const file=await documentPdf({
    title,version:1,confidentiality:'confidential',
    content:[...summary.slice(1).map(r=>r.join(': ')),'',...provenance.map(r=>r.join(': '))].join('\n'),
  })
  if(!file)return null
  const pdf=await PDFDocument.load(file,{updateMetadata:false})
  const stamped=new Date(finalizedAt)
  pdf.setCreationDate(stamped)
  pdf.setModificationDate(stamped)
  return {filename,contentType:'application/pdf',bytes:await pdf.save()}
}
