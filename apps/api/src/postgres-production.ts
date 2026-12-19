import { createPostgresStaging } from './postgres-staging'

export function createPostgresProduction(
  verify?:Parameters<typeof createPostgresStaging>[0],
  connect?:Parameters<typeof createPostgresStaging>[1],
) {
  const {fetch} = createPostgresStaging(verify, connect, undefined, undefined, 'production')
  return {fetch}
}

export default createPostgresProduction()
