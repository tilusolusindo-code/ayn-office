import {documentHistory,letterId} from '@ayn/contracts'
import type {DocumentDetail} from '@ayn/contracts'

export type DocumentSource=NonNullable<DocumentDetail['source']>
type HistoryPage=ReturnType<typeof documentHistory.parse>

export function sourceHistoryPath(collectionEndpoint:string,source:DocumentSource) {
  const id=letterId.safeParse(source.id)
  if (!id.success||!Number.isSafeInteger(source.version)||source.version<1) return null
  // Both repositories return newest versions strictly below the cursor. At
  // MAX_SAFE_INTEGER the unbounded page is safe: no higher valid version exists.
  const before=source.version<Number.MAX_SAFE_INTEGER?'?before='+String(source.version+1):''
  return collectionEndpoint+'/'+encodeURIComponent(id.data)+'/history'+before
}

export function exactSourceMetadata(page:HistoryPage|undefined,version:number) {
  const matches=page?.entries.filter(entry=>entry.version===version)
  return matches?.length===1?matches[0]:undefined
}
