import { z } from 'zod'

export const API_V1 = '/api/v1'
export const HEALTH_PATH = `${API_V1}/health` as const

export const healthResponse = z.object({
  status: z.literal('ok'),
  appName: z.string().min(1).max(80),
})

export type HealthResponse = z.infer<typeof healthResponse>

export type ApiError = {
  error: { code: 'not_found' | 'unavailable' }
}
