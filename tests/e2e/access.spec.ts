import { expect, test } from '@playwright/test'

test('akses privat ditolak tanpa sesi dan token undangan dihapus dari URL sebelum dikirim', async ({ page, request, baseURL }) => {
  expect((await request.get('/api/v1/auth/session')).status()).toBe(401)
  const token = 'a'.repeat(64)
  await page.goto(`/#undangan=${token}`)
  await expect(page.getByRole('button', { name: 'Terima undangan' })).toBeEnabled()
  await expect(page).toHaveURL(baseURL + '/')

  const pending = page.waitForRequest((candidate) => candidate.url().endsWith('/auth/invitations/accept'))
  await page.getByRole('button', { name: 'Terima undangan' }).click()
  const sent = await pending
  expect(sent.postDataJSON()).toEqual({ token })
  expect(sent.url()).not.toContain(token)
  await expect(page.getByText('Masuk melalui Cloudflare Access dengan email penerima undangan.')).toBeVisible()
  expect(await page.context().cookies()).toEqual([])
})

test('penerima undangan membaca notifikasi lalu mencabut sesi aplikasi', async ({ page }) => {
  const { startAccessHarness, testEmail } = await import('../support/access')
  const { hashToken, opaqueToken } = await import('../../apps/api/src/access/repository')
  const harness = await startAccessHarness()
  try {
    const subject = 'browser-recipient'
    const token = opaqueToken()
    await harness.database.batch([
      harness.database.prepare("INSERT INTO workspaces VALUES ('browser-office', 'Kantor Uji')"),
      harness.database.prepare(`
        INSERT INTO invitations(id, token_hash, email, workspace_id, role, issued_at, expires_at, membership_expires_at)
        VALUES ('browser-invitation', ?, ?, 'browser-office', 'owner', unixepoch(), unixepoch() + 120, unixepoch() + 3600)
      `).bind(await hashToken(token), testEmail(subject)),
    ])
    const jwt = await harness.assertion(subject)

    // The fixture stands in for the edge injection of an Access assertion. Auth itself uses real Hono and D1.
    await page.route(/\/api\/v1\/(auth\/.*|access\/notifications(?:\/.*)?)$/, async (route) => {
      const incoming = route.request()
      const headers = new Headers(await incoming.allHeaders())
      headers.set('Cf-Access-Jwt-Assertion', jwt)
      const response = await harness.app.request(incoming.url(), {
        method: incoming.method(),
        headers,
        body: incoming.postData(),
      }, harness.bindings)
      await route.fulfill({
        status: response.status,
        headers: Object.fromEntries(response.headers),
        body: await response.text(),
      })
    })

    await page.goto(`/#undangan=${token}`)
    await page.getByRole('button', { name: 'Terima undangan' }).click()
    await expect(page.getByRole('region',{name:'Ringkasan kantor'}).getByText(/Kantor Uji · Pimpinan/)).toBeVisible()
    await page.evaluate(()=>{window.location.hash='access-notifications-title'})
    await page.getByRole('button', { name: 'Lihat notifikasi' }).click()
    const inbox = page.getByRole('region', { name: 'Notifikasi akses, tugas dan persetujuan' })
    await expect(inbox.getByText('Akses baru aktif')).toBeVisible()
    await expect(inbox.getByText('Kantor Uji', { exact: true })).toBeVisible()
    await expect(inbox.getByRole('link', { name: 'Buka akses ruang kerja' })).toHaveAttribute('href', '#workspace-account')
    await inbox.getByRole('button', { name: 'Tandai dibaca' }).click()
    await expect(inbox.getByText('Notifikasi ditandai dibaca.')).toBeVisible()
    await page.reload()
    await expect(inbox).toBeVisible()
    await page.evaluate(()=>{window.location.hash='access-notifications-title'})
    await page.getByRole('button', { name: 'Lihat notifikasi' }).click()
    await expect(inbox.getByText(/ · Dibaca$/)).toBeVisible()
    await expect(inbox.getByRole('button', { name: 'Tandai dibaca' })).toHaveCount(0)
    await page.getByRole('navigation',{name:'Pintasan akun'}).getByRole('link',{name:'Profil dan pengaturan'}).click()
    await page.getByRole('button', { name: 'Akhiri sesi aplikasi' }).click()
    await expect(page.getByRole('button', { name: 'Masuk', exact: true })).toBeVisible()
    expect(await harness.database.prepare("SELECT count(*) FROM access_audit WHERE action = 'session.revoked'").first<number>('count(*)')).toBe(1)
  } finally {
    await harness.runtime.dispose()
  }
})

test('mengelola undangan tim dan akses penerima di perangkat lain', async ({ page, browser }) => {
  test.setTimeout(90_000)
  const { startAccessHarness, testEmail } = await import('../support/access')
  const { hashToken, opaqueToken } = await import('../../apps/api/src/access/repository')
  const harness = await startAccessHarness()
  const recipientContext = await browser.newContext()
  const successorContext = await browser.newContext()
  try {
    const token = opaqueToken()
    await harness.database.batch([
      harness.database.prepare("INSERT INTO workspaces VALUES ('team-office', 'Kantor Tim Uji')"),
      harness.database.prepare(`
        INSERT INTO invitations(id, token_hash, email, workspace_id, role, issued_at, expires_at, membership_expires_at)
        VALUES ('team-owner', ?, ?, 'team-office', 'owner', unixepoch(), unixepoch() + 120, unixepoch() + 7200)
      `).bind(await hashToken(token), testEmail('team-owner')),
    ])
    const [ownerJwt, recipientJwt, successorJwt] = await Promise.all([
      harness.assertion('team-owner'), harness.assertion('team-recipient'), harness.assertion('team-successor'),
    ])
    const recipientPage = await recipientContext.newPage()
    const successorPage = await successorContext.newPage()
    for (const [target, assertion] of [[page, ownerJwt], [recipientPage, recipientJwt], [successorPage, successorJwt]] as const) {
      await target.route(/\/api\/v1\/(auth\/.*|access\/delegation\/.*|access\/notifications(?:\/.*)?|team\/.*|approvals\/.*)/, async (route) => {
        const incoming = route.request()
        const headers = new Headers(await incoming.allHeaders())
        headers.set('Cf-Access-Jwt-Assertion', assertion)
        const response = await harness.app.request(incoming.url(), {
          method: incoming.method(), headers, body: incoming.postData(),
        }, harness.bindings)
        await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() })
      })
    }

    await page.goto(`/#undangan=${token}`)
    await page.getByRole('button', { name: 'Terima undangan' }).click()
    await page.evaluate(()=>{window.location.hash='invitation-title'})
    await page.getByRole('button', { name: 'Kelola undangan' }).click()
    const end = await page.evaluate(() => {
      const future = new Date(Date.now() + 3600_000)
      return new Date(future.valueOf() - future.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
    })
    const issue = async (subject: string) => {
      await page.getByRole('button',{name:'Buat undangan',exact:true}).click()
      await page.getByLabel('Email penerima').fill(testEmail(subject))
      await page.getByLabel('Jabatan penerima').selectOption('assistant')
      await page.getByLabel('Akhir akses (waktu perangkat)').fill(end)
      await page.getByRole('button', { name: 'Buat tautan undangan' }).click()
      await expect(page.getByLabel('Tautan undangan', { exact: true })).toHaveValue(/#undangan=[a-f0-9]{64}$/)
      return page.getByLabel('Tautan undangan', { exact: true }).inputValue()
    }

    const invite = await issue('team-recipient')
    await recipientPage.goto(invite)
    await recipientPage.getByRole('button', { name: 'Terima undangan' }).click()
    await expect(recipientPage.getByRole('region',{name:'Ringkasan kantor'}).getByText(/Kantor Tim Uji · Asisten atau tim inti/)).toBeVisible()
    expect(new URL(recipientPage.url()).hash).toBe('')
    await page.getByRole('button', { name: 'Perbarui riwayat' }).click()
    const accepted = page.getByRole('listitem').filter({ hasText: testEmail('team-recipient') })
    await expect(accepted).toContainText('Diterima')
    await page.getByRole('button', { name: 'Sembunyikan tautan' }).click()
    await expect(page.getByLabel('Tautan undangan', { exact: true })).toHaveCount(0)

    await page.evaluate(()=>{window.location.hash='team-office-title'})
    await page.getByRole('button',{name:'Tugas baru'}).click()
    await page.getByLabel('Anggota penerima').selectOption({ label: testEmail('team-recipient') + ' · Asisten atau tim inti' })
    const taskEnd = await page.evaluate(() => {
      const future = new Date(Date.now() + 25 * 60_000)
      return new Date(future.valueOf() - future.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
    })
    await page.getByLabel('Tenggat (waktu perangkat)').fill(taskEnd)
    await page.getByLabel('Judul tugas').fill('Siapkan ringkasan kegiatan')
    await page.getByRole('button', { name: 'Simpan tugas' }).click()
    await expect(page.getByText('Tugas tersimpan.')).toBeVisible()
    await page.getByRole('button',{name:/Siapkan ringkasan kegiatan/}).click()
    const reviewerTask = page.locator('.workspace-detail').filter({ hasText: 'Siapkan ringkasan kegiatan' })
    await reviewerTask.getByLabel('Item checklist baru').fill('Lengkapi daftar panitia')
    await reviewerTask.getByRole('button', { name: 'Tambah item' }).click()
    await expect(reviewerTask).toContainText('0/1 selesai')
    await reviewerTask.getByRole('button', { name: 'Buka komentar' }).click()
    await reviewerTask.getByLabel('Tulis komentar').fill('Mohon siapkan ringkasan sintetis.')
    await reviewerTask.getByRole('button', { name: 'Kirim komentar' }).click()
    await expect(reviewerTask).toContainText('Mohon siapkan ringkasan sintetis.')
    await recipientPage.evaluate(()=>{window.location.hash='access-notifications-title'})
    await recipientPage.getByRole('button', { name: 'Lihat notifikasi' }).click()
    const recipientInbox = recipientPage.getByRole('region', { name: 'Notifikasi akses, tugas dan persetujuan' })
    const assignment = recipientInbox.getByRole('listitem').filter({
      has: recipientPage.getByRole('heading', { name: 'Tugas baru', exact: true }),
    })
    await expect(assignment).toContainText('Siapkan ringkasan kegiatan')
    await expect(assignment.getByRole('link')).toHaveAttribute('href', '#team-office-title')
    await assignment.getByRole('button', { name: 'Tandai dibaca' }).click()
    await expect(assignment).toContainText(' · Dibaca')
    await expect(recipientInbox.getByRole('listitem').filter({ hasText: 'Komentar tugas baru' })).toContainText('Siapkan ringkasan kegiatan')
    await recipientPage.getByRole('button', { name: 'Tutup notifikasi' }).click()
    await recipientPage.evaluate(()=>{window.location.hash='team-office-title'})
    await recipientPage.getByRole('button',{name:/Siapkan ringkasan kegiatan/}).click()
    const recipientTask = recipientPage.locator('.workspace-detail').filter({ hasText: 'Siapkan ringkasan kegiatan' })
    await recipientTask.getByRole('button', { name: 'Buka komentar' }).click()
    await expect(recipientTask).toContainText('Mohon siapkan ringkasan sintetis.')
    await recipientTask.getByLabel('Tulis komentar').fill('Siap, akan saya lengkapi.')
    await recipientTask.getByRole('button', { name: 'Kirim komentar' }).click()
    await expect(recipientTask).toContainText('Siap, akan saya lengkapi.')
    await reviewerTask.getByRole('button', { name: 'Perbarui komentar' }).click()
    await expect(reviewerTask).toContainText('Siap, akan saya lengkapi.')
    await recipientTask.getByRole('button', { name: 'Mulai tugas' }).click()
    await expect(recipientTask.getByRole('button', { name: 'Ajukan pemeriksaan' })).toHaveCount(0)
    await recipientTask.getByRole('button', { name: 'Centang Lengkapi daftar panitia' }).click()
    await recipientPage.emulateMedia({colorScheme:'dark'})
    await expect(recipientTask.getByText('✓ Lengkapi daftar panitia',{exact:true})).toHaveCSS('color','rgb(166, 171, 180)')
    await expect(recipientTask).toContainText('1/1 selesai')
    await recipientTask.getByRole('button', { name: 'Ajukan pemeriksaan' }).click()
    await expect(recipientTask).toContainText('Menunggu pemeriksaan')
    await reviewerTask.getByRole('button', { name: 'Perbarui detail' }).click()
    await expect(reviewerTask).toContainText('1/1 selesai')
    await reviewerTask.getByRole('button', { name: 'Setujui tugas' }).click()
    await expect(reviewerTask).toContainText('Selesai')
    await recipientTask.getByRole('button', { name: 'Perbarui detail' }).click()
    await expect(recipientTask).toContainText('Selesai')
    await recipientPage.evaluate(()=>{window.location.hash='access-notifications-title'})
    await recipientPage.getByRole('button', { name: 'Lihat notifikasi' }).click()
    await expect(recipientInbox.getByRole('listitem').filter({ hasText: 'Tugas disetujui' })).toContainText('Siapkan ringkasan kegiatan')
    await recipientPage.getByRole('button', { name: 'Tutup notifikasi' }).click()

    await recipientPage.evaluate(()=>{window.location.hash='approval-title'})
    const requesterApprovals = recipientPage.getByRole('region', { name: 'Persetujuan administratif' })
    await requesterApprovals.getByRole('button',{name:'Buat pengajuan'}).click()
    const approvalDraft=recipientPage.getByRole('dialog',{name:'Ajukan ke atasan langsung'})
    await approvalDraft.getByLabel('Judul pengajuan').fill('Izin administrasi kegiatan')
    await approvalDraft.getByLabel('Rincian pengajuan').fill('Menyiapkan dokumen kegiatan sintetis')
    await approvalDraft.getByRole('button', { name: 'Kirim pengajuan' }).click()
    await expect(requesterApprovals.getByText('Pengajuan tersimpan.')).toBeVisible()
    await page.evaluate(()=>{window.location.hash='access-notifications-title'})
    await page.getByRole('button', { name: 'Lihat notifikasi' }).click()
    const reviewerInbox = page.getByRole('region', { name: 'Notifikasi akses, tugas dan persetujuan' })
    await expect(reviewerInbox.getByRole('listitem').filter({ hasText: 'Pengajuan administratif baru' })).toContainText('Izin administrasi kegiatan')
    await page.getByRole('button', { name: 'Tutup notifikasi' }).click()
    await page.evaluate(()=>{window.location.hash='approval-title'})
    const reviewerApprovals = page.getByRole('region', { name: 'Persetujuan administratif' })
    const review = reviewerApprovals.getByRole('listitem').filter({ hasText: 'Izin administrasi kegiatan' })
    await review.getByRole('button',{name:'Tinjau pengajuan'}).click()
    const approvalReview=page.getByRole('dialog',{name:'Izin administrasi kegiatan'})
    await approvalReview.getByRole('combobox', { name: 'Keputusan', exact: true }).selectOption('approve', { timeout: 10_000 })
    await approvalReview.getByLabel('Catatan keputusan (opsional)').fill('Disetujui untuk administrasi.')
    await approvalReview.getByRole('button', { name: 'Simpan keputusan' }).click()
    await expect(review).toContainText('Disetujui · Pengajuan masuk')
    await requesterApprovals.getByRole('button', { name: 'Perbarui persetujuan' }).click()
    await expect(requesterApprovals.getByRole('listitem').filter({ hasText: 'Izin administrasi kegiatan' })).toContainText('Disetujui · Pengajuan Anda')
    await recipientPage.evaluate(()=>{window.location.hash='access-notifications-title'})
    await recipientPage.getByRole('button', { name: 'Lihat notifikasi' }).click()
    await expect(recipientInbox.getByRole('listitem').filter({ hasText: 'Pengajuan disetujui' })).toContainText('Izin administrasi kegiatan')
    await recipientPage.getByRole('button', { name: 'Tutup notifikasi' }).click()

    await page.evaluate(()=>{window.location.hash='invitation-title'})
    await issue('team-withdrawn')
    const pending = page.getByRole('listitem').filter({ hasText: testEmail('team-withdrawn') })
    await pending.getByRole('button', { name: 'Tarik undangan', exact: true }).click()
    await pending.getByRole('button', { name: 'Ya, tarik undangan' }).click()
    await expect(pending).toContainText('Ditarik')
    await expect(page.getByLabel('Tautan undangan', { exact: true })).toHaveCount(0)
    await page.reload()
    await page.evaluate(()=>{window.location.hash='invitation-title'})
    await page.getByRole('button', { name: 'Kelola undangan' }).click()
    await expect(pending).toContainText('Ditarik')
    await expect(page.getByLabel('Tautan undangan', { exact: true })).toHaveCount(0)

    await page.getByRole('button', { name: 'Kelola mandat aktif' }).click()
    const member = page.getByRole('region', { name: 'Mandat anggota aktif' }).getByRole('listitem')
      .filter({ hasText: testEmail('team-recipient') })
    await expect(member).toBeVisible()
    const later = await page.evaluate((previous) => {
      const local = new Date(previous)
      local.setMinutes(local.getMinutes() + 20)
      return new Date(local.valueOf() - local.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
    }, await member.locator('time').getAttribute('datetime') as string)
    await member.getByRole('button', { name: 'Perpanjang mandat', exact: true }).click()
    await member.getByLabel('Akhir mandat baru (waktu perangkat)').fill(later)
    await member.getByRole('button', { name: 'Simpan perpanjangan' }).click()
    await expect(page.getByText('Mandat diperpanjang.', { exact: true })).toBeVisible()
    const renewedExpiry = await member.locator('time').getAttribute('datetime')
    expect(await harness.database.prepare("SELECT expires_at FROM mandates WHERE subject = 'team-recipient'")
      .first('expires_at')).toBe(Date.parse(renewedExpiry!) / 1000)
    await member.getByRole('button', { name: 'Serah terima jabatan', exact: true }).click()
    await member.getByLabel('Email penerus').fill(testEmail('team-successor'))
    await member.getByRole('button', { name: 'Buat tautan serah terima' }).click()
    const handover = page.getByLabel('Tautan serah terima', { exact: true })
    await expect(handover).toHaveValue(/#undangan=[a-f0-9]{64}$/)
    await recipientPage.evaluate(()=>{window.location.hash=''})
    await recipientPage.reload()
    await expect(recipientPage.getByRole('region',{name:'Ringkasan kantor'}).getByText(/Kantor Tim Uji · Asisten atau tim inti/)).toBeVisible()
    await successorPage.goto(await handover.inputValue())
    await successorPage.getByRole('button', { name: 'Terima undangan' }).click()
    await expect(successorPage.getByRole('region',{name:'Ringkasan kantor'}).getByText(/Kantor Tim Uji · Asisten atau tim inti/)).toBeVisible()
    await recipientPage.reload()
    await expect(recipientPage.getByRole('button', { name: 'Masuk', exact: true })).toBeVisible()

    await page.getByRole('button', { name: 'Muat ulang mandat' }).click()
    const successor = page.getByRole('region', { name: 'Mandat anggota aktif' }).getByRole('listitem')
      .filter({ hasText: testEmail('team-successor') })
    await expect(successor.locator('time')).toHaveAttribute('datetime', renewedExpiry!)
    await successor.getByRole('button', { name: 'Cabut mandat', exact: true }).click()
    await successor.getByRole('button', { name: 'Ya, cabut mandat' }).click()
    await expect(page.getByText('Mandat dicabut.', { exact: true })).toBeVisible()
    await expect(member).toHaveCount(0)
    await successorPage.reload()
    await expect(successorPage.getByRole('button', { name: 'Masuk', exact: true })).toBeVisible()
  } finally {
    await successorContext.close()
    await recipientContext.close()
    await harness.runtime.dispose()
  }
})
