import { z } from 'zod'

export const articleSlug=z.string().min(2).max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
export const publicSnapshot=z.strictObject({
  schema:z.literal(1),
  slug:articleSlug,
  title:z.string().trim().min(1).max(120),
  content:z.string().trim().min(1).max(4000),
})
export type PublicSnapshot=z.infer<typeof publicSnapshot>
