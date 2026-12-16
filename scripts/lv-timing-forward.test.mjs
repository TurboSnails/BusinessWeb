import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  BASE, CASH, COST, FEE, SINCE, bF2Of, buildRecord, bullFlags, col, derive, erpAt, erpIndex, frozenViolations, fullMonths, macdCross,
  ledger, parseCsindex, pendingOf, prepare, runShadow, spansOf, tradingGap, zSeries,
} from './lib/lv-timing-forward.mjs'

const close = (a, b, eps = 1e-12) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`)

function weekdays(from, to) {
  const out = []
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86_400_000) {
    const d = new Date(t)
    if (d.getUTCDay() % 6) out.push(d.toISOString().slice(0, 10))
  }
  return out
}

test('macdCross：EMA 初值为首个收盘、DEA 初值 0；前日 DIF ≤ DEA 且当日 DIF > DEA 为金叉', () => {
  // 第 1 天上涨：前日 DIF = DEA = 0（相等也算「≤」），当日 DIF > DEA → 金叉
  const up = macdCross([10, 11])
  assert.deepEqual(up, { gold: [false, true], dead: [false, false] })
  const down = macdCross([10, 9])
  assert.deepEqual(down, { gold: [false, false], dead: [false, true] })
  // 手算：fast = 10 + 2/13，slow = 10 + 2/27，DIF > 0.2·DIF
  const fast = 10 + 2 / 13, slow = 10 + 2 / 27
  assert.ok(fast - slow > 0.2 * (fast - slow))
  // V 形：先跌后涨，先死叉后金叉，各一次
  const v = [...Array.from({ length: 40 }, (_, i) => 100 - i), ...Array.from({ length: 40 }, (_, i) => 61 + 2 * i)]
  const { gold, dead } = macdCross(v)
  assert.equal(dead.filter(Boolean).length, 1)
  assert.equal(gold.filter(Boolean).length, 1)
  assert.ok(dead.indexOf(true) < 40 && gold.indexOf(true) > 40)
  // 横盘：DIF = DEA = 0，不交叉
  assert.deepEqual(macdCross([5, 5, 5]).gold, [false, false, false])
})

test('bullFlags：比值 > 含当日的 20 日平均为牛，前 19 天为 false', () => {
  const px = Array.from({ length: 25 }, (_, i) => 100 + i)
  const div = Array.from({ length: 25 }, () => 50)
  const bull = bullFlags(px, div)
  assert.deepEqual(bull.slice(0, 19), Array(19).fill(false))
  assert.ok(bull.slice(19).every(Boolean))
  const flat = bullFlags(Array(25).fill(100), Array(25).fill(50))
  assert.ok(flat.every((x) => !x)) // 等于平均不算牛
})

test('冻结 L-110：金叉 + 牛次日买，死叉当日卖，买入当天死叉次日卖，预热期不发信号', () => {
  const n = 16
  const gold = Array(n).fill(false), dead = Array(n).fill(false), bull = Array(n).fill(true)
  gold[1] = true // 预热期（warmup = 2）内，忽略
  gold[3] = true // → 4 日买
  bull[4] = false // 执行时不复查牛熊
  dead[7] = true // → 7 日卖
  gold[9] = true; bull[9] = false // 熊市金叉，不买
  gold[10] = true // → 11 日买
  dead[11] = true // 买入当天死叉 → 12 日卖
  const { position, pending } = runShadow(gold, dead, bull, 2, { frozen: true })
  assert.deepEqual(position, [0, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0])
  assert.deepEqual(pending.map((p, i) => [i, p]).filter(([, p]) => p), [[3, 'buy'], [10, 'buy'], [11, 'sell']])
  // 记录行的 pendingOf 与状态机一致
  for (let i = 2; i < n; i++) {
    const row = [`d${i}`, 0, 0, '', 0, 0, bull[i] ? 1 : 0, gold[i] ? 1 : 0, dead[i] ? 1 : 0, position[i], 0.5, 0.5, 0, 0.5, 0, []]
    assert.equal(pendingOf(row), pending[i], `第 ${i} 天`)
  }
  // 卖出那天又出现牛 + 金叉 → 次日再买
  const g2 = Array(8).fill(false), d2 = Array(8).fill(false)
  g2[2] = true; d2[3] = true; g2[4] = true
  assert.deepEqual(runShadow(g2, d2, Array(8).fill(true), 0).position, [0, 0, 0, 1, 0, 1, 1, 1])
})

test('zSeries / erpIndex / erpAt：按行滚动、总体标准差、至少 minPeriods 行；同日取最后一行', () => {
  const v = [1, 2, 4, 8, 16]
  const z = zSeries(v, 4, 2)
  assert.equal(z[0], null)
  close(z[1], (2 - 1.5) / 0.5)
  const w = [2, 4, 8, 16], m = 7.5, sd = Math.sqrt(w.reduce((s, x) => s + (x - m) ** 2, 0) / 4)
  close(z[4], (16 - m) / sd)
  const idx = erpIndex([['2026-01-05', 1], ['2026-01-02', 3], ['2026-01-05', 2], ['bad', 9], ['2026-01-06', null]])
  assert.deepEqual(idx.dates, ['2026-01-02', '2026-01-05'])
  assert.deepEqual(idx.values, [3, 2])
  assert.equal(erpAt(idx, '2026-01-01'), null)
  assert.equal(erpAt(idx, '2026-01-04').erpDate, '2026-01-02')
  assert.equal(erpAt(idx, '2026-01-09').erp, 2)
})

test('bF2Of 与 tradingGap', () => {
  assert.equal(bF2Of(1), 0.7)
  assert.equal(bF2Of(0.9999), 0.5)
  assert.equal(bF2Of(-0.9999), 0.5)
  assert.equal(bF2Of(-1), 0.3)
  assert.equal(bF2Of(null), 0.5)
  const cal = weekdays('2026-11-02', '2026-11-30')
  assert.equal(tradingGap(cal, '2026-11-20', '2026-11-27'), 5)
  assert.equal(tradingGap(cal, '2026-11-19', '2026-11-27'), 6)
  assert.equal(tradingGap(cal, '2026-10-01', '2026-11-27'), Infinity)
})

test('fullMonths：区间第一天到最后记账日（含）的满月数', () => {
  assert.equal(fullMonths(SINCE, '2026-12-31'), 1)
  assert.equal(fullMonths(SINCE, '2026-12-30'), 0)
  assert.equal(fullMonths(SINCE, '2029-11-30'), 36)
  assert.equal(fullMonths(SINCE, '2027-02-26'), 2)
})

// ---------------------------------------------------------------- 合成数据上的完整流程

const CAL = weekdays('2023-12-04', '2027-03-31')
const ERP_DATES = weekdays('2020-01-01', '2027-03-31')
function market({ hsBump = new Map() } = {}) {
  const h00300 = new Map(), h20269 = new Map(), px300 = new Map(), px922 = new Map()
  CAL.forEach((d, i) => {
    h00300.set(d, (hsBump.get(d) ?? 0) + 4000 * (1 + 0.08 * Math.sin(i / 11)) + i)
    h20269.set(d, 20000 * (1 + 0.03 * Math.sin(i / 17)) + 3 * i)
    px300.set(d, 3500 * (1 + 0.06 * Math.sin(i / 9)))
    px922.set(d, 5000 * (1 + 0.02 * Math.cos(i / 13)))
  })
  return { h00300, h20269, px300, px922 }
}
const erpRows = (until, f = (i) => 5 + 1.5 * Math.sin(i / 40)) => ERP_DATES.filter((d) => d <= until).map((d, i) => [d, f(i), 0])
const run = (previous, closedDay, { today = closedDay, erpUntil = closedDay, mkt = market(), erp = null } = {}) => buildRecord({
  previous, calendar: CAL, ...mkt, erpRows: erp ?? erpRows(erpUntil), closedDay, today, generatedAt: `t-${closedDay}`,
})

test('buildRecord：起点之前只写基点行，净值从下一交易日起计', () => {
  const r0 = run(null, BASE)
  assert.deepEqual(r0.added, [BASE])
  const rec = r0.record
  assert.equal(rec.days.length, 1)
  const base = rec.days[0]
  assert.deepEqual(col(base, 'flags'), ['base'])
  assert.deepEqual(rec.nav.dates, [BASE])
  assert.deepEqual(rec.nav.LVF2, [1])
  assert.equal(rec.summary, null)
  assert.equal(rec.state.asOf, BASE)
  assert.equal(rec.execution.state.asOf, BASE)
  assert.equal(rec.execution.study, 'L-154')
  // 基点的 b 由前一交易日的 z 决定；仓位与 T 对应
  const ctx = prepare({ calendar: CAL.filter((d) => d <= BASE), ...market(), erpRows: erpRows(BASE) })
  assert.equal(col(base, 'bF2'), bF2Of(erpAt(ctx.erp, '2026-11-27').z))
  assert.equal(rec.execution.state.shadow, ctx.position.at(-1))
  const frozen = runShadow(ctx.gold, ctx.dead, ctx.bull, undefined, { frozen: true })
  assert.equal(col(base, 'shadow'), frozen.position.at(-1))
  close(col(base, 'wHsF2'), (1 - col(base, 'bF2')) * col(base, 'shadow'))
  assert.equal(col(base, 'wLvMix'), 0.5)
  assert.equal(col(base, 'wHsMix'), 0.5 * col(base, 'shadow'))
  // 同一天再跑：不变
  const again = run(rec, BASE)
  assert.deepEqual(again.added, [])
  assert.deepEqual(again.record.days, rec.days)
  // 基点之前的运行什么都不写
  assert.equal(run(null, '2026-11-27').record.days.length, 0)
})

test('buildRecord：逐日追加、息差没更新时当晚等待、漏记、净值与成本', () => {
  const r0 = run(null, BASE).record
  // 12-01 当晚息差已更新 → 写入
  const r1 = run(r0, '2026-12-01')
  assert.deepEqual(r1.added, ['2026-12-01'])
  const [b0, d1] = r1.record.days
  assert.equal(col(d1, 'bF2'), bF2Of(col(b0, 'z'))) // b 由前一行写下的 z 决定
  assert.equal(col(d1, 'erpDate'), '2026-12-01')
  // 净值：基点建仓成本 + 第一天收益 + 第一天调仓成本
  const w = (r) => [col(r, 'wLvF2'), col(r, 'wHsF2')]
  const [a, h] = w(b0), [a2, h2] = w(d1)
  const rl = col(d1, 'h20269') / col(b0, 'h20269') - 1, rh = col(d1, 'h00300') / col(b0, 'h00300') - 1
  const expect = (1 - COST * (a + h)) * (1 + a * (rl - FEE) + h * (rh - FEE) + (1 - a - h) * CASH) * (1 - COST * (Math.abs(a2 - a) + Math.abs(h2 - h)))
  close(r1.record.nav.LVF2[1], Math.round(expect * 1e8) / 1e8, 1e-9)
  close(r1.record.nav.HOLD300[1], Math.round((1 - COST) * (1 + rh - FEE) * 1e8) / 1e8, 1e-9)
  close(r1.record.nav.LV50CASH[1], Math.round((1 - COST * 0.5) * (1 + 0.5 * (rl - FEE) + 0.5 * CASH) * 1e8) / 1e8, 1e-9)
  assert.equal(r1.record.summary.tradingDays, 1)
  assert.equal(r1.record.summary.strategies.LVF2.annual, null) // 不足 20 个交易日
  assert.deepEqual(frozenViolations(r0, r1.record), [])

  // 12-02 当晚息差还停在 12-01 → 等；次日早上（today = 12-03，最近已收盘仍是 12-02）照写
  const wait = run(r1.record, '2026-12-02', { erpUntil: '2026-12-01' })
  assert.deepEqual(wait.added, [])
  assert.match(wait.deferred, /息差还没更新/)
  const r2 = run(r1.record, '2026-12-02', { today: '2026-12-03', erpUntil: '2026-12-01' })
  assert.deepEqual(r2.added, ['2026-12-02'])
  assert.equal(col(r2.record.days.at(-1), 'erpDate'), '2026-12-01')
  assert.deepEqual(col(r2.record.days.at(-1), 'flags'), [])

  // 12-03 没写上，12-04 收盘后才跑 → 12-03 漏记，12-04 照常
  const r4 = run(r2.record, '2026-12-04')
  assert.deepEqual(r4.newlyMissing, ['2026-12-03'])
  assert.deepEqual(r4.record.missing, ['2026-12-03'])
  assert.deepEqual(r4.added, ['2026-12-04'])
  assert.deepEqual(spansOf(r4.record.days, r4.record.missing), [0, 1, 1, 2])
  assert.equal(r4.record.summary.tradingDays, 4)
  // 漏记日：仓位沿用 12-02，收益按 12-02 → 12-04 两端收盘、年费与现金按 2 天
  const [p, q] = r4.record.days.slice(-2)
  const [pa, ph] = w(p), [qa, qh] = w(q)
  const rl2 = col(q, 'h20269') / col(p, 'h20269') - 1, rh2 = col(q, 'h00300') / col(p, 'h00300') - 1
  const navs = r4.record.nav.LVF2
  const step = (1 + pa * (rl2 - 2 * FEE) + ph * (rh2 - 2 * FEE) + (1 - pa - ph) * 2 * CASH) * (1 - COST * (Math.abs(qa - pa) + Math.abs(qh - ph)))
  close(navs[3] / navs[2], step, 2e-8)
  assert.deepEqual(frozenViolations(r2.record, r4.record), [])
  // 12-04 的 b 由 12-02 写下的 z 决定（12-03 没写）
  assert.equal(col(q, 'bF2'), bF2Of(col(p, 'z')))
})

test('buildRecord：息差过期 → 记 erpStale，下一天 C1 的 b 沿用', () => {
  // ERP 在基点前小幅波动、最后几行取中间值（z ≈ 0 → b = 0.5），之后停更；12-10 才补到 12-01 一行，且数值极高（z ≥ 1）
  const quiet = (until) => ERP_DATES.filter((d) => d <= until).map((d, i) => [d, d > BASE ? 9 : d >= '2026-11-20' ? 5.005 : 5 + 0.01 * (i % 2), 0])
  let rec = run(null, BASE, { erp: quiet(BASE) }).record
  for (const d of weekdays('2026-12-01', '2026-12-09')) rec = run(rec, d, { erp: quiet(BASE), today: '2026-12-31' }).record // 次日早上补跑（当晚会等息差）
  assert.deepEqual(rec.missing, [])
  const at = (r, d) => r.days.find((x) => x[0] === d)
  assert.deepEqual(col(at(rec, '2026-12-07'), 'flags'), [])
  assert.deepEqual(col(at(rec, '2026-12-08'), 'flags'), ['erpStale']) // 11-30 之后已隔 6 个交易日
  rec = run(rec, '2026-12-10', { erp: quiet('2026-12-01'), today: '2026-12-31' }).record
  const d10 = at(rec, '2026-12-10')
  assert.equal(col(d10, 'erpDate'), '2026-12-01')
  assert.deepEqual(col(d10, 'flags'), ['erpStale']) // 12-01 之后隔 7 个交易日
  assert.ok(col(d10, 'z') >= 1)
  assert.equal(col(d10, 'bF2'), 0.5)
  assert.equal(rec.state.bF2Next, 0.5) // 过期 → 沿用，不按 z ≥ 1 调到 0.7
  // 下一天息差恢复正常：b 按 12-11 写下的 z 决定
  rec = run(rec, '2026-12-11', { erp: quiet('2026-12-11'), today: '2026-12-31' }).record
  assert.deepEqual(col(at(rec, '2026-12-11'), 'flags'), [])
  assert.equal(col(at(rec, '2026-12-11'), 'bF2'), 0.5)
  assert.equal(rec.state.bF2Next, bF2Of(col(at(rec, '2026-12-11'), 'z')))
  assert.equal(rec.state.bF2Next, 0.7)
})

test('buildRecord：官网重取收盘与已记值不符 → 报告但不改冻结值', () => {
  const r1 = run(run(null, BASE).record, '2026-12-01').record
  const bumped = market({ hsBump: new Map([['2026-12-01', 5]]) })
  const r2 = run(r1, '2026-12-02', { mkt: bumped })
  assert.ok(r2.conflicts.some((c) => c.startsWith('2026-12-01 h00300')))
  assert.deepEqual(r2.record.days.slice(0, 2), r1.days)
  assert.deepEqual(frozenViolations(r1, r2.record), [])
})

test('frozenViolations：改写已写内容、删漏记日、补录、改表头都算违规', () => {
  let rec = run(null, BASE).record
  rec = run(rec, '2026-12-01').record
  rec = run(rec, '2026-12-03').record // 12-02 漏记
  assert.deepEqual(rec.missing, ['2026-12-02'])
  const t = structuredClone(rec)
  t.days[1][1] = 1 // 改收盘
  t.days[1][9] = 1 - t.days[1][9] // 改 T
  t.missing = []
  assert.deepEqual(frozenViolations(rec, t), ['行 2026-12-01', '漏记日 2026-12-02'])
  const back = structuredClone(rec)
  back.missing = []
  back.days.splice(2, 0, [...rec.days[1]].map((x, i) => (i === 0 ? '2026-12-02' : x)))
  assert.deepEqual(frozenViolations(rec, back), ['漏记日 2026-12-02', '补录 2026-12-02'])
  const head = structuredClone(rec)
  head.basePoint = '2026-12-01'
  assert.deepEqual(frozenViolations(rec, head), ['表头 basePoint'])
  const z = structuredClone(rec)
  z.days[0][5] += 0.01 // 改 z
  assert.deepEqual(frozenViolations(rec, z), [`行 ${BASE}`])
})

test('derive：同平均暴露静态不计成本、平均仓位按交易日加权、沪深 300 回撤 ≥ 20% 标记、年化满 20 个交易日才给', () => {
  const dates = [BASE, ...weekdays('2026-12-01', '2026-12-31')]
  const row = (d, i, hs, shadow) => [d, hs, 100 + i, '2026-11-30', 5, 0, 1, 0, 0, shadow, 0.5, 0.5, 0.5 * shadow, 0.5, 0.5 * shadow, i ? [] : ['base']]
  // 沪深 300 一路跌 2% / 天
  const days = dates.map((d, i) => row(d, i, 1000 * 0.98 ** i, i % 2))
  const r = derive({ days, missing: [] })
  const s = r.summary
  assert.equal(s.tradingDays, dates.length - 1)
  assert.ok(s.strategies.LVF2.annual !== null)
  assert.equal(s.hs300Drawdown20, true)
  assert.equal(s.months, 1)
  assert.equal(s.through, '2026-12-31')
  let hsSum = 0
  for (let j = 0; j < days.length - 1; j++) hsSum += 0.5 * (j % 2)
  close(s.strategies.LVF2.avgHs, Math.round(hsSum / (days.length - 1) * 1e8) / 1e8, 1e-9)
  assert.equal(s.strategies.STATIC_LVF2.avgLv, 0.5)
  assert.equal(s.strategies.HOLD300.avgHs, 1)
  // 静态：恒定 wLV = 0.5，沪深 300 0.25，无成本
  let v = 1
  for (let j = 1; j < days.length; j++) {
    const rl = days[j][2] / days[j - 1][2] - 1, rh = days[j][1] / days[j - 1][1] - 1
    v *= 1 + 0.5 * (rl - FEE) + s.strategies.STATIC_LVF2.avgHs * (rh - FEE) + (1 - 0.5 - s.strategies.STATIC_LVF2.avgHs) * CASH
  }
  close(s.strategies.STATIC_LVF2.total, v - 1, 1e-7)
  assert.ok(s.strategies.HOLD300.maxDrawdown < -0.2)
  // 不足 20 个交易日
  assert.equal(derive({ days: days.slice(0, 20), missing: [] }).summary.strategies.LVF2.annual, null)
  assert.ok(derive({ days: days.slice(0, 21), missing: [] }).summary.strategies.LVF2.annual !== null)
  // 状态：最后一行持有且死叉 → 挂起卖出，下一交易日沪深 300 腿为 0
  const last = [...days.at(-1)]
  last[9] = 1; last[8] = 1
  const st = derive({ days: [...days.slice(0, -1), last], missing: [] }).state
  assert.equal(st.pending, 'sell')
  assert.deepEqual(st.weightsNext.LVF2, { lv: 0.5, hs: 0 })
})

test('parseCsindex：丢掉 startDate 补行、周末行与缺收盘，指数代码不符抛错', () => {
  const body = { code: '200', data: [
    { tradeDate: '20261128', indexCode: 'H20269', close: 1 }, // 周六
    { tradeDate: '20261127', indexCode: 'H20269', close: 9 }, // startDate 补行
    { tradeDate: '20261130', indexCode: 'H20269', close: 25042.02 },
    { tradeDate: '20261201', indexCode: 'H20269', close: null },
  ] }
  assert.deepEqual([...parseCsindex(body, 'H20269', '2026-11-27')], [['2026-11-30', 25042.02]])
  assert.throws(() => parseCsindex(body, 'H00300', '2026-11-27'), /不符/)
  assert.throws(() => parseCsindex({ code: '500', data: null }, 'H00300', '2026-11-27'), /返回异常/)
})

test('L-154：死叉日保持仓位，次日才卖出，连续反向信号也不提前成交', () => {
  const { position, pending } = runShadow([1, 0, 0, 1, 0, 0], [0, 0, 1, 0, 1, 0], Array(6).fill(true), 0)
  assert.deepEqual(position, [0, 1, 1, 0, 1, 0])
  assert.deepEqual(pending, ['buy', null, 'sell', 'buy', 'sell', null])
})

test('L-154：目标各半不变也要按实际漂移扣费，冻结 L-110 保持原结果', () => {
  const rows = [['a', 100, 100], ['b', 90, 110]]
  const gross = 1 - FEE
  const fixed = (1 - COST) * gross
  const half = () => [0.5, 0.5]
  close(ledger(rows, [0, 1], half, { frozen: true })[1], fixed)
  close(ledger(rows, [0, 1], half)[1], fixed * (1 - COST * 0.1 / gross))
  close(ledger(rows, [0, 1], () => [0, 1])[1], (1 - COST) * (0.9 - FEE))
})
