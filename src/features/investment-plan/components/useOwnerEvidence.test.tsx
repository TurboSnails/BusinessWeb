import { realRegistry } from '../../research-registry/realRegistry.fixture'
import { cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { bondLedger } from '../../strategy-health/cbondDecision.fixtures'
import { refill } from '../../strategy-health/managedDecisions.fixtures'
import { useOwnerEvidence } from './useOwnerEvidence'

const registry = realRegistry
const { rows } = registry
const now = new Date('2026-12-18T13:00:00Z')
const meta = { schemaVersion: 1, source: [{ id: 'test', url: null, fetchedAt: null }], currency: null, units: {},
  generatedAt: '2026-12-18T12:00:00Z' }
const monthly = { ...refill([], [], 0), ...meta, calendar: 'us', frequency: 'monthly', expectedLagDays: 45 }
const bond = { ...bondLedger('cbond', '2026-12-18'), ...meta, calendar: 'cn', frequency: 'daily', expectedLagDays: 3 }
const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } })
const fetchFiles = (index: () => Promise<Response>, book: unknown = monthly): typeof fetch => async url =>
  String(url).includes('research-registry') ? index() : json(String(url).includes('l086') ? book : bond)

afterEach(cleanup)

it('只认当月有效配置，重新核对期间即刻撤下旧结果，缺独立前推行只影响对应策略', async () => {
  let answer = async () => json(registry)
  const fetcher = fetchFiles(() => answer())
  const { result, rerender } = renderHook(({ attempt, time }) => useOwnerEvidence(time, attempt, true, true, fetcher),
    { initialProps: { attempt: 0, time: now } })
  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(result.current.issues).toEqual({ plan: null, posture: null, broad: null })
  expect(result.current.reviews.refill?.state).toBe('pending')
  expect(result.current.refill?.next?.t).toBe('2026-12')
  expect(result.current.reviews.cbond?.state).toBe('pending')
  rerender({ attempt: 0, time: new Date('2027-01-01T05:01:00Z') })
  expect(result.current.refill).toBeNull()
  rerender({ attempt: 0, time: now })
  expect(result.current.refill).toBeTruthy()
  let finish!: (response: Response) => void
  answer = () => new Promise(resolve => { finish = resolve })
  rerender({ attempt: 1, time: now })
  expect(result.current.reviews).toEqual({})
  expect(Object.values(result.current.issues).every(Boolean)).toBe(true)
  expect(result.current.refill).toBeNull()
  await waitFor(() => expect(result.current.forward).toBeTruthy())
  expect(result.current.refill).toBeNull()
  finish(json({ ...registry, rows: rows.filter(r => r.key !== 'L-093#2') }))
  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(result.current.issues.plan).toContain('L-093#2')
  expect(result.current.issues.broad).toBeNull()
  expect(result.current.reviews.cbond).toMatchObject({ state: 'invalid', detail: expect.stringContaining('L-093#2') })
  expect(result.current.refill).toBeTruthy()
  answer = async () => json({ ...registry, rows: rows.filter(r => r.key !== 'L-086') })
  rerender({ attempt: 2, time: now })
  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(result.current.refill).toBeNull()
  expect(result.current.reviews.cbond?.state).toBe('pending')
})

it.each([
  ['登记簿不完整', { ...registry, status: 'partial' }, monthly],
  ['账本不完整', registry, { ...monthly, status: 'partial' }],
  ['生成时间晚于当前', registry, { ...monthly, generatedAt: '2026-12-19T00:00:00Z' }],
  ['只有配置没有来源', registry, { readings: monthly.readings }],
])('%s时禁止按月调整，未启用的债券不请求', async (_, index, book) => {
  const fetcher = fetchFiles(async () => json(index), book)
  const { result } = renderHook(() => useOwnerEvidence(now, 0, true, false, fetcher))
  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(result.current.record).toBeTruthy()
  expect(result.current.refill).toBeNull()
  expect(result.current.reviews.refill?.state).toBe('invalid')
  expect(result.current.forward).toBeUndefined()
  expect(result.current.reviews.cbond).toBeUndefined()
})

it('当月有正式配置也不能越过已核实的前推否决', async () => {
  const time = new Date('2027-07-06T14:00:00Z')
  const failed = { ...monthly, ...refill([0], [0]), generatedAt: time.toISOString() }
  const fetcher = fetchFiles(async () => json(registry), failed)
  const { result } = renderHook(() => useOwnerEvidence(time, 0, true, false, fetcher))
  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(result.current.record?.readings?.at(-1)?.next?.t).toBe('2027-07')
  expect(result.current.reviews.refill?.state).toBe('failed')
  expect(result.current.refill).toBeNull()
})
