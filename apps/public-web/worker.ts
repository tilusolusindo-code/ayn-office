import { articleSlug,publicSnapshot } from '@ayn/contracts'
import type { PublicSnapshot } from '@ayn/contracts'

type Env={PUBLIC_WEB_MODE?:string}
const headers={
  'Cache-Control':'no-store',
  'Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'Content-Type':'text/html; charset=utf-8',
  'Referrer-Policy':'no-referrer',
  'X-Content-Type-Options':'nosniff',
  'X-Robots-Tag':'noindex, nofollow',
}
const escaped=(text:string)=>text.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]??c))
const html=(title:string,body:string)=>`<!doctype html><html lang="id"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${escaped(title)}</title>
<main><p>AYN Office · Demo sintetis</p>${body}</main></html>`

export function publicWeb(snapshots:readonly unknown[]) {
  const entries=new Map<string,PublicSnapshot>()
  for (const raw of snapshots) {
    const snapshot=publicSnapshot.parse(raw)
    if (entries.has(snapshot.slug)) throw new Error('Duplicate demo snapshot slug')
    entries.set(snapshot.slug,snapshot)
  }
  if (entries.size>40) throw new Error('Too many demo snapshots')
  return async (request:Request,env:Env) => {
    const url=new URL(request.url)
    const deny=()=>new Response(null,{status:404,headers})
    if (env.PUBLIC_WEB_MODE!=='demo'||!['localhost','127.0.0.1','[::1]'].includes(url.hostname)) return deny()
    if (url.pathname!=='/'&&!url.pathname.startsWith('/artikel/')) return deny()
    if (request.method!=='GET'&&request.method!=='HEAD') return new Response(null,{status:405,headers:{...headers,Allow:'GET, HEAD'}})
    if (url.pathname==='/') {
      const items=[...entries.values()].sort((a,b)=>a.slug.localeCompare(b.slug))
      const links=items.map(item=>`<li><a href="/artikel/${item.slug}">${escaped(item.title)}</a></li>`).join('')
      return new Response(request.method==='HEAD'?null:html('Artikel demo',`<h1>Artikel demo</h1>${links?`<ul>${links}</ul>`:'<p>Belum ada snapshot demo.</p>'}`),{headers})
    }
    const slug=articleSlug.safeParse(url.pathname.slice('/artikel/'.length))
    if (!slug.success) return deny()
    const entry=entries.get(slug.data)
    if (!entry) return deny()
    const paragraphs=entry.content.split(/\r?\n/).map(line=>`<p>${escaped(line)}</p>`).join('')
    return new Response(request.method==='HEAD'?null:html(entry.title,`<article><h1>${escaped(entry.title)}</h1>${paragraphs}</article>`),{headers})
  }
}
