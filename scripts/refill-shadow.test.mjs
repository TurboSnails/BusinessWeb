import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  COST, MF_MONTHS, REFILL_FLOOR, addMonth, buildRecord, frozenViolations, signalTable, summarize, targets,
} from './lib/refill-shadow.mjs'

const research = p => JSON.parse(readFileSync(new URL(`../docs/research/${p}`, import.meta.url), 'utf8'))
// L-074 冻结输入的标普日收盘（Yahoo ^GSPC，两位小数，1960 起）
const SPX = research('gsr-vix-bottom-2026-11-29/inputs.json').daily.spx

test('信号与 L-074 公布的 49 个信号月逐月一致（1973-03 至 2026-10）', () => {
  const table = signalTable(SPX)
  const mine = [...table].filter(([m, r]) => r.S && m >= '1973-03' && m <= '2026-10').map(([m]) => m)
  assert.deepEqual(mine, research('divergent-vol-2026-11-30/results.json').signal.months)
})

test('从 2000 年起算的读数与全历史在 2015 年以后逐位相同', () => {
  const full = signalTable(SPX)
  const cut = signalTable(SPX.filter(([d]) => d >= '2000-01-01'))
  for (const [m, r] of cut) {
    if (m < '2015-01') continue
    assert.deepEqual(r, full.get(m), m)
  }
})

test('addMonth 与目标权重：管理期货 min(15%, 1 − 股票)，回补月不放', () => {
  assert.equal(addMonth('2026-12', 1), '2027-01')
  assert.equal(addMonth('2027-01', -7), '2026-06')
  assert.deepEqual(targets(0.85, 0.85).E1, { eq: 0.85, mf: 0.15, cash: 0 })
  assert.deepEqual(targets(0.7, 0.7).E1, { eq: 0.7, mf: 0.15, cash: 0.15 })
  assert.deepEqual(targets(1, 1).E1, { eq: 1, mf: 0, cash: 0 })
  assert.deepEqual(targets(0.5, 1).R2, { eq: 1, mf: 0, cash: 0 })
  assert.deepEqual(targets(0.5, 1).B, { eq: 0.5, mf: 0, cash: 0.5 })
})

// 用真实标普日收盘回放；SPY / DBMF / KMLM / BIL 用同一批交易日的合成价格
function fixture(until) {
  const days = SPX.filter(([d]) => d >= '2000-01-01' && d <= until)
  const series = growth => new Map(days.map(([d], i) => [d, 100 * (1 + growth) ** i]))
  return {
    gspc: new Map(days),
    spy: new Map(days.map(([d, c]) => [d, c / 10])),
    dbmf: series(0.0004),
    kmlm: series(-0.0001),
    bil: series(0.0001),
  }
}
const official = (from, to, tier = 'neutral') => {
  const rows = []
  for (let d = from; d <= to; d = addMonth(d, 1)) rows.push({ d, final: tier, status: 'official', ruleVersion: 'v2.2' })
  return rows
}

test('2020 年回放：回补段 2020-06 至 2021-04 与 L-078 相同，回补月股票 100%、不放管理期货', () => {
  const closes = fixture('2021-08-31')
  const rec = buildRecord({ previous: null, closes, liveRows: official('2020-01', '2021-12'), generatedAt: 'x', startReading: '2020-04' })
  assert.deepEqual(rec.readings.filter(r => r.phase === 'pre').map(r => r.m), ['2019-11', '2019-12', '2020-01', '2020-02', '2020-03'])
  assert.equal(rec.readings.find(r => r.m === '2020-04').phase, 'start')
  assert.equal(rec.months[0].t, '2020-05')
  assert.equal(rec.months.at(-1).t, '2021-07')
  const refill = rec.months.filter(r => r.refill).map(r => r.t)
  assert.equal(refill[0], '2020-06')
  assert.equal(refill.at(-1), '2021-04')
  assert.equal(refill.length, 11)
  const june = rec.months.find(r => r.t === '2020-06')
  assert.deepEqual(june.weights.R2, { eq: 1, mf: 0, cash: 0 })
  assert.deepEqual(june.weights.E1, { eq: 0.7, mf: 0.15, cash: 0.15 })
  assert.equal(rec.readings.find(r => r.m === '2020-05').next.refillFrom, '2020-05')
  const [segment] = rec.summary.refill.segments
  assert.equal(segment.start, '2020-06')
  assert.equal(segment.months, 11)
  assert.equal(segment.complete, true)
  // 首月换手记 0；之后 = Σ|目标 − 上月漂移后权重|，成本 0.05%
  assert.deepEqual(rec.months[0].turnover, { R2: 0, B: 0, E1: 0 })
  const [m0, m1] = rec.months
  const w = m0.weights.E1
  const g = 1 + w.eq * m0.sleeve.eq + w.mf * m0.sleeve.mf + w.cash * m0.sleeve.cash
  const drifted = ['eq', 'mf', 'cash'].map(k => (w[k] * (1 + m0.sleeve[k])) / g)
  const to = ['eq', 'mf', 'cash'].reduce((s, k, i) => s + Math.abs(m1.weights.E1[k] - drifted[i]), 0)
  assert.ok(Math.abs(m1.turnover.E1 - to) < 1e-6)
  const gross = ['eq', 'mf', 'cash'].reduce((s, k) => s + m1.weights.E1[k] * m1.sleeve[k], 0)
  assert.ok(Math.abs(m1.net.E1 - (gross - COST * m1.turnover.E1)) < 1e-6)
  assert.equal(m1.net.H, m1.sleeve.eq)
  assert.equal(m1.sleeve.mf, Math.round(((m1.funds.dbmf + m1.funds.kmlm) / 2) * 1e6) / 1e6)
})

test('没有月末正式定档时等待；下个月也收完后才用当月最后一次预估', () => {
  const live = [{ d: '2020-04', final: 'lean-defense', status: 'estimate' }, ...official('2020-05', '2020-12')]
  const early = buildRecord({ previous: null, closes: fixture('2020-05-15'), liveRows: live, generatedAt: 'a', startReading: '2020-04' })
  assert.equal(early.readings.some(r => r.m === '2020-04'), false)
  assert.equal(early.months.length, 0)
  const later = buildRecord({ previous: early, closes: fixture('2020-06-05'), liveRows: live, generatedAt: 'b', startReading: '2020-04' })
  const start = later.readings.find(r => r.m === '2020-04')
  assert.equal(start.tierStatus, 'estimate')
  assert.equal(start.w, 0.5)
  assert.equal(later.months[0].t, '2020-05')
  assert.deepEqual(frozenViolations(early, later), [])
})

test('增量运行与一次算完相同；改写已写入的读数或月度收益会被检出', () => {
  const live = official('2020-01', '2021-12')
  const first = buildRecord({ previous: null, closes: fixture('2020-09-15'), liveRows: live, generatedAt: 'a', startReading: '2020-04' })
  const second = buildRecord({ previous: first, closes: fixture('2021-08-31'), liveRows: live, generatedAt: 'b', startReading: '2020-04' })
  const once = buildRecord({ previous: null, closes: fixture('2021-08-31'), liveRows: live, generatedAt: 'b', startReading: '2020-04' })
  assert.deepEqual(second.months, once.months)
  assert.deepEqual(second.readings, once.readings)
  assert.deepEqual(frozenViolations(first, second), [])
  const tampered = structuredClone(second)
  tampered.readings[0].close = 1
  tampered.months[0].net.R2 = 1
  tampered.months.splice(1, 1)
  assert.deepEqual(frozenViolations(second, tampered), [
    `读数 ${second.readings[0].m}`, `月度收益 ${second.months[0].t}`, `月度收益 ${second.months[1].t} 被删除`,
  ])
})

// 判定逻辑：合成月度行
function row(t, { b = 0.01, e1 = 0.012, r2 = e1, refill = 0, cash = 0.003 } = {}) {
  return { t, refill, sleeve: { eq: 0, mf: 0, cash }, net: { R2: r2, B: b, E1: e1, H: b } }
}
const monthsFrom = (start, n, fn) => Array.from({ length: n }, (_, i) => fn(addMonth(start, i), i))

test('管理期货部分：满 36 个月才判定，只看前 36 个月', () => {
  const noise = i => (i % 3 === 0 ? -0.004 : 0.006)
  const good = monthsFrom('2026-12', MF_MONTHS + 5, (t, i) => row(t, { b: noise(i), e1: noise(i) + 0.001 }))
  assert.equal(summarize([], good.slice(0, MF_MONTHS - 1)).mf.verdict, 'accumulating')
  assert.equal(summarize([], good).mf.verdict, 'confirmed')
  assert.equal(summarize([], good).mf.months, MF_MONTHS)
  const bad = monthsFrom('2026-12', MF_MONTHS, (t, i) => row(t, { b: noise(i), e1: noise(i) - 0.001 }))
  assert.equal(summarize([], bad).mf.verdict, 'rejected')
})

test('回补部分：满 3 段判定；任何一段 R2 / E1 低于 0.95 立即不成立', () => {
  const segment = (start, ratio) => [row(start, { refill: 1, e1: 0.01, r2: (1.01 * ratio) - 1 }), row(addMonth(start, 1))]
  const readingsFor = months => months.map((r, i) => ({ m: r.t, next: { refill: months[i + 1]?.refill ?? 0 } }))
  const two = [...segment('2027-01', 1.02), ...segment('2027-05', 1.01)]
  assert.equal(summarize(readingsFor(two), two).refill.verdict, 'accumulating')
  const three = [...two, ...segment('2027-09', 0.99)]
  const s = summarize(readingsFor(three), three).refill
  assert.equal(s.complete, 3)
  assert.equal(s.verdict, 'confirmed')
  const crash = [...segment('2027-01', REFILL_FLOOR - 0.01)]
  assert.equal(summarize(readingsFor(crash), crash).refill.verdict, 'rejected')
})

test('跨年已有次月行情，所有品种却都缺 12 月 31 日：读数与收益都停在缺口', () => {
  const closes = fixture('2026-03-15')
  for (const series of Object.values(closes)) {
    series.set('2025-12-30', series.get('2025-12-31'))
    series.delete('2025-12-31')
  }
  const rec = buildRecord({ closes, liveRows: official('2025-11', '2026-03'), startReading: '2025-11', generatedAt: '2026-04-01' })
  assert.equal(rec.readings.at(-1).m, '2025-11')
  assert.equal(rec.months.length, 0)
  // 只有一只基金缺最后一天也要等；补齐后同一份前推记录继续追加。
  for (const series of Object.values(closes)) series.set('2025-12-31', series.get('2025-12-30'))
  const price = closes.bil.get('2025-12-31')
  closes.bil.delete('2025-12-31')
  const args = { previous: rec, closes, liveRows: official('2025-11', '2026-03'), startReading: '2025-11', generatedAt: '2026-04-01' }
  const gap = buildRecord(args)
  assert.deepEqual(gap.readings, rec.readings)
  assert.deepEqual(gap.months, rec.months)
  closes.bil.set('2025-12-31', price)
  const next = buildRecord(args)
  assert.equal(next.months[0].days[1], '2025-12-31')
  assert.deepEqual(frozenViolations(rec, next), [])
})
