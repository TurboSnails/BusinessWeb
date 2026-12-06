import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  COST, FINAL_JUDGE, FIRST_JUDGE, SECTORS, SEC_COST, SINCE, START_READING, addMonth, buildRecord, frozenViolations, judge,
  lastByMonth, netGain, runPortfolio, selectAt, sleeveSeries, sleeveStep, summarize, targets,
} from './lib/l077k2-forward.mjs'

const research = p => JSON.parse(readFileSync(new URL(`../docs/research/l077k2-forward-2026-12-06/${p}`, import.meta.url), 'utf8'))
// 冻结输入：9 只板块 ETF、SPY、BIL、DBMF、KMLM 的月末复权收盘（2026-11 为止，与 L-138 同一份）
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

test('12−1 动量入选：冻结价格上与口径核对（overlap.json）的起点前读数相同；同值按代码序', () => {
  const last = Object.fromEntries(Object.entries(closesUntil('2026-11-30')).map(([k, v]) => [k, lastByMonth(v)]))
  const price = (s, m) => last[s].get(m)?.[1] ?? null
  const latest = research('overlap.json').startState.picks
  for (const [m, picks] of Object.entries(latest)) assert.deepEqual(selectAt(price, m).picks, picks)
  // 动量 = P(m−1) / P(m−12) − 1，不用 m 月本身的价格
  const sel = selectAt(price, '2026-11')
  assert.ok(Math.abs(sel.mom.XLE - (price('XLE', '2026-10') / price('XLE', '2025-11') - 1)) < 1e-15)
  assert.equal(selectAt(price, '1999-11'), null) // 1998-11 没有价格
  // 并列：全部相同时按代码序取 XLB、XLE、XLF
  assert.deepEqual(selectAt(() => 1, '2020-01').picks, ['XLB', 'XLE', 'XLF'])
})

test('目标权重：管理期货 min(15%, 1 − w)，其余现金；B 是 SPY w；不借钱', () => {
  assert.deepEqual(targets(1).K2, { sec: 1, eq: 0, mf: 0, cash: 0 })
  assert.deepEqual(targets(0.85).K2, { sec: 0.85, eq: 0, mf: 0.15, cash: 0 })
  assert.deepEqual(targets(0.7).K2, { sec: 0.7, eq: 0, mf: 0.15, cash: 0.15 })
  assert.deepEqual(targets(0.3).K2, { sec: 0.3, eq: 0, mf: 0.15, cash: 0.55 })
  assert.deepEqual(targets(0.5).K1, { sec: 0.5, eq: 0, mf: 0, cash: 0.5 })
  assert.deepEqual(targets(0.5).B, { sec: 0, eq: 0.5, mf: 0, cash: 0.5 })
  for (const w of [1, 0.85, 0.7, 0.5, 0.3]) {
    for (const id of ['K2', 'K1', 'B']) {
      const t = targets(w)[id]
      assert.ok(Math.abs(t.sec + t.eq + t.mf + t.cash - 1) < 1e-12)
      assert.ok(t.cash >= 0)
    }
  }
  assert.equal(addMonth(START_READING, 1), SINCE)
})

test('板块部分：首月换手 0；三只全换约 2；成本 0.05% × 换手', () => {
  const ret = Object.fromEntries(SECTORS.map((s, i) => [s, 0.01 * (i - 4)]))
  const a = sleeveStep(['XLB', 'XLE', 'XLF'], ret, null)
  assert.equal(a.turnover, 0)
  assert.ok(Math.abs(a.gross - (ret.XLB + ret.XLE + ret.XLF) / 3) < 1e-15)
  const b = sleeveStep(['XLV', 'XLU', 'XLY'], ret, a.drift)
  assert.ok(Math.abs(b.turnover - 2) < 1e-12)
  assert.ok(Math.abs(b.net - (b.gross - SEC_COST * b.turnover)) < 1e-15)
  const nets = sleeveSeries([{ picks: ['XLB', 'XLE', 'XLF'], ret }, { picks: ['XLV', 'XLU', 'XLY'], ret }])
  assert.ok(Math.abs(nets[1] - b.net) < 1e-15)
})

test('历史回放（2020-12 起点）：月收益、换手与成本按 L-077 组合层口径', () => {
  const rec = buildRecord({ previous: null, closes: closesUntil('2026-11-30'), liveRows: official('2020-01', '2026-11', 'lean-defense'), generatedAt: '2026-12-06T00:00:00Z', startReading: '2020-12' })
  assert.equal(rec.readings[0].m, '2020-12')
  assert.equal(rec.readings[0].phase, 'start')
  assert.equal(rec.readings.at(-1).m, '2026-10') // 2026-11 还没有更晚月份的收盘
  assert.equal(rec.months[0].t, '2021-01')
  assert.equal(rec.months.at(-1).t, '2026-10')
  assert.deepEqual(rec.months[0].turnover, { K2: 0, K1: 0, B: 0 })
  assert.equal(rec.months[0].secTurnover, 0)
  rec.months.forEach(r => assert.deepEqual(r.weights.K2, { sec: 0.5, eq: 0, mf: 0.15, cash: 0.35 }))
  const [m0, m1] = rec.months
  const nets = runPortfolio([{ weights: m0.weights.K2, sleeve: m0.sleeve }, { weights: m1.weights.K2, sleeve: m1.sleeve }])
  assert.ok(Math.abs(nets[1] - m1.net.K2) < 1e-6)
  const gross = ['sec', 'eq', 'mf', 'cash'].reduce((s, k) => s + m1.weights.B[k] * m1.sleeve[k], 0)
  assert.ok(Math.abs(m1.net.B - (gross - COST * m1.turnover.B)) < 1e-6)
  assert.equal(m1.net.H, m1.sleeve.eq)
  assert.equal(m1.sleeve.mf, Math.round(((m1.funds.dbmf + m1.funds.kmlm) / 2) * 1e6) / 1e6)
  const secNets = sleeveSeries(rec.months.slice(0, 2).map(r => ({ picks: r.picks, ret: r.etf })))
  assert.ok(Math.abs(secNets[1] - m1.sleeve.sec) < 1e-6)
  assert.deepEqual(m1.picks, rec.readings[1].picks)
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
  tampered.readings[0].picks = ['XLB', 'XLE', 'XLF']
  tampered.months[0].net.K2 = 1
  tampered.months.splice(1, 1)
  assert.deepEqual(frozenViolations(second, tampered), [
    `读数 ${second.readings[0].m}`, `月度收益 ${second.months[0].t}`, `月度收益 ${second.months[1].t} 被删除`,
  ])
})

test('冻结时的 Python / JavaScript 核对通过', () => {
  const c = research('check-formula.json')
  assert.equal(c.ok, true)
  assert.deepEqual(c.select.pickMismatch, [])
  assert.ok(c.portfolio.replay.K2.maxAbsDiff < 1e-12)
})

// 判定：合成月度行
function row(t, { k2 = 0.01, b = 0.008, h = 0.01 } = {}) {
  return { t, w: 0.7, sleeve: { sec: k2, eq: h, mf: 0, cash: 0.003 }, net: { K2: k2, K1: k2, B: b, H: h } }
}
const monthsFrom = (n, fn) => Array.from({ length: n }, (_, i) => fn(addMonth(SINCE, i), i))

test('判定：净得分 = 年化多出 − 回撤多出；确认 / 不成立 / 不确定 → 60 个月部分成立', () => {
  assert.ok(Math.abs(netGain(0.10, -0.2, 0.12, -0.5) - (-0.02 + 0.3)) < 1e-15)
  // SPY 第 10–12 个月跌 30%，K2 只跌 9%、现行跌 12%，其余月份 K2 比 SPY 少一点
  const crash = i => (i >= 10 && i < 13)
  const good = monthsFrom(FIRST_JUDGE, (t, i) => row(t, crash(i) ? { k2: -0.03, b: -0.042, h: -0.112 } : { k2: 0.012, b: 0.011, h: 0.013 }))
  assert.equal(summarize(good.slice(0, FIRST_JUDGE - 1)).judgement.verdict, 'accumulating')
  const g = judge(good)
  assert.deepEqual([g.P1, g.P2, g.S1, g.verdict], [true, true, true, 'confirmed'])
  assert.equal(summarize(good).judgement.first.through, addMonth(SINCE, FIRST_JUDGE - 1))
  // 一路上涨、K2 每年比 SPY 少约 3 个百分点 → 不成立（护栏 2 倍）
  const bull = monthsFrom(FIRST_JUDGE, (t, i) => row(t, { k2: i % 6 ? 0.009 : -0.004, b: i % 6 ? 0.008 : -0.003, h: i % 6 ? 0.0115 : -0.004 }))
  const v = judge(bull)
  assert.ok(v.dCagrH < -0.02)
  assert.equal(v.verdict, 'rejected')
  // K2 与 SPY 完全相同、比现行好：P1 净得分 0 不过 → 不确定；60 个月仍如此 → 部分成立
  const same = monthsFrom(FINAL_JUDGE + 3, (t, i) => row(t, { k2: i % 4 ? 0.01 : -0.01, b: i % 4 ? 0.008 : -0.008, h: i % 4 ? 0.01 : -0.01 }))
  const u = judge(same.slice(0, FIRST_JUDGE))
  assert.deepEqual([u.P1, u.P2, u.S1, u.verdict], [false, true, true, 'uncertain'])
  assert.equal(summarize(same.slice(0, FIRST_JUDGE)).judgement.verdict, 'uncertain')
  const s = summarize(same)
  assert.equal(s.judgement.verdict, 'partial')
  assert.equal(s.judgement.final.through, addMonth(SINCE, FINAL_JUDGE - 1))
})

test('初始数据文件只有元数据与空记录（没有任何前推读数）', () => {
  const data = JSON.parse(readFileSync(new URL('../public/data/l077k2-forward/l141.json', import.meta.url), 'utf8'))
  assert.equal(data.ledger, 'L-141')
  assert.equal(data.since, SINCE)
  assert.equal(data.startReading, START_READING)
  assert.deepEqual(data.readings, [])
  assert.deepEqual(data.months, [])
  assert.equal(data.latest, null)
  assert.equal(data.summary.judgement.verdict, 'accumulating')
})
