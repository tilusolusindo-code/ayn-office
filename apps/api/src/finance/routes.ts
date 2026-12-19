import { Hono } from 'hono'
import type { AccessEnv, AccessVerifier } from '../access/auth'
import { createAccessVerifier } from '../access/identity'
import { budgetRoutes } from './budget-routes'
import { cashRoutes } from './cash-routes'
import { expenseRoutes } from './expense-routes'

export function financeRoutes(verify: AccessVerifier = createAccessVerifier()) {
  return new Hono<AccessEnv>()
    .route('/',expenseRoutes(verify))
    .route('/',cashRoutes(verify))
    .route('/',budgetRoutes(verify))
}
