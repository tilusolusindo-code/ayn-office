import { expect,it } from 'vitest'
import { publicWeb } from '../../apps/public-web/worker'

const draft={schema:1,slug:'demo-artikel',title:'A < B',content:'Data sintetis & privat tidak dicampur'}
const demo={PUBLIC_WEB_MODE:'demo'}
const local='http://127.0.0.1'

it('melayani hanya snapshot sintetis yang sesuai kontrak pada hostname lokal',async()=>{
  const fetch=publicWeb([draft])
  const article=await fetch(new Request(local+'/artikel/demo-artikel'),demo)
  expect(article.status).toBe(200)
  expect(article.headers.get('Cache-Control')).toBe('no-store')
  expect(article.headers.get('Content-Security-Policy')).toContain("default-src 'none'")
  expect(await article.text()).toContain('A &lt; B')
  expect(await (await fetch(new Request(local),demo)).text()).toContain('href="/artikel/demo-artikel"')
  const head=await fetch(new Request(local+'/artikel/demo-artikel',{method:'HEAD'}),demo)
  expect(head.status).toBe(200)
  expect(await head.text()).toBe('')
  expect((await fetch(new Request(local+'/artikel/demo-artikel',{method:'POST'}),demo)).status).toBe(405)
  for (const path of ['/artikel/missing','/artikel/demo-artikel/extra','/api/v1/cms/owner/drafts']) {
    expect((await fetch(new Request(local+path),demo)).status).toBe(404)
  }
  expect((await fetch(new Request('https://demo.example.invalid/artikel/demo-artikel'),demo)).status).toBe(404)
  expect((await fetch(new Request(local+'/artikel/demo-artikel'),{})).status).toBe(404)
  expect((await publicWeb([])(new Request(local+'/artikel/demo-artikel'),demo)).status).toBe(404)
})

it('menolak metadata internal dan slug ganda sebelum Worker menyajikan konten',()=>{
  expect(()=>publicWeb([{...draft,workspace_id:'demo'}])).toThrow()
  expect(()=>publicWeb([{...draft,slug:'../office'}])).toThrow()
  expect(()=>publicWeb([draft,draft])).toThrow()
})
