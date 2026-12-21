import {expect,test as base} from '@playwright/test'
import {startExecutiveFixture} from './executive-fixture'

export {expect}

export const test=base.extend({
  page: async ({page},use)=>{
    const harness=await startExecutiveFixture()
    try {
      const token=await harness.assertion('ui-owner')
      await page.route('**/api/v1/**',async route=>{
        const req=route.request()
        const headers=new Headers(await req.allHeaders())
        headers.set('Cf-Access-Jwt-Assertion',token)
        const body=req.postDataBuffer()
        const response=await harness.app.request(req.url(),
          {method:req.method(),headers,body:body?new Uint8Array(body):undefined},harness.bindings)
        await route.fulfill({status:response.status,
          headers:Object.fromEntries(response.headers),
          body:Buffer.from(await response.arrayBuffer())})
      })
      await use(page)
    } finally {
      await page.unrouteAll({behavior:'ignoreErrors'})
      await harness.runtime.dispose()
    }
  },
})
