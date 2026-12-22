import type {DocumentDetail} from '@ayn/contracts'

const maxChars=5000
const maxCells=180_000
const visibleRows=60
export type DiffLine={kind:'added'|'removed';line:number;text:string}

export function compareDocumentVersions(before:string,after:string) {
  if (before.length>maxChars||after.length>maxChars) return undefined
  const old=before.split(/\r\n|\r|\n/),next=after.split(/\r\n|\r|\n/)
  let from=0,a=old.length,b=next.length
  while (from<a&&from<b&&old[from]===next[from]) from++
  while (a>from&&b>from&&old[a-1]===next[b-1]) {a--;b--}
  let added=0,removed=0
  const rows:DiffLine[]=[]
  const add=(kind:DiffLine['kind'],index:number,text:string)=>{
    if (kind==='added') added++
    else removed++
    if(rows.length<visibleRows) rows.push({kind,line:index+1,text})
  }
  const m=a-from,n=b-from,stride=n+1
  const approximate=m>0&&n>0&&(m+1)*stride>maxCells
  if (!m||!n||approximate) {
    for (let i=from;i<a;i++) add('removed',i,old[i]!)
    for (let j=from;j<b;j++) add('added',j,next[j]!)
  } else {
    const table=new Uint16Array((m+1)*stride)
    for (let i=m-1;i>=0;i--) for (let j=n-1;j>=0;j--) {
      const index=i*stride+j
      table[index]=old[from+i]===next[from+j]
        ?1+table[index+stride+1]!:Math.max(table[index+stride]!,table[index+1]!)
    }
    let i=0,j=0
    while (i<m||j<n) {
      if(i<m&&j<n&&old[from+i]===next[from+j]) {i++;j++}
      else if(i<m&&(j>=n||table[(i+1)*stride+j]!>=table[i*stride+j+1]!)) {
        add('removed',from+i,old[from+i]!);i++
      } else {add('added',from+j,next[from+j]!);j++}
    }
  }
  return {rows,added,removed,approximate}
}

export function exactVersion(record:DocumentDetail|undefined,identity:Pick<DocumentDetail,'id'|'kind'>,version:number) {
  return record?.id===identity.id&&record.kind===identity.kind&&record.version===version?record:undefined
}
