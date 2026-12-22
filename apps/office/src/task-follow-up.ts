/** Draft suggestion only. Code points avoid splitting surrogate pairs at the form limit. */
export function followUpTitle(title:string):string {
  let result='Tindak lanjut: '
  for (const codePoint of title.trim()) {
    if (result.length+codePoint.length>160) break
    result+=codePoint
  }
  return result.trimEnd()
}
