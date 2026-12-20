import {strToU8,zipSync} from 'fflate'

const main='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const pack='http://schemas.openxmlformats.org/package/2006'
const declaration='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const sheetNames=['Ringkasan','Sumber'] as const
const escapeXml=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const columns='ABCDEFGHIJK'
export type XlsxCell=string|number
const worksheet=(rows:readonly (readonly XlsxCell[])[])=>`${declaration}<worksheet xmlns="${main}"><sheetData>${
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

/** Fixed, formula-free OOXML workbook; callers supply only curated rows. */
export function annualAgendaWorkbook(summary:readonly (readonly XlsxCell[])[],sources:readonly (readonly XlsxCell[])[]) {
  const sheets=sheetNames.map((name,i)=>`<sheet name="${name}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')
  const relationships=sheetNames.map((_,i)=>`<Relationship Id="rId${i+1}" Type="${rel}/worksheet" Target="worksheets/sheet${i+1}.xml"/>`).join('')
  const overrides=sheetNames.map((_,i)=>`<Override PartName="/xl/worksheets/sheet${i+1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')
  return zipSync({
    '[Content_Types].xml':strToU8(`${declaration}<Types xmlns="${pack}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${overrides}</Types>`),
    '_rels/.rels':strToU8(`${declaration}<Relationships xmlns="${pack}/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    'xl/workbook.xml':strToU8(`${declaration}<workbook xmlns="${main}" xmlns:r="${rel}"><sheets>${sheets}</sheets></workbook>`),
    'xl/_rels/workbook.xml.rels':strToU8(`${declaration}<Relationships xmlns="${pack}/relationships">${relationships}</Relationships>`),
    'xl/worksheets/sheet1.xml':strToU8(worksheet(summary)),
    'xl/worksheets/sheet2.xml':strToU8(worksheet(sources)),
  },{mtime:new Date(2000,0,1,0,0,0)})
}
