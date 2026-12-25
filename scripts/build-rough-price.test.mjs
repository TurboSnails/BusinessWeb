import test from 'node:test'
import assert from 'node:assert/strict'
import { cnInput, usInput } from './build-rough-price.mjs'

test('A 股：主业利润算最近十二个月，年底倍数用当年总市值除以当年利润', () => {
  const m = row => new Map([['600000', row]])
  const annual = Object.fromEntries([2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025].map(y => [y, m({ DEDUCT_PARENT_NETPROFIT: 100, PARENT_NETPROFIT: 120 })]))
  const values = Object.fromEntries([2022, 2023, 2024, 2025].map(y => [y, m({ TOTAL_MARKET_CAP: 1500 })]))
  const ctx = { latest: m({ DEDUCT_PARENT_NETPROFIT: 90 }), prior: m({ DEDUCT_PARENT_NETPROFIT: 70 }), annual, values, now: m({ TOTAL_SHARES: 10 }) }
  const r = cnInput('600000', ctx)
  assert.equal(r.ttm, 12)
  assert.equal(r.annual[2025], 10)
  assert.equal(r.yearEndPe[2025], 15)
  assert.equal(cnInput('600001', ctx), null)
})

test('美股：最近一季太旧就不算', () => {
  const q = (start, end, filed) => ({ start, end, val: 1, filed })
  const facts = [q('2025-01-01', '2025-12-31', '2026-02-01'), q('2025-10-01', '2025-12-31', '2026-02-01'), q('2026-01-01', '2026-03-31', '2026-05-01'), q('2026-04-01', '2026-06-30', '2026-08-01'), q('2026-07-01', '2026-09-30', '2026-11-01')]
  const prices = { decembers: { 2025: 20 }, splits: [] }
  assert.deepEqual(usInput(facts, prices, '2026-12-24'), { period: '2026-09-30', ttm: 4, annual: { 2025: 1 }, yearEndPe: { 2025: 20 } })
  assert.equal(usInput(facts, prices, '2027-06-01'), null)
})
