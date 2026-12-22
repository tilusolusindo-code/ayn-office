const maxQuery=100
const resultLimit=20
const context=35

/** Search only the text the viewer has already received and is authorized to show. */
export function findSavedDocumentText(text:string,input:string) {
  const query=Array.from(input.trim()).slice(0,maxQuery).join('')
  const entries:{line:number;left:string;match:string;right:string}[]=[]
  if (!query) return {entries,total:0}
  const escaped=query.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
  const pattern=new RegExp(escaped,'giu')
  let total=0
  const lines=text.split(/\r\n|\n|\r/)
  for (const [index,line] of lines.entries()) {
    for (const hit of line.matchAll(pattern)) {
      total++
      if (entries.length>=resultLimit) continue
      const left=Array.from(line.slice(0,hit.index))
      const right=Array.from(line.slice(hit.index+hit[0].length))
      entries.push({
        line:index+1,
        left:(left.length>context?'…':'')+left.slice(-context).join(''),
        match:hit[0],
        right:right.slice(0,context).join('')+(right.length>context?'…':''),
      })
    }
  }
  return {entries,total}
}
