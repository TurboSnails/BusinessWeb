#!/usr/bin/env node
// L-069 金银比白银切换 → 策略 K 线数据（view=events）。
// 用法：node scripts/strategy-kline/export-l069.mjs
// 净值循环与 docs/research/overview-backtests-2026-12-16/run.py 的 silver() 逐行同构：
// 信号外持有 SPY，12 次信号换入 SLV 两个月，每次切换「卖旧、买新」各扣 0.1%，成交日收盘换仓，
// 新仓从下一交易日起承担收益。对账 12.59%／−48.68%（SPY 10.74%／−55.19%），超差不写文件。
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { emit } from './export-l069-l117-io.mjs'
import { reconcileNav, reconcileLine } from './lib/reconcile.mjs'
import { buildBarSeries } from './lib/ohlc.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const RESEARCH = path.join(ROOT, 'docs/research')
export const INPUTS = {
  events: path.join(ROOT, 'src/features/strategy-lab/data/gsr-vix-event.json'),
  spy: path.join(RESEARCH, 'sector-rotation-2026-11-26/inputs/raw/SPY_yahoo_chart.json'),
  slv: path.join(RESEARCH, 'gsr-vix-event-2026-11-29/slv-adj-close.csv'),
  forward: path.join(ROOT, 'public/data/gsr-silver-forward/l069.json'),
  expected: path.join(RESEARCH, 'overview-backtests-2026-12-16/results.json'),
}
export const COST = 0.001
const TOL = 0.0001 // 研究结果只发布到 0.01 个百分点，0.0001 = 0.01 个百分点

const sha12 = buf => createHash('sha256').update(buf).digest('hex').slice(0, 12)
const round = (x, n) => Math.round(x * 10 ** n) / 10 ** n
const nyDay = ts => new Date(ts * 1000).toLocaleDateString('en-CA', { timeZone: 'America/New_York' })

/** Yahoo chart 响应 → [{d,o,h,l,c,adj}]，丢弃任何字段缺失的日子（与 run.py load_spy 同样跳过 adjclose 缺失） */
export function parseYahoo(raw) {
  const r = JSON.parse(raw).chart.result[0]
  const q = r.indicators.quote[0]
  const adj = r.indicators.adjclose[0].adjclose
  const out = []
  r.timestamp.forEach((ts, i) => {
    const row = { d: nyDay(ts), o: q.open[i], h: q.high[i], l: q.low[i], c: q.close[i], adj: adj[i] }
    if ([row.o, row.h, row.l, row.c, row.adj].every(v => v != null && v > 0)) out.push(row)
  })
  return out
}

export function parseSlvCsv(text) {
  const [head, ...lines] = text.trim().split(/\r?\n/)
  if (head.trim() !== 'date,adj_close') throw new Error(`SLV csv 表头异常：${head}`)
  return new Map(lines.map(l => { const [d, v] = l.split(','); return [d, Number(v)] }))
}

/** 统计：与 run.py stats() 同样的口径——期末净值年化（天数/365.25）与逐日峰谷回撤 */
export function stats(nav, firstDay, lastDay) {
  let peak = 1
  let dd = 0
  for (const v of nav) {
    if (!(v > 0)) throw new Error('净值非正')
    peak = Math.max(peak, v)
    dd = Math.min(dd, v / peak - 1)
  }
  const years = (Date.parse(lastDay) - Date.parse(firstDay)) / 86400000 / 365.25
  return { cagr: nav[nav.length - 1] ** (1 / years) - 1, mdd: dd }
}

/** silver() 的同一循环：返回逐日净值、持仓切换日与 12 笔的复核结果 */
export function replaySilver({ days, spy, slv, events, start, end, cost = COST }) {
  if (days[0] !== start || days[days.length - 1] !== end) throw new Error(`窗口首末与研究不一致：${days[0]}~${days[days.length - 1]}`)
  const idx = new Map(days.map((d, i) => [d, i]))
  const switches = new Map()
  let multiple = 1
  let last = days[0]
  const eventChecks = []
  for (const e of events) {
    const fx = e.exits.fixed
    const buy = e.buy
    const sell = fx.sell
    if (!(last < buy && buy < sell && sell <= days[days.length - 1])) throw new Error(`事件次序异常 ${e.signal}`)
    if (idx.get(sell) - idx.get(buy) !== fx.sessions) throw new Error(`${e.signal} 持有交易日数与研究不一致`)
    if (idx.get(buy) - idx.get(e.signal) !== 1) throw new Error(`${e.signal} 不是信号次日买`)
    for (const [name, px] of [['slv', slv], ['spy', spy]]) {
      const net = (px.get(sell) / px.get(buy) * (1 - cost) ** 2 - 1) * 100
      const ok = Math.abs(net - fx[name].return) <= 1e-7
      eventChecks.push({ name: `${e.signal} ${name.toUpperCase()} 净收益 ${fx[name].return.toFixed(2)}%`, ok, detail: `重算 ${net.toFixed(6)}` })
    }
    switches.set(buy, true)
    switches.set(sell, false)
    multiple *= (slv.get(sell) / slv.get(buy)) / (spy.get(sell) / spy.get(buy)) * (1 - cost) ** 4
    last = sell
  }
  if (switches.size !== 2 * events.length) throw new Error('买卖日有重叠')
  const nav = [1]
  const held = [false]
  let holding = false
  for (let i = 1; i < days.length; i++) {
    const day = days[i]
    const prev = days[i - 1]
    const asset = holding ? slv : spy
    let v = nav[i - 1] * asset.get(day) / asset.get(prev)
    if (switches.has(day)) {
      // 当日收益归旧仓；收盘卖旧、买新，各扣 0.1%
      holding = switches.get(day)
      v *= (1 - cost) ** 2
    }
    nav.push(v)
    held.push(holding)
  }
  const hold = days.map(d => spy.get(d) / spy.get(days[0]))
  const identity = Math.abs(nav[nav.length - 1] / (hold[hold.length - 1] * multiple) - 1) < 1e-10
  return { nav, hold, held, switches, identity, finalHolding: holding, eventChecks }
}

const pct = x => `${(x * 100).toFixed(2)}%`

export function buildL069() {
  const eventsRaw = fs.readFileSync(INPUTS.events)
  const spyRaw = fs.readFileSync(INPUTS.spy)
  const slvRaw = fs.readFileSync(INPUTS.slv)
  const site = JSON.parse(eventsRaw)
  const yahoo = parseYahoo(spyRaw)
  const slv = parseSlvCsv(slvRaw.toString())
  const spy = new Map(yahoo.map(r => [r.d, r.adj]))
  const days = yahoo.map(r => r.d).filter(d => d >= site.start && d <= site.end)
  const rp = replaySilver({ days, spy, slv, events: site.events, start: site.start, end: site.end })

  const s = stats(rp.nav, days[0], days.at(-1))
  const b = stats(rp.hold, days[0], days.at(-1))
  const expectedAll = JSON.parse(fs.readFileSync(INPUTS.expected)).l069
  const expected = { cagr: expectedAll.cagr / 100, mdd: expectedAll.mdd / 100, firstDay: expectedAll.window[0], lastDay: expectedAll.window[1] }
  const expectedHold = { cagr: expectedAll.hold.cagr / 100, mdd: expectedAll.hold.mdd / 100 }

  const nextDay = new Map(days.slice(0, -1).map((d, i) => [d, days[i + 1]]))
  const frozenSpy = { file: path.relative(ROOT, INPUTS.spy), sha: sha12(spyRaw) }
  const frozenSlv = { file: path.relative(ROOT, INPUTS.slv), sha: sha12(slvRaw) }
  const spyId = `spy-yahoo-adjclose-${frozenSpy.sha.slice(0, 8)}`
  const slvId = `slv-adjclose-${frozenSlv.sha.slice(0, 8)}`

  // ---- 行情分片 ----
  // SPY：Yahoo 原始 OHLC 乘以当日 adjclose/close，使收盘 = 研究使用的复权收盘；原价另存于成交 rawPrice。
  const rawClose = new Map(yahoo.map(r => [r.d, r.c]))
  const spyRows = yahoo.filter(r => r.d >= days[0] && r.d <= days.at(-1)).map(r => {
    const f = r.adj / r.c
    return [r.d, r.o * f, r.h * f, r.l * f, r.adj]
  })
  const spyBuilt = buildBarSeries({
    seriesId: spyId, code: 'SPY', name: '标普500 ETF SPY', currency: 'USD', adjust: 'adjclose', freq: 'D', rows: spyRows, dp: 4,
    source: 'Yahoo Finance chart v8 冻结响应（含 OHLC 与独立 adjclose）；开高低收均乘以当日 adjclose/close，收盘即复权收盘。未存成交量。',
    frozen: frozenSpy,
  })
  const spySeries = spyBuilt.series
  const badOhlc = spyBuilt.problems
  const slvDays = [...slv.keys()].sort().filter(d => d <= days.at(-1))
  const slvSeries = buildBarSeries({
    seriesId: slvId, code: 'SLV', name: '白银 ETF SLV', currency: 'USD', adjust: 'adjclose', freq: 'D', dp: 4,
    rows: slvDays.map(d => [d, null, null, null, slv.get(d)]),
    source: '研究冻结输入 slv-adj-close.csv（只有复权收盘，无开高低）：不伪造 OHLC，退折线。',
    frozen: frozenSlv,
  }).series

  // ---- 交易事件 ----
  const trades = []
  const positions = [[days[0], 0]]
  for (const e of site.events) {
    const fx = e.exits.fixed
    const buyEff = nextDay.get(e.buy)
    const sellEff = nextDay.get(fx.sell) ?? null
    trades.push({
      signal: e.signal, exec: e.buy, execAt: 'close', effective: buyEff, side: 'switch',
      targetWeight: 1, legs: [{ code: 'SLV', weight: 1 }],
      price: round(slv.get(e.buy), 4), rawPrice: null, status: 'filled', segment: 'research',
      reason: `信号日 ${e.signal} 收盘：VIX ${e.vix.toFixed(1)} ≥ 30，且金银比处于近 2,520 个读数的第 ${e.ratioPercentile.toFixed(1)} 百分位（≥ 90）；次个交易日 ${e.buy} 收盘卖出 SPY、买入 SLV，买卖各扣 0.1%。`,
    })
    trades.push({
      signal: fx.sell, exec: fx.sell, execAt: 'close', effective: sellEff, side: 'switch',
      targetWeight: 1, legs: [{ code: 'SPY', weight: 1 }],
      price: round(spy.get(fx.sell), 4), rawPrice: round(rawClose.get(fx.sell), 4), status: 'filled', segment: 'research',
      reason: `固定持有两个月到期（${e.buy} 买入时已定）：${fx.sell} 收盘卖出 SLV、换回 SPY，买卖各扣 0.1%。这一段 SLV ${fx.slv.return.toFixed(2)}%，同窗口一直持有 SPY ${fx.spy.return.toFixed(2)}%（均已扣 0.2%）；到期前涨跌归 SLV，之后归 SPY。`,
      ret: fx.slv.return / 100, benchRet: fx.spy.return / 100,
    })
    positions.push([e.buy, 1], [fx.sell, 0])
  }
  // 持仓暴露的定义：收盘后 SLV 占比；买入日收盘后为 1，卖出日收盘后为 0，其余为 SPY。
  const wins = trades.filter(t => t.ret != null && t.ret > 0).length

  // ---- 对账 ----
  const checks = [
    ...rp.eventChecks,
    { name: '事件数 12，切换 24 次，期末回到 SPY', ok: site.events.length === 12 && rp.switches.size === 24 && rp.finalHolding === false },
    { name: '首例 2008-09-16 信号、09-17 收盘买、11-17 收盘卖', ok: site.events[0].signal === '2008-09-16' && site.events[0].buy === '2008-09-17' && site.events[0].exits.fixed.sell === '2008-11-17' },
    { name: '净值 = SPY 持有 × 12 笔相对收益连乘（含 4 次 0.1%），相对误差 < 1e-10', ok: rp.identity },
    { name: 'SPY 窗口首末日与研究一致', ok: days[0] === expected.firstDay && days.at(-1) === expected.lastDay },
    { name: 'SPY OHLC 合法（high ≥ max(open,close)，low ≤ min(open,close)）', ok: badOhlc.length === 0, detail: `不合法 ${badOhlc.length} 根` },
    { name: 'SPY 持有 CAGR/MDD 对账 10.74%／−55.19%', ok: Math.abs(b.cagr - expectedHold.cagr) <= TOL && Math.abs(b.mdd - expectedHold.mdd) <= TOL, detail: `重算 ${pct(b.cagr)}／${pct(b.mdd)}` },
  ]
  const reconcile = reconcileNav({
    ref: 'docs/research/overview-backtests-2026-12-16/results.json → l069 {cagr, mdd, window, hold}',
    expected, nav: days.map((d, i) => [d, rp.nav[i]]), tol: TOL, checks,
    basis: 'daily（SPY 交易日，复权收盘）, net of 0.1% one-way（每次切换卖旧买新各一次，共 24 次切换）；未计共同的初始建仓与期末清仓',
  })

  const track = {
    entryId: 'l069-silver', rankId: 'l069', view: 'events',
    identity: {
      study: 'L-069 / L-066 固定两个月', researchDir: 'docs/research/gsr-vix-event-2026-11-29',
      engine: 'docs/research/overview-backtests-2026-12-16/run.py silver()', candidate: '固定两个月（fixed）',
      benchmark: '同期一直持有 SPY（不换仓）',
    },
    summary: {
      ruleText: '平时持有标普 500 ETF（SPY）。当金银比进入近 2,520 个读数的最高 10% 且 VIX ≥ 30 首次成立，次个交易日收盘换入白银 ETF（SLV），固定持有两个月后收盘换回 SPY。每次切换卖旧买新各扣 0.1%。',
      windowLabel: `${days[0]} 至 ${days.at(-1)}（研究窗口，12 次信号）`,
      tradeCount: site.events.length, winCount: wins,
      current: '研究窗口末（2026-11-25）：持有 SPY，无在途信号',
      currentAsOf: days.at(-1),
      strategy: { cagr: round(s.cagr, 8), mdd: round(s.mdd, 8) },
      benchmark: { label: '持有 SPY', cagr: round(b.cagr, 8), mdd: round(b.mdd, 8) },
      caveat: '12 笔是看过结果后选定的事件，不是预先登记；同窗口 SLV 比 SPY 多赚的有 7 笔，平均超额靠少数几笔。回撤 −48.68% 主要来自 SPY 本身（2008–2009），不是白银带来的。年化未计共同的初始建仓与期末清仓。',
    },
    segments: [
      { kind: 'research', from: days[0], to: days.at(-1), label: '原研究窗口（SPY 持有 + 12 次换 SLV）' },
      { kind: 'gap', from: '2026-11-26', to: '2026-11-30', label: '研究截止与前推起点之间，无策略记录' },
      { kind: 'forward', from: '2026-12-01', to: null, label: '正式前推（只记录读数，另见 l069-forward）' },
    ],
    series: [
      { seriesId: slvId, code: 'SLV', name: '白银 ETF SLV', role: 'traded' },
      { seriesId: spyId, code: 'SPY', name: '标普500 ETF SPY', role: 'benchmark' },
    ],
    trades, positions,
    nav: {
      freq: 'D',
      strategy: days.map((d, i) => [d, round(rp.nav[i], 4)]),
      benchmark: days.map((d, i) => [d, round(rp.hold[i], 4)]),
    },
    reconcile,
    notes: [
      '净值与原研究 silver() 同一循环：信号外持有 SPY；成交日收盘卖旧买新，当日收益归旧仓，新仓从下一交易日起承担收益。',
      'SPY 用 Yahoo 冻结响应：开高低收按当日 adjclose/close 同比例缩放，使收盘等于研究采用的复权收盘（含分红）；成交的 rawPrice 为未复权收盘。',
      'SLV 冻结输入只有复权收盘，主图为折线（shape=close），没有开高低；SLV 成交价为复权收盘，无 rawPrice。',
      '持仓 positions 的数值是收盘后 SLV 的占比（0 或 1），其余为 SPY；买入日、卖出日收盘后即换仓。',
      '卖出的「信号日」取到期日本身：两个月期限在买入时已确定，没有独立的信号读数。',
      '事件窗口收益 ret/benchRet 来自研究事件表（SLV 与 SPY 各自从买入收盘到卖出收盘，已扣 0.2%），导出时逐笔重算核对。',
    ],
  }

  // ---- 前推（单列，只读数、0 笔；读数条数随源文件逐日增加）----
  const fw = JSON.parse(fs.readFileSync(INPUTS.forward))
  if (fw.trades.length !== 0) throw new Error('前推已有交易，请更新导出逻辑')
  const readings = fw.readings
  const forward = {
    entryId: 'l069-forward', rankId: 'l069', view: 'events',
    identity: { ...track.identity, study: 'L-069 前推（2026-12-01 起）', researchDir: 'public/data/gsr-silver-forward', engine: 'scripts/ 前推记录任务（l069.json）', benchmark: '同日买卖 SPY' },
    summary: {
      ruleText: track.summary.ruleText,
      windowLabel: `${readings[0][0]} 至 ${readings.at(-1)[0]}（前推，${readings.length} 个读数）`,
      tradeCount: 0, winCount: null, currentAsOf: fw.asOf,
      current: fw.active ? '持有 SLV（前推在途）' : `未触发：${fw.latest[0]} VIX ${fw.latest[1]}，金银比 ${fw.latest[2]} 倍，分位 ${(fw.latest[3] * 100).toFixed(1)}%`,
      strategy: { cagr: null, mdd: null },
      benchmark: { label: '同日买卖 SPY', cagr: null, mdd: null },
      caveat: '前推只有读数、没有成交，不能给年化与回撤；与研究窗口各自独立，不拼接净值。',
    },
    segments: [{ kind: 'forward', from: fw.since, to: null, label: '正式前推（只记录）' }],
    series: [],
    trades: [],
    overlays: [
      { id: 'vix', label: 'VIX（点）', type: 'line', pane: 'sub', points: readings.map(r => [r[0], r[1]]) },
      { id: 'gsr', label: '金银比（倍）', type: 'line', pane: 'sub', points: readings.map(r => [r[0], r[2]]) },
      { id: 'gsr-pct', label: '金银比分位（触发线 0.90）', type: 'line', pane: 'sub', points: readings.map(r => [r[0], r[3]]) },
    ],
    reconcile: {
      ref: 'public/data/gsr-silver-forward/l069.json → readings, trades, latest',
      mode: 'readings-only',
      expected: { cagr: null, mdd: null, firstDay: fw.since, lastDay: fw.asOf },
      recomputed: { cagr: null, mdd: null, firstDay: readings[0][0], lastDay: readings.at(-1)[0] },
      tol: 0,
      checks: [
        { name: `读数条数 = 源文件 readings（${readings.length} 条，逐日增加，不固定）`, ok: readings.length > 0 && readings.length === fw.readings.length, detail: `${readings.length}` },
        { name: '读数日期严格升序，且都不早于 since', ok: readings.every((r, i) => r[0] >= fw.since && (i === 0 || r[0] > readings[i - 1][0])) },
        { name: '末条读数日期 = 源文件 asOf', ok: readings.at(-1)[0] === fw.asOf, detail: `${readings.at(-1)[0]} / ${fw.asOf}` },
        { name: '交易 0 笔', ok: fw.trades.length === 0 },
        { name: '最新读数 = latest', ok: JSON.stringify(readings.at(-1)) === JSON.stringify(fw.latest) },
      ],
      basis: '前推只记录读数，无净值、无收益；只核对读数条数与日期，不报年化与回撤',
    },
    notes: [
      '前推文件只有 VIX、金银比与分位读数，没有 SPY/SLV 价格，故 series 为空；只画三条读数副图。',
      '读数来自 Yahoo 的 GC=F、SI=F、^VIX，每日更新，当前文件最后读数见 summary.current。',
    ],
  }
  if (forward.reconcile.checks.some(c => !c.ok)) throw new Error(`前推对账失败：${forward.reconcile.checks.filter(c => !c.ok).map(c => c.name)}`)
  return { track, forward, bars: [spySeries, slvSeries] }
}

export function main() {
  const { track, forward, bars } = buildL069()
  const out = []
  for (const b of bars) out.push(emit(`strategy-kline/bars/${b.seriesId}.json`, b))
  out.push(emit('strategy-kline/l069-silver.json', track))
  out.push(emit('strategy-kline/l069-forward.json', forward))
  for (const o of out) console.log(`${o.file}  ${o.bytes} B  gzip ${o.gzip} B`)
  console.log(reconcileLine('L-069 策略', track.reconcile))
  console.log(`SPY 持有: expected 10.74%／-55.19%  recomputed ${(track.summary.benchmark.cagr * 100).toFixed(4)}%／${(track.summary.benchmark.mdd * 100).toFixed(4)}%`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
