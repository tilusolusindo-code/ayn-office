import {expect,test} from '../support/office-test'
import {delegatedHandoverContinuity,delegatedHandoverContinuityPath,delegatedInvitationList} from '../../packages/contracts/src/delegation'

const delegate='/api/v1/access/delegation/ui-owner'
const dates={issuedAt:'2026-12-18T01:00:00.000Z',expiresAt:'2026-12-19T01:00:00.000Z',
  membershipExpiresAt:'2026-12-30T01:00:00.000Z'}
const row=(id:string,replacesMandateId:string|null,status:'accepted'|'active'='accepted')=>({
  id,email:id+'@example.invalid',role:'assistant',eventName:null,divisionName:null,status,replacesMandateId,...dates,
})
const list=delegatedInvitationList.parse({entries:[
  row('handover-a','mandate-old-a'),row('handover-b','mandate-old-b'),
  row('ordinary-invite',null),row('handover-pending','mandate-old-c','active'),
],next:null})
const observedAt='2026-12-20T05:00:00.000Z'
const activeUntil='2026-12-27T05:00:00.000Z'
const acceptedAt='2026-12-18T02:00:00.000Z'

test('Checks accepted handover continuity on demand without treating history or unknown as active',async({page},info)=>{
  if(info.project.name==='mobile')await page.setViewportSize({width:320,height:720})
  const requests:string[]=[]
  let attemptsA=0,attemptsB=0
  await page.route('**'+delegate+'/scopes',route=>route.fulfill({json:{roles:[],options:[],next:null}}))
  await page.route('**'+delegate+'/invitations',route=>route.fulfill({json:list}))
  await page.route(/\/api\/v1\/access\/delegation\/[^/]+\/invitations\/[^/]+\/continuity(?:\?.*)?$/,route=>{
    const request=route.request()
    expect(request.method()).toBe('GET')
    const url=new URL(request.url())
    requests.push(url.pathname+url.search)
    if(url.pathname===delegatedHandoverContinuityPath('ui-owner','handover-a')) {
      expect(url.search).toBe('?includePredecessor=yes')
      const active=++attemptsA===1
      return route.fulfill({json:delegatedHandoverContinuity.parse({
        invitationId:'handover-a',state:active?'accepted_active':'accepted_inactive',observedAt,activeUntil:active?activeUntil:null,
        transition:{acceptedAt,predecessor:{mandateId:active?'mandate-old-a':'different-old',
          state:'replaced',expiresAt:dates.membershipExpiresAt}},
      })})
    }
    expect(url.pathname).toBe(delegatedHandoverContinuityPath('ui-owner','handover-b'))
    if(!url.search) {
      expect(attemptsB).toBe(3)
      return route.fulfill({json:delegatedHandoverContinuity.parse({invitationId:'handover-b',state:'accepted_inactive',observedAt,activeUntil:null})})
    }
    expect(url.search).toBe('?includePredecessor=yes')
    if(++attemptsB===1)return route.fulfill({status:404,json:{error:{code:'not_found',internal:'not-for-display@example.invalid'}}})
    if(attemptsB===3)return route.fulfill({status:400,json:{error:{code:'invalid_request'}}})
    return route.fulfill({json:delegatedHandoverContinuity.parse({invitationId:'handover-a',state:'accepted_active',observedAt,activeUntil})})
  })

  await page.goto('/#invitation-title')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  const history=page.getByRole('region',{name:'Riwayat undangan'})
  const acceptedA=history.getByRole('listitem').filter({hasText:'handover-a@example.invalid'})
  const acceptedB=history.getByRole('listitem').filter({hasText:'handover-b@example.invalid'})
  const button='Periksa akses penerus'
  const status='Status akses penerus'
  await expect(history.getByText('Diterima tidak berarti akses penerus masih aktif.',{exact:false})).toBeVisible()
  await expect(history.getByRole('button',{name:button})).toHaveCount(2)
  await expect(history.getByRole('listitem').filter({hasText:'ordinary-invite@example.invalid'}).getByRole('button',{name:button})).toHaveCount(0)
  await expect(history.getByRole('listitem').filter({hasText:'handover-pending@example.invalid'}).getByRole('button',{name:button})).toHaveCount(0)
  expect(requests).toEqual([])

  await acceptedA.getByRole('button',{name:button}).click()
  const first=acceptedA.getByRole('status',{name:status})
  await expect(first).toContainText('Akses penerus aktif saat diperiksa')
  await expect(first).toContainText('Mandat sebelumnya sudah digantikan saat serah terima.')
  await expect(first.locator('time')).toHaveCount(3)
  await expect(first.locator('time').nth(1)).toHaveAttribute('datetime',activeUntil)
  await expect(first.locator('time').last()).toHaveAttribute('datetime',acceptedAt)
  await expect(first).not.toContainText('mandate-old-a')
  await expect(first).not.toContainText('@example.invalid')
  await acceptedA.getByRole('button',{name:button}).click()
  await expect(first).toContainText('Akses penerus tidak aktif saat diperiksa')
  await expect(first).toContainText('Status mandat sebelumnya belum dapat dikonfirmasi.')
  await expect(first).not.toContainText('different-old')
  await expect(first.locator('time')).toHaveCount(1)
  await expect(acceptedA.getByText('Diterima',{exact:true})).toBeVisible()

  await acceptedB.getByRole('button',{name:button}).click()
  const second=acceptedB.getByRole('status',{name:status})
  await expect(second).toContainText('Status akses penerus belum dapat dikonfirmasi')
  await expect(second).not.toContainText('@example.invalid')
  await expect(first).toHaveCount(0)
  expect(requests.filter(path=>path.includes('handover-b'))).toEqual([delegatedHandoverContinuityPath('ui-owner','handover-b',true)])
  await acceptedB.getByRole('button',{name:button}).click()
  await expect.poll(()=>attemptsB).toBe(2)
  await expect(second).toContainText('Status akses penerus belum dapat dikonfirmasi')
  await expect(second.locator('time')).toHaveCount(0)

  await acceptedB.getByRole('button',{name:button}).click()
  await expect(second).toContainText('Akses penerus tidak aktif saat diperiksa')
  await expect(second).toContainText('Status mandat sebelumnya belum dapat dikonfirmasi.')
  await history.getByRole('button',{name:'Menunggu penerus'}).click()
  await history.getByRole('button',{name:'Semua undangan'}).click()
  await expect(history.getByRole('status',{name:status})).toHaveCount(0)
  expect(requests).toEqual([
    ...['handover-a','handover-a','handover-b','handover-b','handover-b'].map(id=>delegatedHandoverContinuityPath('ui-owner',id,true)),
    delegatedHandoverContinuityPath('ui-owner','handover-b'),
  ])
})
