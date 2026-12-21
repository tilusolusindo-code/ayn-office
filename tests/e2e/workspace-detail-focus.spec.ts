import {expect,test} from '../support/office-test'

const taskTitle='Tugas koordinasi sintetis'
test('Tugas restores focus to the same opener after the detail switches between panel and sheet',async({page},testInfo)=>{
  test.skip(testInfo.project.name!=='desktop','One Chromium scenario uses both layout widths')
  await page.setViewportSize({width:1180,height:820})
  await page.route(/\/api\/v1\/team\/[^/]+\/tasks(?:\?.*)?$/,route=>route.fulfill({json:{
    entries:[{id:'45a39e0a-3cf8-4077-8832-0eb35384745f',assigneeMandateId:'ui-owner',title:taskTitle,description:'',
      dueAt:'2026-12-21T02:00:00.000Z',assigneeEmail:'fixture-person@example.invalid',status:'assigned',
      version:1,allowedStatuses:[],assignmentGeneration:1,checklist:[],canManageChecklist:false,
      canCheckItems:false,canTransfer:false}],
    next:null,
  }}))
  await page.goto('/#team-office-title')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  const task=page.getByRole('region',{name:'Tugas',exact:true}).getByRole('button',{name:new RegExp(taskTitle)})
  const detail=page.getByRole('complementary',{name:taskTitle})
  const sheet=page.getByRole('dialog',{name:taskTitle})
  await task.press('Enter')
  await expect(detail.getByRole('heading',{name:taskTitle})).toBeFocused()
  await page.setViewportSize({width:320,height:700})
  await expect(sheet.getByRole('heading',{name:taskTitle})).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
  await expect(task).toBeFocused({timeout:2000})

  await task.press('Enter')
  await expect(sheet).toBeVisible()
  await page.setViewportSize({width:1180,height:820})
  await expect(detail.getByRole('heading',{name:taskTitle})).toBeFocused()
  await detail.getByRole('button',{name:'Tutup panel'}).press('Enter')
  await expect(detail).toHaveCount(0)
  await expect(task).toBeFocused()
})

test('approval queue returns keyboard focus to the selected filter when the reviewed row disappears',async({page},testInfo)=>{
  test.skip(testInfo.project.name!=='mobile','Use the narrow mobile layout for the disappearing-row case')
  await page.setViewportSize({width:320,height:700})
  const title='Pengajuan koordinasi sintetis'
  const id='112ceef6-79ab-4cbb-b7b1-a665b7e7fb35'
  const date='2026-12-20T05:00:00.000Z'
  let approved=false
  await page.route(/\/api\/v1\/approvals\/[^/?]+(?:\/[^/?]+)?(?:\?.*)?$/,route=>{
    if(route.request().method()==='PATCH'){
      expect(new URL(route.request().url()).pathname).toMatch(new RegExp('/'+id+'$'))
      expect(route.request().postDataJSON()).toEqual({version:1,action:'approve',note:''})
      approved=true
      return route.fulfill({status:204})
    }
    return route.fulfill({json:{canSubmit:false,next:null,entries:[{
      id,title,description:'Pengajuan sintetis untuk tes keyboard.',source:'administrative',requesterMandateId:'fixture-requester',
      requesterEmail:'requester@example.invalid',reviewerEmail:'reviewer@example.invalid',status:approved?'approved':'pending',
      decisionNote:'',createdAt:date,updatedAt:date,version:approved?2:1,reviewAvailable:!approved,
      allowedActions:approved?[]:['approve','reject'],
    }]}})
  })
  await page.goto('/#approval-title')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  const approvals=page.getByRole('region',{name:'Persetujuan administratif'})
  const pending=approvals.getByRole('button',{name:'Menunggu',exact:true})
  await pending.press('Enter')
  const review=approvals.getByRole('listitem').filter({hasText:title}).getByRole('button',{name:'Tinjau pengajuan'})
  const sheet=page.getByRole('dialog',{name:title})
  await review.press('Enter')
  await expect(sheet).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
  await expect(review).toBeFocused()

  await review.press('Enter')
  await sheet.getByRole('combobox',{name:'Keputusan',exact:true}).selectOption('approve')
  await sheet.getByRole('button',{name:'Simpan keputusan'}).press('Enter')
  await expect(sheet).toHaveCount(0)
  await expect(approvals.getByText('Tidak ada pengajuan yang cocok')).toBeVisible()
  await expect(pending).toHaveAttribute('aria-pressed','true')
  await expect(pending).toBeFocused({timeout:2000})
})
