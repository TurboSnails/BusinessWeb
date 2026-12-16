// L-062 并行记录（空仓时改持 512890）：逐日倍数与引擎一致、只追加不回改、起始日之前不写、缺口补记、汇总
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { COST, macdCross, frozenTimingGold as timingGold } from './research/etf-strategy-oos/strategies.mjs'
import {
  BACKFILL_DAYS, LOWVOL_CODE, PARALLEL_START, buildRecord, datesToRecord, dayEntry, parallelStatus, readRecords, recordParallel,
} from './research/etf-strategy-oos/lowvol-parallel.mjs'

// ---------------------------------------------------------------- 造数：确定性的随机游走日线（工作日日历）
function calendar(n, last) {
  const out = []
  for (let t = Date.parse(`${last}T00:00:00Z`); out.length < n; t -= 86_400_000) { const wd = new Date(t).getUTCDay(); if (wd !== 0 && wd !== 6) out.unshift(new Date(t).toISOString().slice(0, 10)) }
  return out
}
function walk(dates, seed, vol = 0.02) {
  let s = seed >>> 0, px = 1
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32 - 0.5 }
  return dates.map((date) => { const open = px * (1 + rnd() * vol); const close = open * (1 + rnd() * vol * 2); px = close; return { date, open, close, high: Math.max(open, close), low: Math.min(open, close) } })
}
const DATES = calendar(420, '2027-03-31')
const LV = walk(DATES, 7, 0.01)
const bullAll = new Map(DATES.map((d) => [d, true]))
const FIRST_DAY = DATES.find((d) => d >= PARALLEL_START)

/** 测试自己的「份额账户」：逐笔成交换手，与被测代码的分情况公式互相独立 */
function unitsAccount(bars, lv, bull, from) {
  const { gold, dead } = macdCross(bars); const lvBy = new Map(lv.map((x) => [x.date, x]))
  let cash = 1, tu = 0, lu = 0, pend, buyIdx = -1, lastBull, started = false
  const eq = []
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i], l = lvBy.get(b.date)
    const t = bull.get(b.date); if (t !== undefined) lastBull = t
    const out = (v) => { if (started) lu = v * (1 - COST) / l.close; else cash = v }
    if (pend === 'buy') { let v = cash; if (lu) { v = lu * l.open * (1 - COST); lu = 0 } tu = v * (1 - COST) / b.open; cash = 0; buyIdx = i }
    else if (pend === 'sell') { const v = tu * b.open * (1 - COST); tu = 0; if (started) lu = v * (1 - COST) / l.open; else cash = v }
    pend = undefined
    if (i >= 120) {
      if (!tu && gold[i] && lastBull !== false) pend = 'buy'
      else if (tu && dead[i]) { if (buyIdx === i) pend = 'sell'; else { const v = tu * b.close * (1 - COST); tu = 0; out(v) } }
    }
    // 起点：from 的上一交易日收盘，不持有标的就建仓 512890
    if (!started && i + 1 < bars.length && bars[i + 1].date === from) { started = true; if (!tu) { lu = cash * (1 - COST) / l.close; cash = 0 } }
    eq.push(tu ? tu * b.close : lu ? lu * l.close : cash)
  }
  return eq
}

/** 找一条覆盖三种成交（次日开盘买、当日收盘卖、买入当日死叉次日开盘卖）的样本 */
function findSeed() {
  for (let seed = 1; seed < 400; seed++) {
    const bars = walk(DATES, seed)
    const fills = new Set()
    for (const d of DATES.filter((x) => x >= FIRST_DAY)) fills.add(dayEntry({ code: 'T', bars, lowvolBars: LV, bull: bullAll, date: d })?.fill)
    if (fills.has('buy-open') && fills.has('sell-close') && fills.has('sell-open')) return seed
  }
  throw new Error('没有找到覆盖三种成交的样本')
}
const SEED = findSeed()
const BARS = walk(DATES, SEED)

test('逐日倍数：原版与引擎净值一致，并行版与独立的份额账户一致（覆盖三种成交）', () => {
  const g = timingGold(BARS, bullAll), ref = unitsAccount(BARS, LV, bullAll, FIRST_DAY)
  const i0 = DATES.indexOf(FIRST_DAY) - 1
  let r0 = 1, rlv = 1
  const seen = new Set()
  for (let i = i0 + 1; i < DATES.length; i++) {
    const e = dayEntry({ code: 'T', bars: BARS, lowvolBars: LV, bull: bullAll, date: DATES[i], first: i === i0 + 1 })
    assert.equal(e.prevDate, DATES[i - 1])
    r0 *= e.r0; rlv *= e.rlv; seen.add(e.fill)
    assert.ok(Math.abs(r0 / (g.eq[i] / g.eq[i0]) - 1) < 1e-7, `原版 ${DATES[i]}`)
    assert.ok(Math.abs(rlv / (ref[i] / (ref[i0] / (g.pos[i0] ? 1 : 1 - COST))) - 1) < 1e-7, `并行版 ${DATES[i]}`)
    assert.equal(e.held, g.pos[i] === 1)
    assert.equal(e.heldPrev, g.pos[i - 1] === 1)
  }
  assert.ok(seen.has('buy-open') && seen.has('sell-close') && seen.has('sell-open'))
})

test('不持有标的的日子：原版倍数 1，并行版 = 512890 当日涨跌；持有的日子两者都 = 标的涨跌', () => {
  let flat = 0, held = 0
  for (let i = DATES.indexOf(FIRST_DAY) + 1; i < DATES.length; i++) {
    const e = dayEntry({ code: 'T', bars: BARS, lowvolBars: LV, bull: bullAll, date: DATES[i] })
    if (e.fill) continue
    if (!e.heldPrev) { flat++; assert.equal(e.r0, 1); assert.ok(Math.abs(e.rlv - LV[i].close / LV[i - 1].close) < 1e-9) }
    else { held++; assert.equal(e.r0, e.hold); assert.equal(e.rlv, e.hold) }
  }
  assert.ok(flat > 20 && held > 20)
})

test('第一天：上一交易日收盘不持有标的时，并行版多扣一次建仓成本；标的就是 512890 时并行版 = 一直持有', () => {
  const i = DATES.indexOf(FIRST_DAY)
  const never = new Map(DATES.map((d) => [d, false])) // 一直是熊市 → 从不开仓
  const a = dayEntry({ code: 'T', bars: BARS, lowvolBars: LV, bull: never, date: FIRST_DAY, first: true })
  const b = dayEntry({ code: 'T', bars: BARS, lowvolBars: LV, bull: never, date: FIRST_DAY, first: false })
  assert.ok(Math.abs(a.rlv / b.rlv - (1 - COST)) < 1e-9)
  assert.ok(Math.abs(b.rlv - LV[i].close / LV[i - 1].close) < 1e-9)
  const self = dayEntry({ code: LOWVOL_CODE, bars: LV, lowvolBars: LV, bull: bullAll, date: FIRST_DAY, first: true })
  assert.equal(self.rlv, self.hold)
})

test('行情不到这一天、或 512890 缺上一交易日：返回 null，不把别的日子记成这一天', () => {
  assert.equal(dayEntry({ code: 'T', bars: BARS.slice(0, -1), lowvolBars: LV, bull: bullAll, date: DATES.at(-1) }), null)
  assert.equal(dayEntry({ code: 'T', bars: BARS, lowvolBars: LV.filter((x) => x.date !== DATES.at(-2)), bull: bullAll, date: DATES.at(-1) }), null)
})

// ---------------------------------------------------------------- 写文件：起始日、只追加、补记
const universe = [{ code: 'AAA', name: 'a' }, { code: 'BBB', name: 'b' }, { code: LOWVOL_CODE, name: '红利低波ETF' }]
const keptUpTo = (asOf, codes = ['AAA', 'BBB', LOWVOL_CODE]) => {
  const src = { AAA: BARS, BBB: walk(DATES, SEED + 1), [LOWVOL_CODE]: LV }
  return new Map(codes.map((c) => [c, { bars: src[c].filter((x) => x.date <= asOf), src: 'tencent' }]))
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'lowvol-parallel-'))

test('起始日之前：只报「未开始」，不建目录、不写文件', () => {
  const dir = path.join(tmp(), 'lowvol')
  const before = DATES.filter((d) => d < PARALLEL_START).at(-1)
  const out = recordParallel({ asOf: before, universe, kept: keptUpTo(before), bull: bullAll, dir })
  assert.deepEqual(out, { status: 'not-started', startsOn: PARALLEL_START, wrote: [] })
  assert.equal(fs.existsSync(dir), false)
  assert.equal(parallelStatus(readRecords(dir)).status, 'not-started')
})

test('第一条记录落在起始日当天，不早于 2026-12-01；之前的交易日不补', () => {
  const dir = path.join(tmp(), 'lowvol')
  const asOf = DATES[DATES.indexOf(FIRST_DAY) + 2]
  const out = recordParallel({ asOf, universe, kept: keptUpTo(asOf), bull: bullAll, dir })
  assert.deepEqual(out.wrote.map((w) => w.asOf), [FIRST_DAY, DATES[DATES.indexOf(FIRST_DAY) + 1], asOf])
  assert.deepEqual(out.wrote.map((w) => w.backfilled), [true, true, false])
  const recs = readRecords(dir)
  assert.equal(recs[0].asOf, FIRST_DAY)
  assert.ok(recs[0].asOf >= '2026-12-01')
  assert.equal(recs[0].first, true)
  assert.equal(recs[1].first, false)
  assert.ok(recs[0].prevDate < PARALLEL_START)
  assert.deepEqual(recs[0].items.map((x) => x.code), ['AAA', 'BBB', LOWVOL_CODE])
  assert.deepEqual(recs[0].missing, [])
})

test('只追加：缺的 ETF 下次补进同一天的文件，已有条目逐字不变；已完整的文件不再改', () => {
  const dir = path.join(tmp(), 'lowvol')
  const d1 = FIRST_DAY, d2 = DATES[DATES.indexOf(FIRST_DAY) + 1]
  recordParallel({ asOf: d1, universe, kept: keptUpTo(d1, ['AAA', LOWVOL_CODE]), bull: bullAll, dir, now: '2026-12-01T08:00:00.000Z' })
  const first = JSON.parse(fs.readFileSync(`${dir}/${d1}.json`, 'utf8'))
  assert.deepEqual(first.missing, ['BBB'])
  // 第二天运行：补上 d1 的 BBB，并写 d2
  const out = recordParallel({ asOf: d2, universe, kept: keptUpTo(d2), bull: bullAll, dir, now: '2026-12-02T08:00:00.000Z' })
  assert.deepEqual(out.wrote, [{ asOf: d1, items: 3, missing: 0, backfilled: true }, { asOf: d2, items: 3, missing: 0, backfilled: false }])
  const merged = JSON.parse(fs.readFileSync(`${dir}/${d1}.json`, 'utf8'))
  assert.deepEqual(merged.items.slice(0, first.items.length), first.items)
  assert.deepEqual(merged.lowvol, first.lowvol)
  assert.equal(merged.generatedAt, '2026-12-01T08:00:00.000Z')
  assert.equal(merged.items.at(-1).code, 'BBB')
  assert.equal(merged.items.at(-1).run, 1)
  assert.deepEqual(merged.runs.map((r) => [r.runAsOf, r.added]), [[d1, 2], [d2, 1]])
  // 第三次运行：两天都已完整，一个字节都不动
  const snap = [d1, d2].map((d) => fs.readFileSync(`${dir}/${d}.json`, 'utf8'))
  const again = recordParallel({ asOf: d2, universe, kept: keptUpTo(d2), bull: bullAll, dir, now: '2026-12-03T08:00:00.000Z' })
  assert.deepEqual(again.wrote, [])
  assert.deepEqual([d1, d2].map((d) => fs.readFileSync(`${dir}/${d}.json`, 'utf8')), snap)
})

test('512890 自己没取到：这次不写，下一次补；补记只看最近若干个交易日', () => {
  const dir = path.join(tmp(), 'lowvol')
  const out = recordParallel({ asOf: FIRST_DAY, universe, kept: keptUpTo(FIRST_DAY, ['AAA', 'BBB']), bull: bullAll, dir })
  assert.equal(out.wrote.length, 0)
  assert.match(out.error, /512890/)
  assert.equal(fs.existsSync(dir), false)
  const asOf = DATES.at(-1)
  const dates = datesToRecord({ lowvolBars: LV, asOf, existing: new Map() })
  assert.equal(dates.length, BACKFILL_DAYS)
  assert.equal(dates.at(-1), asOf)
  assert.deepEqual(datesToRecord({ lowvolBars: LV, asOf, existing: new Map([[asOf, { missing: [] }]]) }).includes(asOf), false)
})

test('buildRecord：没有可加的条目时返回 null（不重写文件）', () => {
  const kept = keptUpTo(FIRST_DAY)
  const rec = buildRecord({ date: FIRST_DAY, runAsOf: FIRST_DAY, universe, kept, bull: bullAll, now: 't0' })
  assert.equal(rec.items.length, 3)
  assert.equal(buildRecord({ date: FIRST_DAY, runAsOf: FIRST_DAY, universe, kept, bull: bullAll, prev: rec, now: 't1' }), null)
})

test('汇总：没有记录 = 未开始；有记录时累计收益与最大回撤由逐日倍数连乘得到，只作描述', () => {
  assert.deepEqual(parallelStatus([]).status, 'not-started')
  assert.equal(parallelStatus([]).startsOn, '2026-12-01')
  const rec = (asOf, r0, rlv, hold) => ({ asOf, missing: [], items: [{ code: 'AAA', r0, rlv, hold }] })
  const s = parallelStatus([rec('2026-12-01', 1, 1.1, 1.2), rec('2026-12-02', 1, 0.8, 0.5), rec('2026-12-03', 1.05, 1, 1)])
  assert.equal(s.status, 'running')
  assert.equal(s.days, 3)
  assert.equal(s.firstAsOf, '2026-12-01')
  assert.equal(s.lastAsOf, '2026-12-03')
  const a = s.perEtf[0]
  assert.ok(Math.abs(a.r0.ret - 5) < 1e-9 && a.r0.dd === 0)
  assert.ok(Math.abs(a.rlv.ret - (1.1 * 0.8 - 1) * 100) < 1e-9 && Math.abs(a.rlv.dd - -20) < 1e-9)
  assert.ok(Math.abs(a.hold.ret - -40) < 1e-9 && Math.abs(a.hold.dd - -50) < 1e-9)
  assert.equal(a.gaps, 0)
  assert.ok(!('verdict' in s) && !('pass' in s))
})
