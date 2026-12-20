import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import console from 'node:console'
import process from 'node:process'
import { fileURLToPath, URL } from 'node:url'

const root=fileURLToPath(new URL('../../',import.meta.url))
const marker='AYN_HISTORY_RECEIPT '
const operational=['secretariat_letter_audit','secretariat_letters','team_checklist_audit','team_task_checklist']
const archive=['agenda_google_sync','google_agenda_decisions','google_agenda_reviews','google_calendar_audit','google_calendar_candidates','google_calendar_imports']
const ordered=(values)=>[...values].sort()

function run(label,args) {
  // Fixed synthetic fixture entrypoints only: never accept endpoints, paths, credentials or live data.
  const out=spawnSync(process.execPath,args,{cwd:root,timeout:120_000,maxBuffer:2*1024*1024,encoding:'utf8',
    env:{...process.env,AYN_SYNTH_HISTORY_PROOF:'1'}})
  if(out.error||out.status!==0) throw new Error(label+' failed or timed out: '+(out.error?.code??out.status))
  return out.stdout
}

function receipt(out,kind) {
  const rows=out.split('\n').filter(l=>l.startsWith(marker)||l.startsWith('# '+marker))
  assert.equal(rows.length,1,'Exactly one synthetic receipt must be emitted per supplemental fixture')
  const value=JSON.parse(rows[0].slice(rows[0].indexOf(marker)+marker.length))
  assert.equal(value.kind,kind)
  return value
}

export function syntheticHistoryCoverage(base,bounded,redacted) {
  assert.equal(base.status,'verified')
  assert.equal(base.rollbackDatabaseAndFiles,true)
  assert.equal(base.independentRestore.verified,true)
  assert.equal(base.independentRestore.cloudEvidence,false)
  assert.equal(base.independentRestore.simulatedCorruptionRejected,true)
  assert.equal(base.independentRestore.originalsUnchanged,true)
  assert.equal(base.independentRestore.legacyTables,base.inventory.sourceTableCount)
  assert.equal(base.independentRestore.nativeTables,base.inventory.targetTableCount)
  assert.equal(base.independentRestore.matchingObjects,base.objects)
  assert.deepEqual(ordered(bounded.tables),operational)
  assert.deepEqual(ordered(redacted.tables),archive)
  assert.equal(redacted.runtimeRowsToWrite,0)
  const domains=Object.values(base.inventory.domains)
  const assigned=(key)=>domains.flatMap(d=>d[key])
  const primary=assigned('verified'), restart=assigned('rebuildWithoutImport'), simulator=assigned('simulatorOnly')
  const covered=[...primary,...bounded.tables,...redacted.tables,...restart,...simulator]
  assert.deepEqual(ordered(assigned('pending')),ordered([...operational,...archive]))
  assert.equal(primary.length,base.inventory.verified)
  assert.equal(new Set(covered).size,base.inventory.sourceTableCount)
  assert.equal(covered.length,new Set(covered).size)
  assert.equal(base.inventory.targetTableCount,base.inventory.sourceTableCount-simulator.length+base.inventory.targetOnlyNative.length)
  return {status:'synthetic-only-verified',legacyTables:covered.length,primaryReplayTables:primary.length,
    boundedOperationalTables:bounded.tables.length,archiveOnlyTables:redacted.tables.length,restartNotImportedTables:restart.length,
    simulatorExcludedTables:simulator.length,targetOnlyNativeTables:base.inventory.targetOnlyNative.length,
    privateObjects:base.objects,independentRestore:base.independentRestore,
    liveMigrationAuthorized:false,cloudRestoreProven:false,productionReady:false}
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]) {
  const base=JSON.parse(run('primary replay and independent restore',['database/postgres/rehearse-v09.mjs']))
  const bounded=receipt(run('bounded operational replay',['tests/postgres/history-timestamp-operational.mjs']),'operational-timestamps')
  const redacted=receipt(run('redacted Google archive',['--test','tests/postgres/google-legacy-archive.test.mjs']),'redacted-google-archive')
  console.log(JSON.stringify(syntheticHistoryCoverage(base,bounded,redacted),null,2))
}
