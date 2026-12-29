import { expect, it } from 'vitest'
import { canvassingStatus, canvassingTransitionRequest, canvassingUnit, canvassingSummary } from '../../packages/contracts/src/gis-canvassing'
import { canvassingStatuses, CANVASSING_DISCLAIMER } from '../../apps/office/src/gis-canvassing'

const key = '3f2b8c1e-7a4d-4e0b-9c55-0a1b2c3d4e5f'
const base = { areaCode: '31.71.01', unit: 'RW 03', expectedVersion: 0, idempotencyKey: key }

it('keeps the status list identical to the pure rules module', () => {
  expect([...canvassingStatus.options]).toEqual([...canvassingStatuses])
})
it('keeps the disclaimer identical', () => {
  expect(canvassingSummary.shape.disclaimer.value).toBe(CANVASSING_DISCLAIMER)
})
it('requires households >= 1 when leaving belum and rejects extra keys', () => {
  expect(canvassingTransitionRequest.safeParse({ ...base, to: 'staf', households: 25 }).success).toBe(true)
  expect(canvassingTransitionRequest.safeParse({ ...base, to: 'staf', households: 0 }).success).toBe(false)
  expect(canvassingTransitionRequest.safeParse({ ...base, to: 'staf', households: 5, name: 'x' }).success).toBe(false)
})
it('zero households only for belum; bad area codes and long notes rejected', () => {
  expect(canvassingTransitionRequest.safeParse({ ...base, to: 'belum', households: 3, note: 'salah input' }).success).toBe(false)
  expect(canvassingTransitionRequest.safeParse({ ...base, areaCode: 'Jl. Mawar 3', to: 'staf', households: 1 }).success).toBe(false)
  expect(canvassingTransitionRequest.safeParse({ ...base, to: 'staf', households: 1, note: 'x'.repeat(121) }).success).toBe(false)
  expect(canvassingUnit.safeParse({ areaCode: '31.71', unit: 'RW 1', status: 'belum', households: 4, version: 1 }).success).toBe(false)
})
