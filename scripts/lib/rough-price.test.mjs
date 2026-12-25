import test from 'node:test'
import assert from 'node:assert/strict'
import { epsPeriods, fiscalYearOf, lastFourQuarters, roughPrice, steadyTtm } from './rough-price.mjs'

const steady = { ttm: 5, annual: { 2019: 3, 2020: 3.2, 2021: 3.6, 2022: 4, 2023: 4.4, 2024: 4.7, 2025: 5 }, yearEndPe: { 2022: 15, 2023: 16, 2024: 18, 2025: 14 } }
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`)

test('赚钱平稳的公司：便宜价 =（基准 + 2×悲观）÷3，悲观取最低的年底倍数、再当一次坏年份', () => {
  const r = roughPrice(steady)
  near(r.base, 5 * 15.5 * 0.92)
  near(r.bear, r.base * 0.75) // 从没跌过也按跌 12% 算；算出来还高，就按基准的四分之三封顶
  near(r.gate, (r.base + 2 * r.bear) / 3)
})

test('过去最差一年跌得越狠，悲观价越低', () => {
  const r = roughPrice({ ...steady, annual: { ...steady.annual, 2022: 4, 2023: 2.8 } })
  near(r.bear, 5 * (1 - 0.3 * 0.75) * 14 * 0.92)
})

test('往年倍数高过 20 倍的部分只算一半；悲观价不高过基准的四分之三', () => {
  const r = roughPrice({ ...steady, yearEndPe: { 2022: 40, 2023: 40, 2024: 40, 2025: 40 } })
  near(r.base, 5 * 30 * 0.92)
  near(r.bear, r.base * 0.75)
})

test('算不准的说清楚为什么，不硬给数', () => {
  assert.deepEqual(roughPrice({ ...steady, ttm: -1 }), { why: 'loss' })
  assert.deepEqual(roughPrice({ ...steady, ttm: 9 }), { why: 'spike' })
  assert.deepEqual(roughPrice({ ...steady, ttm: 1 }), { why: 'slump' })
  assert.deepEqual(roughPrice({ ...steady, yearEndPe: { 2024: 18, 2025: 14 } }), { why: 'years' })
  assert.deepEqual(roughPrice({ ...steady, yearEndPe: { 2022: 200, 2023: 180, 2024: 18, 2025: 14 } }), { why: 'years' })
})

test('利润塌掉那年的年底倍数不算数', () => {
  const r = roughPrice({ ttm: 5, annual: { 2021: 4, 2022: 4, 2023: 1, 2024: 4.5, 2025: 5 }, yearEndPe: { 2022: 15, 2023: 60, 2024: 16, 2025: 14 } })
  assert.equal(r.years, 3)
  assert.equal(r.med, 15)
})

test('四季里一季特别离谱：用其余三季的中间值顶替；本来就忽高忽低的不动', () => {
  assert.deepEqual(steadyTtm([1, 1.1, 1, 6]), { ttm: 4.1, replaced: true })
  assert.deepEqual(steadyTtm([0.2, 1, 2, 0.5]), { ttm: 3.7, replaced: false })
})

test('每股盈利：按披露日换算拆股，年报那一季用全年减三季补', () => {
  const f = (start, end, val, filed) => ({ start, end, val, filed })
  const p = epsPeriods([
    f('2025-01-01', '2025-12-31', 20, '2026-02-01'), f('2025-01-01', '2025-03-31', 4, '2025-04-20'), f('2025-04-01', '2025-06-30', 4, '2025-07-20'), f('2025-07-01', '2025-09-30', 5, '2025-10-20'),
    f('2026-01-01', '2026-03-31', 2.5, '2026-04-20'), f('2026-04-01', '2026-06-30', 2.6, '2026-07-20'), f('2026-07-01', '2026-09-30', 2.7, '2026-10-20'),
    f('2025-01-01', '2025-09-30', 13, '2025-10-20'), // 九个月累计不要
  ], [{ date: '2026-03-10', ratio: 2 }])
  assert.equal(p.years[0].val, 10)
  const last = lastFourQuarters(p)
  assert.deepEqual(last.map(q => q.val), [3.5, 2.5, 2.6, 2.7])
  assert.equal(lastFourQuarters({ quarters: p.quarters.slice(0, 5), years: [] }), null) // 中间缺一季
})

test('财年归到日历年', () => {
  assert.equal(fiscalYearOf('2026-01-31'), 2025)
  assert.equal(fiscalYearOf('2026-06-30'), 2026)
})
