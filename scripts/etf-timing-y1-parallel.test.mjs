// L-123 并行记录（朋友规则 Y1）：逐日倍数与统一记账一致、L 与影子引擎一致、基线不记收益、只追加不回改、起点之前不写、缺口补记、汇总、接线
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ratioTiming, frozenTimingGold as timingGold } from './research/etf-strategy-oos/strategies.mjs'
import { bullFromTiming, equityFromSignals, kd10Signals } from './research/etf-strategy-oos/kd10.mjs'
import {
  Y1_BACKFILL_DAYS, Y1_FORWARD_FROM, Y1_START, buildY1Record, lCheck, readY1Records, recordY1, y1DatesToRecord, y1Entry, y1Status,
} from './research/etf-strategy-oos/y1-parallel.mjs'

// ---------------------------------------------------------------- 造数：确定性的随机游走开高低收（工作日日历）
function calendar(n, last) {
  const out = []
  for (let t = Date.parse(`${last}T00:00:00Z`); out.length < n; t -= 86_400_000) { const wd = new Date(t).getUTCDay(); if (wd !== 0 && wd !== 6) out.unshift(new Date(t).toISOString().slice(0, 10)) }
  return out
}
function walk(dates, seed, vol = 0.02) {
  let s = seed >>> 0, px = 1
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32 - 0.5 }
  return dates.map((date) => {
    const open = px * (1 + rnd() * vol), close = open * (1 + rnd() * vol * 2)
    px = close
    return { date, open, close, high: Math.max(open, close) * (1 + Math.abs(rnd()) * vol), low: Math.min(open, close) * (1 - Math.abs(rnd()) * vol) }
  })
}
const DATES = calendar(420, '2027-03-31')
const CYB = walk(DATES, 101), HS = walk(DATES, 202), DIV = walk(DATES, 303, 0.01)
const T_CYB = ratioTiming(CYB, DIV), T_HS = ratioTiming(HS, DIV)
const BULL = bullFromTiming(T_CYB)
const TRADING = [...T_CYB.keys()]
const START_I = DATES.indexOf(Y1_START)

/** 找一条在起点之后覆盖三种成交与两种买入原因的样本 */
function findSeed() {
  for (let seed = 1; seed < 400; seed++) {
    const bars = walk(DATES, seed)
    const seen = new Set()
    for (const d of DATES.slice(START_I + 1)) { const e = y1Entry({ code: 'T', bars, bullCyb: BULL, timingHs: T_HS, date: d }); seen.add(e.y1.fill); if (e.y1.signal) seen.add(e.y1.signal.reason) }
    if (['buy-open', 'sell-close', 'sell-open', '金叉', '站上10日线'].every((x) => seen.has(x))) return seed
  }
  throw new Error('没有找到覆盖三种成交的样本')
}
const SEED = findSeed()
const BARS = walk(DATES, SEED)

test('逐日倍数：Y1 连乘 = 统一记账净值，L 连乘 = timingGold 净值；持仓、成交与信号与引擎一致', () => {
  const k = kd10Signals(BARS, BULL), eqY = equityFromSignals(BARS, k.signals).eq, g = timingGold(BARS, T_HS)
  const byDate = new Map(k.signals.map((s) => [s.date, s]))
  let ry = 1, rl = 1, rh = 1
  for (let i = START_I + 1; i < DATES.length; i++) {
    const e = y1Entry({ code: 'T', bars: BARS, bullCyb: BULL, timingHs: T_HS, date: DATES[i] })
    assert.equal(e.prevDate, DATES[i - 1])
    ry *= e.y1.r; rl *= e.l.r; rh *= e.hold
    assert.ok(Math.abs(ry / (eqY[i] / eqY[START_I]) - 1) < 1e-7, `Y1 ${DATES[i]}`)
    assert.ok(Math.abs(rl / (g.eq[i] / g.eq[START_I]) - 1) < 1e-7, `L ${DATES[i]}`)
    assert.ok(Math.abs(rh / (BARS[i].close / BARS[START_I].close) - 1) < 1e-7)
    assert.equal(e.l.held, g.pos[i] === 1)
    // 今天的成交 = 全历史信号里落在今天的那一笔
    const s = byDate.get(DATES[i])
    assert.equal(e.y1.fill, !s ? null : s.side === 'buy' ? 'buy-open' : s.signalDate < s.date ? 'sell-open' : 'sell-close')
    // 今天的买入信号 / T+1 卖出：下一根第一笔就是它（开盘成交）
    if (e.y1.signal?.at === 'next-open' && i + 1 < DATES.length) {
      const n = byDate.get(DATES[i + 1])
      assert.deepEqual([n.side, n.signalDate, n.reason, n.price], [e.y1.signal.side, DATES[i], e.y1.signal.reason, BARS[i + 1].open])
    }
    if (e.y1.signal?.at === 'close') assert.equal(e.y1.fill, 'sell-close')
    if (e.y1.fill === 'buy-open' || e.y1.fill === 'sell-open') assert.equal(e.y1.heldPrev, e.y1.fill === 'sell-open')
  }
})

test('基线：只记状态与信号，净值倍数留空；行情不到这一天返回 null', () => {
  const e = y1Entry({ code: 'T', bars: BARS, bullCyb: BULL, timingHs: T_HS, date: Y1_START, baseline: true })
  assert.equal(e.y1.r, null); assert.equal(e.l.r, null); assert.equal(e.hold, null)
  assert.equal(typeof e.y1.held, 'boolean')
  assert.equal(y1Entry({ code: 'T', bars: BARS.slice(0, -1), bullCyb: BULL, timingHs: T_HS, date: DATES.at(-1) }), null)
})

test('L 核对：与影子快照的 hs.holding 逐只比，不一致的列出', () => {
  const items = [{ code: 'A', l: { held: true } }, { code: 'B', l: { held: false } }, { code: 'C', l: { held: true } }]
  assert.deepEqual(lCheck(items, { items: [{ code: 'A', hs: { holding: true } }, { code: 'B', hs: { holding: true } }] }), { compared: 2, mismatched: ['B'], snapshot: true })
  assert.deepEqual(lCheck(items, null), { compared: 0, mismatched: [], snapshot: false })
})

// ---------------------------------------------------------------- 写文件：起点、只追加、补记
const universe = [{ code: 'AAA', name: '甲ETF' }, { code: 'BBB', name: '乙ETF' }, { code: 'CCC', name: '丙ETF' }]
const SRC = { AAA: BARS, BBB: walk(DATES, SEED + 1), CCC: walk(DATES, SEED + 2) }
const keptUpTo = (asOf, codes = ['AAA', 'BBB', 'CCC']) => new Map(codes.map((c) => [c, { bars: SRC[c].filter((x) => x.date <= asOf), src: 'tencent' }]))
const timingUpTo = (m, asOf) => new Map([...m].filter(([d]) => d <= asOf))
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'y1-parallel-')); return { dir: path.join(d, 'y1'), shadowDir: d } }
const run = (asOf, opts = {}) => recordY1({ asOf, universe, kept: keptUpTo(asOf, opts.codes), timingCyb: timingUpTo(T_CYB, asOf), timingHs: timingUpTo(T_HS, asOf), ...opts })

test('起点之前：只报「未开始」，不建目录、不写文件', () => {
  const { dir, shadowDir } = tmp()
  const out = run(DATES[START_I - 1], { dir, shadowDir })
  assert.deepEqual(out, { status: 'not-started', startsOn: Y1_START, wrote: [] })
  assert.equal(fs.existsSync(dir), false)
  assert.equal(y1Status(readY1Records(dir)).status, 'not-started')
})

test('第一条记录是 2026-11-30 基线（不记收益），之后逐日记；更早的交易日不写', () => {
  const { dir, shadowDir } = tmp()
  const asOf = DATES[START_I + 2]
  // 影子快照（L 核对用）：AAA 记对、BBB 故意记错
  const g = (c) => timingGold(SRC[c].filter((x) => x.date <= DATES[START_I + 1]), T_HS).pos.at(-1) === 1
  fs.writeFileSync(`${shadowDir}/${DATES[START_I + 1]}.json`, JSON.stringify({ items: [{ code: 'AAA', hs: { holding: g('AAA') } }, { code: 'BBB', hs: { holding: !g('BBB') } }] }))
  const out = run(asOf, { dir, shadowDir })
  assert.deepEqual(out.wrote.map((w) => [w.asOf, w.baseline, w.backfilled]), [[Y1_START, true, true], [DATES[START_I + 1], false, true], [asOf, false, false]])
  const recs = readY1Records(dir)
  assert.equal(recs[0].asOf, '2026-11-30')
  assert.equal(recs[0].baseline, true)
  assert.ok(recs[0].items.every((x) => x.y1.r === null && x.l.r === null && x.hold === null))
  assert.ok(recs[1].items.every((x) => x.y1.r > 0 && x.l.r > 0 && x.hold > 0))
  assert.equal(recs[1].forwardFrom, Y1_FORWARD_FROM)
  assert.deepEqual(recs[1].items.map((x) => [x.code, x.name]), [['AAA', '甲ETF'], ['BBB', '乙ETF'], ['CCC', '丙ETF']])
  assert.deepEqual(recs[1].lCheck, { compared: 2, mismatched: ['BBB'], snapshot: true })
  assert.equal(recs[0].lCheck.snapshot, false)
  assert.equal(typeof recs[1].timing.cybBull, 'boolean')
})

test('只追加：缺的 ETF 下次补进同一天的文件，已有条目逐字不变；已完整的文件不再改', () => {
  const { dir, shadowDir } = tmp()
  const d1 = DATES[START_I + 1], d2 = DATES[START_I + 2]
  run(d1, { dir, shadowDir, codes: ['AAA', 'CCC'], now: '2026-12-01T08:00:00.000Z' })
  const first = JSON.parse(fs.readFileSync(`${dir}/${d1}.json`, 'utf8'))
  assert.deepEqual(first.missing, ['BBB'])
  const out = run(d2, { dir, shadowDir, now: '2026-12-02T08:00:00.000Z' })
  assert.deepEqual(out.wrote.map((w) => [w.asOf, w.items, w.missing]), [[Y1_START, 3, 0], [d1, 3, 0], [d2, 3, 0]])
  const merged = JSON.parse(fs.readFileSync(`${dir}/${d1}.json`, 'utf8'))
  for (const it of first.items) assert.deepEqual(merged.items.find((x) => x.code === it.code), it)
  assert.deepEqual(merged.items.map((x) => x.code), ['AAA', 'BBB', 'CCC']) // 按名单顺序
  assert.equal(merged.items.find((x) => x.code === 'BBB').run, 1)
  assert.equal(merged.generatedAt, '2026-12-01T08:00:00.000Z')
  assert.deepEqual(merged.timing, first.timing)
  assert.deepEqual(merged.runs.map((r) => [r.runAsOf, r.added]), [[d1, 2], [d2, 1]])
  const bytes = [Y1_START, d1, d2].map((d) => fs.readFileSync(`${dir}/${d}.json`, 'utf8'))
  assert.deepEqual(run(d2, { dir, shadowDir, now: '2026-12-03T08:00:00.000Z' }).wrote, [])
  assert.deepEqual([Y1_START, d1, d2].map((d) => fs.readFileSync(`${dir}/${d}.json`, 'utf8')), bytes)
})

test('补记只看最近若干个交易日；buildY1Record 没有可加的条目返回 null', () => {
  const asOf = DATES.at(-1)
  const dates = y1DatesToRecord({ tradingDates: TRADING, asOf, existing: new Map() })
  assert.equal(dates.length, Y1_BACKFILL_DAYS)
  assert.equal(dates.at(-1), asOf)
  assert.equal(y1DatesToRecord({ tradingDates: TRADING, asOf, existing: new Map([[asOf, { missing: [] }]]) }).includes(asOf), false)
  assert.equal(y1DatesToRecord({ tradingDates: TRADING, asOf, existing: new Map([[asOf, { missing: ['X'] }]]) }).includes(asOf), true)
  const d = DATES[START_I + 1]
  const args = { date: d, runAsOf: d, universe, kept: keptUpTo(d), timingCyb: T_CYB, timingHs: T_HS, tradingDates: TRADING, now: 't0' }
  const rec = buildY1Record(args)
  assert.equal(rec.items.length, 3)
  assert.equal(buildY1Record({ ...args, prev: rec, now: 't1' }), null)
})

test('汇总：未开始 / 基线只有状态 / 之后的累计收益与回撤中位数；信号标出与 L 是否相同，只作描述', () => {
  assert.equal(y1Status([]).status, 'not-started')
  assert.equal(y1Status([]).startsOn, '2026-11-30')
  const it = (code, y1, l, extra = {}) => ({ code, name: code + '名', y1: { held: false, signal: null, r: null, ...y1 }, l: { held: false, signal: null, r: null, ...l }, hold: null, ...extra })
  const base = { asOf: '2026-11-30', baseline: true, missing: [], timing: { cybBull: true }, items: [it('A', { held: true }, {}), it('B', {}, { held: true })] }
  const s0 = y1Status([base])
  assert.equal(s0.status, 'running')
  assert.equal(s0.days, 0)
  assert.equal(s0.forward, null)
  assert.deepEqual([s0.latest.y1Holding, s0.latest.lHolding, s0.latest.both, s0.latest.onlyY1, s0.latest.onlyL], [1, 1, 0, 1, 1])
  const d1 = { asOf: '2026-12-01', baseline: false, missing: ['C'], timing: { cybBull: false }, items: [
    it('A', { held: true, r: 1.1, signal: { side: 'buy', reason: '站上10日线', at: 'next-open' } }, { r: 1, signal: { side: 'buy', at: 'next-open' } }, { hold: 1.2 }),
    it('B', { r: 1, signal: { side: 'buy', reason: '金叉', at: 'next-open' } }, { held: true, r: 0.9, signal: { side: 'sell', at: 'close' } }, { hold: 0.9 }),
  ] }
  const d2 = { ...d1, asOf: '2026-12-02', items: [it('A', { held: true, r: 0.5 }, { r: 1 }, { hold: 0.5 }), it('B', { r: 1 }, { r: 1 }, { hold: 1 })] }
  const s1 = y1Status([base, d1])
  assert.deepEqual(s1.latest.signals, [
    { code: 'A', name: 'A名', side: 'buy', reason: '站上10日线', at: 'next-open', lSame: true },
    { code: 'B', name: 'B名', side: 'buy', reason: '金叉', at: 'next-open', lSame: false },
  ])
  assert.deepEqual(s1.latest.lOnly, [{ code: 'B', name: 'B名', side: 'sell', at: 'close' }])
  assert.equal(s1.incompleteDays, 1)
  const s2 = y1Status([base, d1, d2])
  assert.equal(s2.days, 2)
  assert.equal(s2.forward.firstAsOf, '2026-12-01')
  assert.equal(s2.forward.etfs, 2)
  // A：Y1 1.1 × 0.5 → −45%、回撤 −50%；L 0%；B：Y1 0%，L −10%
  assert.ok(Math.abs(s2.forward.median.y1.ret - (-45 + 0) / 2) < 1e-9)
  assert.ok(Math.abs(s2.forward.diffMedian.ret - (-45 + 10) / 2) < 1e-9)
  assert.equal(s2.forward.y1Higher, 1)
  assert.ok(!('verdict' in s2) && !('pass' in s2))
})

test('接线：shadow.mjs 在快照写完之后、publish 之前调用 recordY1，出错只告警；publish 写 y1Parallel；工作流提交整个影子目录', () => {
  const shadow = fs.readFileSync(new URL('./research/etf-strategy-oos/shadow.mjs', import.meta.url), 'utf8')
  const call = shadow.indexOf('recordY1({')
  assert.ok(call > shadow.indexOf('fs.writeFileSync(file, JSON.stringify(snap'))
  assert.ok(call < shadow.indexOf('console.log(publish())'))
  const line = shadow.split('\n').find((l) => l.includes('recordY1({'))
  assert.match(line, /^try \{.*\} catch \(e\) \{ console\.log\(`::warning::/)
  assert.match(line, /timingCyb: tCyb, timingHs: tHs/)
  assert.ok(shadow.indexOf('process.exitCode = snapshotExitCode(final)') > call)
  const pub = fs.readFileSync(new URL('./research/etf-strategy-oos/publish.mjs', import.meta.url), 'utf8')
  assert.match(pub, /y1Parallel: y1Parallel\(\)/)
  assert.match(pub, /try \{ return y1Status\(readY1Records\(\)\) \} catch/)
  const yml = fs.readFileSync(new URL('../.github/workflows/etf-timing-shadow.yml', import.meta.url), 'utf8')
  assert.match(yml, /git add data-raw\/etf-timing-shadow public\/data\/etf-timing\.json/)
})
