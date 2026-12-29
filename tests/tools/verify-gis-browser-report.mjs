// Verifies a Playwright JSON report of tests/e2e/gis-geometry-browser.spec.ts.
// Playwright's exit code does not fail a run whose tests were skipped, so CI also checks, on BOTH projects, that
// scenarios A–K are present, every test passed first time (no skip, no flake, no retry) and real Chromium was used.
// Usage: node tests/tools/verify-gis-browser-report.mjs <results.json>   (prints a Markdown summary, exit 1 on violation)
import console from 'node:console'
import { readFileSync } from 'node:fs'
import process from 'node:process'

const file = process.argv[2]
if (!file) { console.error('usage: verify-gis-browser-report.mjs <results.json>'); process.exit(2) }

const report = JSON.parse(readFileSync(file, 'utf8'))
const projects = ['desktop', 'mobile']
const scenarios = [...'ABCDEFGHIJK']
const tests = []
const walk = (suite) => {
  for (const spec of suite.specs ?? []) for (const test of spec.tests) tests.push({ title: spec.title, ...test })
  for (const child of suite.suites ?? []) walk(child)
}
for (const suite of report.suites ?? []) walk(suite)

const problems = []
const rows = []
for (const project of projects) {
  const own = tests.filter((t) => t.projectName === project)
  if (own.length === 0) { problems.push(`no tests ran on project "${project}"`); continue }
  const covered = new Set(own.flatMap((t) => (/^([A-K](?:\/[A-K])*) /.exec(t.title)?.[1] ?? '').split('/')).filter(Boolean))
  for (const letter of scenarios) if (!covered.has(letter)) problems.push(`${project}: scenario ${letter} did not run`)
  for (const t of own) {
    const last = t.results.at(-1)
    if (t.status !== 'expected' || t.results.length !== 1 || last?.status !== 'passed')
      problems.push(`${project}: "${t.title}" status=${t.status} attempts=${t.results.length} last=${last?.status}`)
  }
  const chromium = own.flatMap((t) => t.annotations ?? []).find((a) => a.type === 'chromium')?.description ?? ''
  if (!/chromium \d+\./.test(chromium)) problems.push(`${project}: no Chromium version recorded by the browser test`)
  rows.push(`| ${project} | ${own.length} | ${own.filter((t) => t.status === 'expected').length} | ${[...covered].sort().join('')} | ${chromium.replace(/ · .*/, '')} |`)
}
const titles = (p) => new Set(tests.filter((t) => t.projectName === p).map((t) => t.title))
for (const title of titles('desktop')) if (!titles('mobile').has(title)) problems.push(`"${title}" ran on desktop but not on mobile`)
for (const title of titles('mobile')) if (!titles('desktop').has(title)) problems.push(`"${title}" ran on mobile but not on desktop`)
const { skipped = 0, unexpected = 0, flaky = 0, expected = 0 } = report.stats ?? {}
if (skipped || unexpected || flaky) problems.push(`stats: skipped=${skipped} unexpected=${unexpected} flaky=${flaky}`)

console.log('### GIS geometry browser acceptance (Playwright Chromium)\n')
console.log('| project | tests | passed | scenarios | browser |\n|---|---|---|---|---|')
for (const row of rows) console.log(row)
console.log(`\nstats: expected=${expected} skipped=${skipped} unexpected=${unexpected} flaky=${flaky}`)
if (problems.length) {
  console.log('\n**FAILED verification**\n')
  for (const p of problems) console.log(`- ${p}`)
  process.exit(1)
}
console.log('\nAll scenarios A–K ran on desktop and mobile, none skipped.')
