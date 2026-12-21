import {z} from 'zod'
import {archiveAttachmentPage} from './archive'
import {passiveArchivePage} from './passive-archive-gateway'

// The opt-in passive gateway candidate replaces the legacy archive routes on the same URLs, but
// answers with a different list shape. The first strict match decides which view the UI renders.
export const passiveArchiveMaxBytes=64*1024
export const archiveAttachmentView=z.union([
  passiveArchivePage.transform(page=>({kind:'passive' as const,page})),
  archiveAttachmentPage.transform(page=>({kind:'legacy' as const,page})),
])
export type ArchiveAttachmentView=z.infer<typeof archiveAttachmentView>
export type PassiveArchiveView=Extract<ArchiveAttachmentView,{kind:'passive'}>['page']
