import process from 'node:process'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { auditHistoryInventory, legacyHistoryLayout, nativeHistoryLayout, nativeHistoryTables } from './history-inventory.mjs'

const google=new Set(['agenda_google_sync','google_agenda_decisions','google_agenda_reviews',
  'google_calendar_audit','google_calendar_candidates','google_calendar_imports'])
const googleProjection='google-legacy-redacted-v1'
const bounded=new Set(['secretariat_letters','secretariat_letter_audit','team_task_checklist','team_checklist_audit'])
const attachmentTypes=['archive','finance','team']
const digest=/^[0-9a-f]{64}$/
const iso=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/
const isStamp=s=>typeof s==='string'&&iso.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString()===s
const isCount=n=>Number.isSafeInteger(n)&&n>=0
const isDigest=d=>typeof d==='string'&&digest.test(d)
const isMap=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)
const exact=(v,expected)=>isMap(v)&&Object.keys(v).length===[...expected].length
  &&[...expected].every(key=>Object.hasOwn(v,key))
const tableMeta=t=>exact(t,['rows','digest'])&&isCount(t.rows)&&isDigest(t.digest)
const attachmentMeta=t=>exact(t,['objects','bytes','digest'])&&isCount(t.objects)&&isCount(t.bytes)&&isDigest(t.digest)
const equalTable=(a,b)=>tableMeta(a)&&tableMeta(b)&&a.rows===b.rows&&a.digest===b.digest
const equalAttachments=(a,b)=>attachmentMeta(a)&&attachmentMeta(b)&&a.objects===b.objects&&a.bytes===b.bytes&&a.digest===b.digest

const canonical=(v)=>JSON.stringify(v,(_,entry)=>isMap(entry)
  ?Object.fromEntries(Object.keys(entry).sort().map(key=>[key,entry[key]]))
  :entry)
export const digestCutoverManifest=v=>createHash('sha256').update(canonical(v)).digest('hex')

// This is an offline evidence comparison, not a go-live decision or a
// signature/authorization verifier. Reject malformed input without echoing it.
export function inspectHistoryCutoverEvidence(e,{requiredTargetLayout}={}) {
  const blockers=[]
  const no=(code,table)=>{blockers.push(table?{code,table}:{code})}
  const fields=['version','scope','source','restored','shadow','plan']
  if (e?.version===3) fields.push('targetLayout')
  if (!exact(e,fields)) return {status:'blocked',blockers:[{code:'invalid-evidence-envelope'}]}
  if (e.version!==2&&e.version!==3) return {status:'blocked',blockers:[{code:'unsupported-evidence-version'}]}
  const targetLayout=e.version===3?e.targetLayout:legacyHistoryLayout
  if ((e.version===3&&targetLayout!==nativeHistoryLayout)||(requiredTargetLayout!==undefined&&requiredTargetLayout!==targetLayout)) {
    return {status:'blocked',blockers:[{code:'unreviewed-or-unexpected-target-layout'}]}
  }
  if (!exact(e.scope,['digest','approvalDigest','manifestDigest','watermark','freezeAt','dispositionDigest','googleProjection'])
    ||!['digest','approvalDigest','manifestDigest','watermark','dispositionDigest'].every(key=>isDigest(e.scope[key]))
    ||!isStamp(e.scope.freezeAt)) return {status:'blocked',blockers:[{code:'invalid-source-scope'}]}
  if (e.scope.googleProjection!==googleProjection) return {status:'blocked',blockers:[{code:'unreviewed-google-archive-projection'}]}
  for (const [i,bundle] of [e.source,e.restored,e.shadow].entries()) {
    if (!exact(bundle,['scopeDigest','watermark','captureAt','environmentDigest','operationReceiptDigest','tables','attachments','archives'])
      ||!['scopeDigest','watermark','environmentDigest','operationReceiptDigest'].every(key=>isDigest(bundle[key]))||!isStamp(bundle.captureAt)
      ||!isMap(bundle.tables)||!isMap(bundle.archives)||!exact(bundle.attachments,attachmentTypes)) {
      return {status:'blocked',blockers:[{code:['invalid-source-manifest','invalid-restored-manifest','invalid-shadow-manifest'][i]}]}
    }
    if (bundle.scopeDigest!==e.scope.digest||bundle.watermark!==e.scope.watermark) no('source-scope-or-watermark-mismatch')
    if (bundle.captureAt<e.scope.freezeAt) no('capture-before-write-freeze')
  }
  if (digestCutoverManifest(e.source)!==e.scope.manifestDigest) no('source-manifest-digest-mismatch')
  if (new Set([e.source,e.restored,e.shadow].map(bundle=>bundle.environmentDigest)).size!==3) no('restore-or-shadow-not-independent')
  if (new Set([e.source,e.restored,e.shadow].map(bundle=>bundle.operationReceiptDigest)).size!==3) no('shared-operation-receipt')
  if (e.restored.captureAt<e.source.captureAt||e.shadow.captureAt<e.source.captureAt) no('comparison-precedes-source-snapshot')

  let layout
  try {
    layout=auditHistoryInventory(Object.keys(e.source.tables),Object.keys(e.shadow.tables),{},{targetLayout}).domains
  } catch {
    return {status:'blocked',blockers:[...blockers,{code:'unreviewed-table-inventory'}]}
  }
  const from=Object.keys(e.source.tables)
  const to=Object.keys(e.shadow.tables)
  if (Object.keys(e.restored.tables).length!==from.length||!from.every(name=>Object.hasOwn(e.restored.tables,name))) no('restore-inventory-mismatch')
  if (!exact(e.source.archives,google)) no('incomplete-or-unexpected-source-archive-projection')
  if (Object.keys(e.restored.archives).length) no('restore-archive-labels-invalid')
  const ignored=new Set(Object.values(layout).flatMap(x=>x.simulatorOnly))
  const restarted=new Set(Object.values(layout).flatMap(x=>x.rebuildWithoutImport))
  for (const name of from) {
    const original=e.source.tables[name]
    const restored=e.restored.tables[name]
    if (!equalTable(original,restored)) no('restored-table-parity-failed',name)
    if (!to.includes(name)) {
      if (!ignored.has(name)) no('unexpected-target-absence',name)
      continue
    }
    const target=e.shadow.tables[name]
    if (!tableMeta(target)) {
      no('invalid-shadow-table-metadata',name)
      continue
    }
    if (restarted.has(name)) {
      if (target.rows!==0) no('restart-only-target-not-empty',name)
      continue
    }
    if (google.has(name)) {
      // The restore proves full source evidence. The archive separately proves
      // a redacted, count-preserving projection in the frozen source manifest.
      if (target.rows!==0) no('google-live-history-replayed',name)
      const projected=e.source.archives[name]
      if (!tableMeta(original)||!tableMeta(projected)||projected.rows!==original.rows) no('google-source-projection-count-or-metadata-invalid',name)
      if (!equalTable(projected,e.shadow.archives[name])) no('google-archive-parity-failed',name)
      continue
    }
    if (!equalTable(original,target)) no(bounded.has(name)?'bounded-replay-parity-failed':'shadow-table-parity-failed',name)
  }
  if (targetLayout===nativeHistoryLayout) for (const name of nativeHistoryTables) {
    const native=e.shadow.tables[name]
    if (!tableMeta(native)) no('invalid-native-shadow-table-metadata',name)
    else if (native.rows!==0) no('native-shadow-history-not-empty-preserve-separately',name)
    else if (native.digest!==digestCutoverManifest([])) no('native-shadow-empty-digest-mismatch',name)
  }
  if (!exact(e.shadow.archives,google)) no('unexpected-or-incomplete-archive-disposition')
  for (const kind of attachmentTypes) {
    if (!equalAttachments(e.source.attachments[kind],e.restored.attachments[kind])) no('restored-attachment-parity-failed')
    if (!equalAttachments(e.source.attachments[kind],e.shadow.attachments[kind])) no('shadow-attachment-parity-failed')
  }
  if (!exact(e.plan,['baselineReleaseDigest','rollbackReviewDigest','forwardRecoveryReviewDigest','exclusiveWriter','beforeWrites','afterWrites'])
    ||!['baselineReleaseDigest','rollbackReviewDigest','forwardRecoveryReviewDigest'].every(key=>isDigest(e.plan[key]))
    ||e.plan.exclusiveWriter!==true||e.plan.beforeWrites!=='restore-routing-to-old-writer'
    ||e.plan.afterWrites!=='stop-write-and-reconcile-before-routing') no('unsafe-or-unreviewed-write-direction')

  return {status:blockers.length?'blocked':'evidence-aligned-not-authorized',
    tables:{source:from.length,shadow:to.length,boundedOperational:bounded.size,archiveOnlyGoogle:google.size,
      ...(targetLayout===nativeHistoryLayout?{nativeTargetOnly:nativeHistoryTables.length}:{})},
    blockers}
}

if (process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url) {
  try {
    if (process.argv.length!==3) throw Error('one local file required')
    const evidence=JSON.parse(await readFile(process.argv[2],'utf8'))
    const result=inspectHistoryCutoverEvidence(evidence,{requiredTargetLayout:process.env.AYN_HISTORY_EXPECTED_TARGET_LAYOUT})
    process.stdout.write(JSON.stringify(result,null,2)+'\n')
    if (result.status==='blocked') process.exitCode=2
  } catch {
    process.stdout.write('{"status":"blocked","blockers":[{"code":"invalid-local-evidence-file"}]}\n')
    process.exitCode=2
  }
}
