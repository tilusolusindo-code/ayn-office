import type { DocumentDetail } from '@ayn/contracts'
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib'

const pageSize = [595.28,841.89] as const
const margin = 50

export async function documentPdf(document:Pick<DocumentDetail,'title'|'version'|'confidentiality'|'content'>) {
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const limit = pageSize[0] - 2*margin
  const sections = [
    {text:document.title,size:18,leading:25},
    {text:'AYN Office  ·  Versi '+document.version+'  ·  Final',size:10,leading:28},
    {text:document.content,size:11,leading:17},
  ]
  if (document.confidentiality==='confidential') {
    sections.splice(2,0,{text:'Rahasia',size:11,leading:24})
  }
  const supported = new Set(font.getCharacterSet())
  const complete = sections.every(({text})=>Array.from(text.normalize('NFC')).every((character)=>
    character==='\r'||character==='\n'||character==='\t'||supported.has(character.codePointAt(0)!)))
  if (!complete) return null

  pdf.setTitle(document.title)
  pdf.setCreator('AYN Office')
  let page = pdf.addPage([...pageSize])
  let y = pageSize[1]-margin
  for (const {text,size,leading} of sections) {
    const draw = (value:string) => {
      if (y < margin) {page=pdf.addPage([...pageSize]);y=pageSize[1]-margin}
      if (value) page.drawText(value,{x:margin,y,size,font,color:rgb(0.15,0.13,0.14)})
      y-=leading
    }
    for (const paragraph of text.normalize('NFC').replaceAll('\t','    ').split(/\r\n|\r|\n/)) {
      let line = ''
      let width = 0
      for (const token of paragraph.match(/\S+| +/g) ?? []) {
        const nextWidth = font.widthOfTextAtSize(token,size)
        if (width+nextWidth>limit && line) {draw(line.trimEnd());line='';width=0}
        if (!line && !token.trim()) continue
        if (nextWidth<=limit) {line+=token;width+=nextWidth;continue}
        for (const character of token) {
          const characterWidth = font.widthOfTextAtSize(character,size)
          if (width+characterWidth>limit && line) {draw(line);line='';width=0}
          line+=character
          width+=characterWidth
        }
      }
      draw(line.trimEnd())
    }
  }
  return pdf.save()
}
