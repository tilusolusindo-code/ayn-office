/* global navigator, fetch, caches, window -- Playwright page.evaluate runs in Chromium. */
import { URL } from 'node:url'
import process from 'node:process'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { chromium, expect } from '@playwright/test'

const workerSource = await readFile(new URL('../../apps/office/public/sw.js', import.meta.url), 'utf8')
const fixturePage = '<!doctype html><title>AYN PWA fixture</title><p>SYNTHETIC-PRIVATE</p>'

test('PWA update follows browser lifecycle without serving private pages from an offline cache', {
  timeout: 35_000,
}, async () => {
  let version = 1
  let servedNewWorker = false
  const server = createServer((request, response) => {
    if (request.url === '/sw.js') {
      response.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-cache' })
      servedNewWorker ||= version === 2
      // Exercise the real worker unchanged; only its source bytes vary between deployments.
      response.end(workerSource + '\n// Synthetic fixture deployment: ' + version + '\n')
    } else if (request.url === '/private' || request.url === '/') {
      response.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' })
      response.end(fixturePage)
    } else if (request.url === '/api/v1/synthetic') {
      response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      response.end(JSON.stringify({ fixture: 'SYNTHETIC-PRIVATE', version }))
    } else {
      response.writeHead(404).end()
    }
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })

  let browser
  try {
    const origin = 'http://127.0.0.1:' + server.address().port
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE })
    const context = await browser.newContext()
    const original = await context.newPage()
    await original.goto(origin + '/private')
    await original.evaluate(async () => {
      await navigator.serviceWorker.register('/sw.js')
    })
    await expect.poll(() => original.evaluate(() => navigator.serviceWorker.controller?.state)).toBe('activated')
    assert.deepEqual(await original.evaluate(async () => (await fetch('/api/v1/synthetic')).json()),
      { fixture: 'SYNTHETIC-PRIVATE', version: 1 })
    assert.deepEqual(await original.evaluate(() => caches.keys()), [])

    version = 2
    await original.evaluate(async () => {
      window.__qaOriginalController = navigator.serviceWorker.controller
      const registration = await navigator.serviceWorker.ready
      await registration.update()
    })
    await expect.poll(() => original.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready
      return registration.waiting?.state
    })).toBe('installed')
    assert.equal(servedNewWorker, true)
    assert.equal(await original.evaluate(() => window.__qaOriginalController === navigator.serviceWorker.controller), true)

    // A waiting worker must not replace a still-open app tab. Closing the last
    // controlled tab permits normal activation without a reload race.
    await original.close()
    const updated = await context.newPage()
    await updated.goto(origin + '/private')
    await expect.poll(() => updated.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready
      return !!navigator.serviceWorker.controller && registration.active?.state === 'activated' && !registration.waiting
    })).toBe(true)
    assert.deepEqual(await updated.evaluate(async () => (await fetch('/api/v1/synthetic')).json()),
      { fixture: 'SYNTHETIC-PRIVATE', version: 2 })
    assert.deepEqual(await updated.evaluate(() => caches.keys()), [])

    await context.setOffline(true)
    assert.equal(await updated.evaluate(async () => fetch('/api/v1/synthetic').then(() => 'response', () => 'offline')), 'offline')
    // A document previously opened while online cannot be recovered by a
    // fresh offline navigation; use a different tab, not a page still in RAM.
    const offline = await context.newPage()
    await assert.rejects(offline.goto(origin + '/private'), /ERR_INTERNET_DISCONNECTED/)
    await expect(offline.locator('body')).not.toContainText('SYNTHETIC-PRIVATE')
    assert.deepEqual(await updated.evaluate(() => caches.keys()), [])
    await context.close()
  } finally {
    try {
      await browser?.close()
    } finally {
      server.closeAllConnections()
      await new Promise((resolve) => server.close(resolve))
    }
  }
})
