import test from 'node:test'
import assert from 'node:assert/strict'
import { composite, dailyCounts, GROUPS, ITEMS, mergeReadings, rankAt, stagesOf, topFive } from './short-term-mood-lib.mjs'

const date = (i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10)

test('分位取中间名次，天数不够给 null，缺值不占名次', () => {
  assert.deepEqual(rankAt([1, 2, 2, 3], 3, 4), { rank: 87.5, days: 4 })
  assert.deepEqual(rankAt([1, 2, 2], 2, 3), { rank: (1.5 + 0.5) / 3 * 100 - 0, days: 3 })
  assert.deepEqual(rankAt([1, null, 2], 2, 3), { rank: null, days: 2 })
})

test('阶段：60 / 40 定高低，10 分缓冲定方向，缺分沿用', () => {
  assert.deepEqual(stagesOf([50, 45, 54, 55, 60, null, 75, 66, 65, 41, 40, 49, 50]),
    ['低迷', '低迷', '低迷', '修复', '活跃', '活跃', '活跃', '活跃', '退潮', '退潮', '低迷', '低迷', '修复'])
})

test('逐日读数：涨停、炸板、跌停、连板、晋级率', () => {
  const r = (p, h, l, c) => ({ o: p, h, l, c, p })
  const day = (i, rows) => ({ date: date(i), source: 'sina', rows: new Map(Object.entries(rows)) })
  const meta = new Map([['600001', { name: '甲' }], ['600002', { name: '乙' }], ['600003', { name: '丙' }], ['600004', { name: '*ST丁' }]])
  const flat = r(10, 10, 10, 10)
  const out = dailyCounts([
    day(0, { 600001: flat, 600002: flat, 600003: flat, 600004: flat }),
    day(1, { 600001: r(10, 11, 10, 11), 600002: r(10, 11, 10, 11), 600003: r(10, 11, 10, 10.5), 600004: r(10, 10.5, 10, 10.5) }),
    day(2, { 600001: r(11, 12.1, 11, 12.1), 600002: r(11, 11, 9.9, 9.9), 600003: r(10.5, 10.6, 10.4, 10.5), 600004: flat }),
  ], meta)
  assert.deepEqual(out[0], { date: date(1), n: 3, zt: 2, zb: 1, dt: 0, lb: 0, top: 1, promo: null, seal: 2 / 3 })
  assert.deepEqual(out[1], { date: date(2), n: 3, zt: 1, zb: 0, dt: 1, lb: 1, top: 2, promo: 0.5, seal: 1 })
})

test('前五名单剔除新股和 ST，不足 3 只不算', () => {
  const row = (name, change) => ({ name, change })
  assert.equal(topFive([row('N新', 300), row('C次新', 50), row('甲', 1), row('乙', 2), row('丙', 3)]), 2)
  assert.equal(topFive([row('N新', 300), row('*ST甲', 5), row('乙', 2), row('丙', 3)]), null)
})

const heat = (i) => (i < 80 ? 80 - i : 80 + (i - 80) * 5) // 先一路变冷，第 80 天起一路变热
const count = (i) => ({ date: date(i), n: 5000, zt: 30 + heat(i), zb: 10, dt: 200 - heat(i), lb: 5 + heat(i), top: 3 + heat(i), promo: 0.2 + heat(i) / 1000, seal: 0.5 + heat(i) / 1000 })
const amounts = Array.from({ length: 101 }, (_, i) => ({ date: date(i), total: 1e4 * (1 + heat(i) / 100) }))
const tops = new Map(Array.from({ length: 101 }, (_, i) => [date(i), { amount: [1, 2, 3].map((k) => ({ name: `股${k}`, change: heat(i) / 10 })), turnover: [1, 2, 3].map((k) => ({ name: `股${k}`, change: heat(i) / 10 })) }]))

test('先冷后热：跌停越少分越高，综合分到高位、阶段是活跃', () => {
  const c = composite(mergeReadings(Array.from({ length: 100 }, (_, i) => count(i)), amounts.slice(0, 100), tops))
  assert.equal(c.stage, '活跃')
  assert.ok(c.score > 90)
  assert.equal(c.history.find((h) => h[0] === date(79))[2], '低迷')
  assert.deepEqual(c.groups.map((g) => g.name), GROUPS)
  assert.equal(c.items.length, ITEMS.length)
  assert.ok(c.items.find((x) => x.key === 'dt').rank > 99)
})

test('当天成交额和名单还没到：停在上一个算得全的日子', () => {
  const counts = Array.from({ length: 101 }, (_, i) => count(i))
  const late = new Map([...tops].slice(0, 100))
  assert.equal(composite(mergeReadings(counts, amounts.slice(0, 100), late)).asOf, date(99))
  assert.equal(composite(mergeReadings(counts, amounts, tops)).asOf, date(100))
})

test('天数不够不出分；存档的旧读数会保留', () => {
  assert.equal(composite(mergeReadings(Array.from({ length: 40 }, (_, i) => count(i)), amounts.slice(0, 40), tops)), null)
  const merged = mergeReadings([count(5)], [], new Map(), [{ date: date(1), zt: 0.01 }, { date: date(5), amtChg: 0.2, zt: 0.5 }])
  assert.deepEqual(merged.map((r) => [r.date, r.zt, r.amtChg]), [[date(1), 0.01, undefined], [date(5), 0.021, 0.2]])
})
