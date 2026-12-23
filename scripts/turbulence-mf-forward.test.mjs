import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  COST, FINAL_JUDGE, FIRST_JUDGE, SECTORS, START_READING, SINCE, addMonth, buildRecord, frozenViolations, judge,
  lastByMonth, quantileLinear, runPortfolio, sectorRows, solve, summarize, targets, turbFlags, turbulence,
} from './lib/turbulence-mf-forward.mjs'

const research = p => JSON.parse(readFileSync(new URL(`../docs/research/turbulence-mf-forward-2026-12-06/${p}`, import.meta.url), 'utf8'))
// 冻结输入：9 只板块 ETF、SPY、BIL、DBMF、KMLM 的月末复权收盘（2026-11 为止）
const INPUT = research('inputs/etf_month_end.json').series
const KEY = { ...Object.fromEntries(SECTORS.map(s => [s, s])), SPY: 'spy', DBMF: 'dbmf', KMLM: 'kmlm', BIL: 'bil' }
function closesUntil(until) {
  return Object.fromEntries(Object.entries(INPUT).map(([s, rows]) => [KEY[s], new Map(rows.filter(([d]) => d <= until))]))
}
const official = (from, to, tier = 'neutral') => {
  const rows = []
  for (let d = from; d <= to; d = addMonth(d, 1)) rows.push({ d, final: tier, status: 'official', ruleVersion: 'v2.2' })
  return rows
}

test('solve 与 numpy 线性分位', () => {
  const x = solve([[4, 1, 0], [1, 3, 1], [0, 1, 2]], [1, 2, 3])
  const back = [4 * x[0] + x[1], x[0] + 3 * x[1] + x[2], x[1] + 2 * x[2]]
  back.forEach((v, i) => assert.ok(Math.abs(v - [1, 2, 3][i]) < 1e-12))
  assert.equal(quantileLinear([1, 2, 3, 4, 5], 0.8), 4.2)
  assert.equal(quantileLinear([0, 10], 0.8), 8)
})

test('板块 ETF 湍流：2018-12 起给信号，亮灯月份与冻结的口径核对（overlap.json）逐月相同', () => {
  const closes = closesUntil('2026-11-30')
  const last = Object.fromEntries(Object.entries(closes).map(([k, v]) => [k, lastByMonth(v)]))
  const rows = sectorRows(Object.fromEntries(SECTORS.map(s => [s, last[s]])), last.spy, '2026-11')
  assert.equal(rows[0][0], '1999-01')
  assert.equal(rows.at(-1)[0], '2026-11')
  const flags = turbFlags(turbulence(rows))
  assert.equal([...flags.keys()][0], '2018-12')
  const on = [...flags].filter(([, f]) => f.on).map(([m]) => m)
  assert.deepEqual(on, research('overlap.json').signal.etfOnMonths)
  assert.equal(flags.get('2026-10').on, true)
  assert.equal(flags.get('2026-09').on, false)
})

test('目标权重：湍流时股票减半、减下来的放管理期货，现金 1 − w 不变；C2 放现金', () => {
  assert.deepEqual(targets(0.85, true).X4, { eq: 0.425, mf: 0.425, cash: 0.15 })
  assert.deepEqual(targets(0.85, false).X4, { eq: 0.85, mf: 0, cash: 0.15 })
  assert.deepEqual(targets(0.7, true).C2, { eq: 0.35, mf: 0, cash: 0.65 })
  assert.deepEqual(targets(1, true).B, { eq: 1, mf: 0, cash: 0 })
  assert.equal(addMonth(START_READING, 1), SINCE)
})

test('历史回放（2020-12 起点）：月收益、换手与成本按 L-132 组合层口径', () => {
  const rec = buildRecord({ previous: null, closes: closesUntil('2026-11-30'), liveRows: official('2020-01', '2026-11'), generatedAt: '2026-12-06T00:00:00Z', startReading: '2020-12' })
  assert.equal(rec.readings[0].m, '2020-12')
  assert.equal(rec.readings[0].phase, 'start')
  assert.equal(rec.readings.at(-1).m, '2026-10') // 2026-11 还没有更晚月份的收盘
  assert.equal(rec.months[0].t, '2021-01')
  assert.equal(rec.months.at(-1).t, '2026-10')
  assert.deepEqual(rec.months[0].turnover, { X4: 0, B: 0, C2: 0 })
  const turb = rec.months.filter(r => r.turbulent)
  assert.ok(turb.length > 10)
  turb.forEach(r => assert.deepEqual(r.weights.X4, { eq: 0.35, mf: 0.35, cash: 0.3 }))
  const [m0, m1] = rec.months
  const nets = runPortfolio([{ weights: m0.weights.X4, sleeve: m0.sleeve }, { weights: m1.weights.X4, sleeve: m1.sleeve }])
  assert.ok(Math.abs(nets[1] - m1.net.X4) < 1e-6)
  const gross = ['eq', 'mf', 'cash'].reduce((s, k) => s + m1.weights.B[k] * m1.sleeve[k], 0)
  assert.ok(Math.abs(m1.net.B - (gross - COST * m1.turnover.B)) < 1e-6)
  assert.equal(m1.net.H, m1.sleeve.eq)
  assert.equal(m1.sleeve.mf, Math.round(((m1.funds.dbmf + m1.funds.kmlm) / 2) * 1e6) / 1e6)
  assert.equal(rec.readings[0].late, 1)
})

test('没有月末正式定档时等待；下个月也收完后才用当月最后一次预估', () => {
  const live = [{ d: '2020-12', final: 'lean-defense', status: 'estimate' }, ...official('2021-01', '2021-12')]
  const early = buildRecord({ previous: null, closes: closesUntil('2021-01-29'), liveRows: live, generatedAt: '2021-02-01T00:00:00Z', startReading: '2020-12' })
  assert.equal(early.readings.length, 0)
  const later = buildRecord({ previous: early, closes: closesUntil('2021-02-26'), liveRows: live, generatedAt: '2021-03-01T00:00:00Z', startReading: '2020-12' })
  assert.equal(later.readings[0].tierStatus, 'estimate')
  assert.equal(later.readings[0].w, 0.5)
  assert.equal(later.months[0].t, '2021-01')
  assert.deepEqual(frozenViolations(early, later), [])
})

test('增量运行与一次算完相同；改写已写入的读数或月度收益会被检出', () => {
  const live = official('2020-01', '2026-11')
  const first = buildRecord({ previous: null, closes: closesUntil('2022-06-30'), liveRows: live, generatedAt: 'x', startReading: '2020-12' })
  const second = buildRecord({ previous: first, closes: closesUntil('2026-11-30'), liveRows: live, generatedAt: 'x', startReading: '2020-12' })
  const once = buildRecord({ previous: null, closes: closesUntil('2026-11-30'), liveRows: live, generatedAt: 'x', startReading: '2020-12' })
  assert.deepEqual(second.months, once.months)
  assert.deepEqual(second.readings, once.readings)
  assert.deepEqual(frozenViolations(first, second), [])
  const tampered = structuredClone(second)
  tampered.readings[0].d = 1
  tampered.months[0].net.X4 = 1
  tampered.months.splice(1, 1)
  assert.deepEqual(frozenViolations(second, tampered), [
    `读数 ${second.readings[0].m}`, `月度收益 ${second.months[0].t}`, `月度收益 ${second.months[1].t} 被删除`,
  ])
})

// 判定：合成月度行（w = 0.7）
// 股票月收益由 B 反推（B = 0.7 · 股票 + 0.3 · 现金），使 Bs 与 B 口径一致
function row(t, { x = 0.01, b = 0.01, turbulent = 0, cash = 0.003 } = {}) {
  const w = 0.7
  const eq = (b - (1 - w) * cash) / w
  return { t, w, turbulent, weights: targets(w, turbulent === 1), sleeve: { eq, mf: 0, cash }, net: { X4: x, B: b, C2: x, H: eq } }
}
const monthsFrom = (n, fn) => Array.from({ length: n }, (_, i) => fn(addMonth(SINCE, i), i))

test('判定：满 36 个月首判；确认 / 不成立 / 不确定 → 60 个月部分成立', () => {
  // 现行在第 10–12 个月跌 15%，X4 只跌 6%，其余月份相同
  const crash = i => (i >= 10 && i < 13)
  const good = monthsFrom(FIRST_JUDGE, (t, i) => row(t, crash(i) ? { x: -0.02, b: -0.053, turbulent: 1 } : { x: 0.008, b: 0.008 }))
  assert.equal(summarize(good.slice(0, FIRST_JUDGE - 1)).judgement.verdict, 'accumulating')
  const g = judge(good)
  assert.deepEqual([g.D1, g.D2, g.D3, g.verdict], [true, true, true, 'confirmed'])
  assert.equal(summarize(good).judgement.first.through, addMonth(SINCE, FIRST_JUDGE - 1))
  // 回撤反而更深 → 不成立
  const deeper = monthsFrom(FIRST_JUDGE, (t, i) => row(t, crash(i) ? { x: -0.06, b: -0.05, turbulent: 1 } : { x: 0.008, b: 0.008 }))
  assert.equal(judge(deeper).verdict, 'rejected')
  // 年化少 1 个百分点以上 → 不成立
  const slow = monthsFrom(FIRST_JUDGE, t => row(t, { x: 0.005, b: 0.0062 }))
  assert.equal(judge(slow).verdict, 'rejected')
  // 从不湍流（X4 = B）→ 不确定；60 个月仍如此 → 部分成立
  const same = monthsFrom(FINAL_JUDGE + 3, (t, i) => row(t, { x: i % 4 ? 0.01 : -0.01, b: i % 4 ? 0.01 : -0.01 }))
  assert.equal(summarize(same.slice(0, FIRST_JUDGE)).judgement.verdict, 'uncertain')
  const s = summarize(same)
  assert.equal(s.judgement.verdict, 'partial')
  assert.equal(s.judgement.final.through, addMonth(SINCE, FINAL_JUDGE - 1))
  assert.equal(s.c, 1)
})

test('初始数据文件只有元数据与空记录（没有任何前推读数）', () => {
  const data = JSON.parse(readFileSync(new URL('../public/data/turbulence-mf-forward/l138.json', import.meta.url), 'utf8'))
  assert.equal(data.ledger, 'L-138')
  assert.equal(data.since, SINCE)
  assert.equal(data.startReading, START_READING)
  assert.deepEqual(data.readings, [])
  assert.deepEqual(data.months, [])
  assert.equal(data.latest, null)
  assert.equal(data.summary.judgement.verdict, 'accumulating')
})

test('跨年已有次月行情，所有品种却都缺 12 月 31 日：读数与收益都停在缺口', () => {
  const closes = closesUntil('2026-03-31')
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
