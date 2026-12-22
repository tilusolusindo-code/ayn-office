const wib=new Intl.DateTimeFormat('id-ID',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Jakarta'})
export function formatWib(value:string|Date) {
  return wib.format(typeof value==='string'?new Date(value):value)+' WIB'
}

export function formatWibRange(start:string,end:string) {
  return wib.formatRange(new Date(start),new Date(end))+' WIB'
}
