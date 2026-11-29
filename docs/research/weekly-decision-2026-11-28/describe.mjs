#!/usr/bin/env node
// L-050 描述性报告（不判定）：按周定档 vs 按月定档。
// - 1959-09 至 1972-12：换档、反复换档、换手与成本、急跌段 / 反弹段表现、全期收益与回撤（只描述，不判定）。
// - 1973-01 至 2026-10：只数换档与换手；本脚本不读取、不计算这段的任何收益（L-016 / L-017 冷却至 2027-02-23）。
// 先按审稿 REVIEW-1 修正数据时点与执行口径（见 REPORT.md 第 2 节）。
// 用法：node docs/research/weekly-decision-2026-11-28/describe.mjs   → report.json、ui.json
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { priorNine, dailyTactical } from '../../../scripts/lib/macro-posture/daily.mjs'
import { evaluate, TIERS } from '../../../scripts/lib/macro-posture/model.mjs'
import { makePanel, monthEnd, panelAt } from '../../../scripts/lib/macro-posture/panel.mjs'
import { panelAtVintage } from '../../../scripts/lib/macro-posture/vintages.mjs'

const here = p => fileURLToPath(new URL(p, import.meta.url))
const root = here('../../../')
const read = p => JSON.parse(readFileSync(p, 'utf8'))
const sha = p => createHash('sha256').update(readFileSync(p)).digest('hex')
const round = (x, n = 6) => (Number.isFinite(x) ? Number(x.toFixed(n)) : null)

const MAIN = { start: '1959-09-01', end: '1972-12-31' }
const COUNT_ONLY = { start: '1973-01-01', end: '2026-10-31' }
const RETURN_LIMIT = '1972-12-31' // 收益计算的硬上限
const EQUITY = TIERS.map(t => t.equityShare)
const CAP = 0.8
const COST = 0.001
const COST_HIGH = 0.002
const WHIPSAW_DAYS = [35, 91]
const VINTAGE_IDS = ['PAYEMS', 'INDPRO', 'PCEPILFE', 'IC4WSA', 'AWHMAN']
const WINDOW = { PAYEMS: 15, INDPRO: 15, PCEPILFE: 15, IC4WSA: 53, AWHMAN: 15 }
const WEEKLY = new Set(['IC4WSA', 'NFCI', 'NFCICREDIT'])

// 急跌段 / 反弹段清单（写死；识别规则在计算前写好、只跑过这一种定义。脚本每次只用价格重新识别一遍并核对，不一致即停止）。
// [前高, 最低点, 收复前高（反弹段终点）]
const FROZEN_EVENTS = [
  ['1960-01-05', '1960-10-25', '1961-01-24'],
  ['1961-12-12', '1962-06-26', '1963-09-03'],
  ['1966-02-09', '1966-10-07', '1967-05-04'],
  ['1967-09-25', '1968-03-05', '1968-04-29'],
  ['1968-11-29', '1970-05-26', '1972-03-06'],
]

// ---------------- 输入 ----------------
const FILES = {
  core: `${here('./count-input.json')}`,
  spx: `${root}data-raw/macro-posture-daily/spx-daily.json`,
  holdoutTiers: `${root}docs/research/tier-switch-tilt-2026-11-28/inputs/tiers.json`,
  macroTimeline: `${root}public/data/macro-posture.json`,
  ...Object.fromEntries(VINTAGE_IDS.map(id => [`history-${id}`, `${root}data-raw/macro-posture-vintage-history/${id}.json`])),
  countResults: here('./count-results.json'),
}
const input = read(FILES.core)
const panel = makePanel(input.core)
const holdout = read(FILES.holdoutTiers)
const macro = read(FILES.macroTimeline)
const rawHistory = Object.fromEntries(VINTAGE_IDS.map(id => [id, read(FILES[`history-${id}`])]))
const oldCount = read(FILES.countResults)
// 多读一个月日线，只为判断 2026-10 的最后一个交易日；决策与计数都截至 COUNT_ONLY.end，收益只到 1972 年末。
const closes = read(FILES.spx).rows.filter(([d]) => d >= '1958-01-01' && d <= '2026-11-30')
const dates = closes.map(([d]) => d)
const closeAt = closes.map(([, c]) => c)
const indexOf = new Map(dates.map((d, i) => [d, i]))

// ---------------- 修正 A：同月观测的早期版本日（审稿「PAYEMS 早期 7 个月末版本日含当月观测」） ----------------
// 版本日期 ≤ 所含最后观测月的月末 → 视为最早在观测月结束后的次日可得（保守后移）。
const addDay = d => new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
function shiftSameMonth(history) {
  const shifts = []
  const fixed = {}
  for (const [id, rows] of Object.entries(history)) {
    const out = {}
    for (const [vintage, obs] of Object.entries(rows)) {
      const last = obs.at(-1)
      const lastObs = Array.isArray(last) ? last[0] : null
      if (id !== 'IC4WSA' && lastObs && lastObs.slice(0, 7) >= vintage.slice(0, 7)) {
        const moved = addDay(monthEnd(lastObs))
        if (Object.hasOwn(rows, moved)) throw new Error(`${id} ${vintage} 后移目标 ${moved} 已有版本`)
        out[moved] = obs
        shifts.push({ id, vintage, lastObservation: lastObs, movedTo: moved })
      } else out[vintage] = obs
    }
    fixed[id] = out
  }
  return { fixed, shifts }
}
const { fixed: fixedHistory, shifts } = shiftSameMonth(rawHistory)
const nextAfterShift = shifts.map(s => {
  const later = Object.keys(fixedHistory[s.id]).sort().filter(d => d > s.movedTo)[0]
  return { ...s, nextVintage: later }
})

// ---------------- 交易日、周末、月末 ----------------
const isMonthEnd = i => i < dates.length - 1 ? dates[i + 1].slice(0, 7) !== dates[i].slice(0, 7) : false
const weekKey = date => {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7)
  return d.toISOString().slice(0, 10)
}
const isWeekEnd = i => i < dates.length - 1 ? weekKey(dates[i + 1]) !== weekKey(dates[i]) : false

// 本月至今均价与前 9 个完整月均价（与生产日度引擎同一口径）
const below = new Array(dates.length).fill(null)
{
  let key = null; let sum = 0; let n = 0; let p9 = null
  for (let i = 0; i < dates.length; i += 1) {
    const m = dates[i].slice(0, 7)
    if (m !== key) { key = m; sum = 0; n = 0; p9 = priorNine(panel, dates[i]) }
    sum += closeAt[i]; n += 1
    below[i] = dailyTactical(sum / n, p9).below
  }
}

// ---------------- 帧：按日期取当时可得数据 ----------------
const cache = new Map()
function vintagePanel(history, cutoff) {
  const key = `${history === fixedHistory ? 'F' : history === rawHistory ? 'R' : 'N'}@${cutoff}`
  if (!cache.has(key)) cache.set(key, panelAtVintage(panel, history, cutoff))
  return cache.get(key)
}
const releasesBefore = (history, id, date) => Object.keys(history[id] ?? {}).some(d => d <= date)
/**
 * official=false：周中决策，asOf = 当天。
 * official=true 且 holidayFix=false：生产口径，asOf = 自然月末（月末逢周末 / 假日时，可能纳入最后交易日之后才发布的周度值与版本）。
 * official=true 且 holidayFix=true：修正 B，月度均值类序列仍按自然月末（与生产一致，当月月均在最后交易日收盘已可算），
 *   但版本选择与周度序列只用最后交易日当天及以前发布的数据。
 */
function frameAt(i, official, { history = fixedHistory, holidayFix = true } = {}) {
  const date = dates[i]
  const me = monthEnd(date)
  if (!official) return panelAt(vintagePanel(history, date), date, null)
  if (!holidayFix || me === date) return panelAt(vintagePanel(history, me), me, null)
  const p = { ...vintagePanel(history, date) }
  for (const id of VINTAGE_IDS) {
    if (Object.hasOwn(history, id) && releasesBefore(history, id, date)) continue
    if (!Object.hasOwn(history, id) && id === 'AWHMAN') continue // 无版本库时 AWHMAN 即修订值全序列
    const cutoff = WEEKLY.has(id) ? date : me
    p[id] = (panel[id] ?? []).filter(pt => pt.availableOn <= cutoff).slice(-WINDOW[id])
  }
  for (const id of ['NFCI', 'NFCICREDIT']) p[id] = (panel[id] ?? []).filter(pt => pt.availableOn <= date)
  return panelAt(p, me, null)
}
const tierOf = (components, b) => TIERS.findIndex(t => t.id === evaluate({ components, tactical: { below: b } }).final.tier)

// ---------------- 规则序列 ----------------
function buildSeries(start, end, opts = {}) {
  const decisions = [] // {i, date, official, weekEnd}
  for (let i = 0; i < dates.length; i += 1) {
    if (dates[i] > end) break
    if (dates[i] < start) continue
    const official = isMonthEnd(i); const weekEnd = isWeekEnd(i)
    if (official || weekEnd) decisions.push({ i, date: dates[i], official, weekEnd })
  }
  // 起点前最近一个月末作为初始状态
  const K1 = []; const K2 = []; const Mp = []; const K1old = []
  let baseIdx = null; let frozen = null; let k2 = null; let k2Month = null
  for (const d of decisions) {
    const frame = frameAt(d.i, d.official, opts)
    const t = tierOf(frame.components, below[d.i])
    if (t < 0) throw new Error(`${d.date} 无有效档位`)
    K1.push({ date: d.date, tier: t, official: d.official })
    if (d.weekEnd) K1old.push({ date: d.date, tier: t }) // 只看周末点（ASSESS 旧口径的近似，用于对照）
    if (d.official) {
      Mp.push({ date: d.date, tier: t })
      baseIdx = t; frozen = frame.components; k2 = t; k2Month = d.date.slice(0, 7)
      K2.push({ date: d.date, tier: t, official: true })
    } else {
      if (baseIdx == null) continue
      const month = d.date.slice(0, 7)
      if (month !== k2Month) { k2 = baseIdx; k2Month = month } // 新自然月先回到最近月末基线（月末是决策点，正常不会触发）
      const candidate = tierOf(frozen, below[d.i])
      if (candidate >= 0) k2 = Math.max(k2, candidate, baseIdx)
      K2.push({ date: d.date, tier: k2, official: false })
    }
  }
  return { K1, K2, Mp, K1old, decisions }
}

// 现行月度 M：1959–1972 用修订后数据留出档，1973 起用页面实时档
const tierIdx = id => TIERS.findIndex(t => t.id === id)
const lastTradingDayOf = month => {
  const i = dates.findLastIndex(d => d.slice(0, 7) === month)
  return i >= 0 ? dates[i] : null
}
const Mall = [
  ...holdout.holdout.map(([m, id]) => ({ month: m, tier: tierIdx(id) })),
  ...macro.backtest.timeline.map(row => ({ month: row.d, tier: tierIdx(row.final) })),
].map(r => ({ date: lastTradingDayOf(r.month), tier: r.tier })).filter(r => r.date && r.tier >= 0)
  .sort((a, b) => a.date.localeCompare(b.date))

// ---------------- 计数 ----------------
const years = (start, end) => (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`) + 86_400_000) / (365.2425 * 86_400_000)
function changeList(rows, start, end) {
  const out = []
  for (let k = 1; k < rows.length; k += 1) {
    const r = rows[k]; const p = rows[k - 1]
    if (r.date < start || r.date > end || r.tier === p.tier) continue
    out.push({ date: r.date, from: p.tier, to: r.tier })
  }
  return out
}
const dayDiff = (a, b) => (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000
function countStats(rows, start, end) {
  const inWin = rows.filter(r => r.date >= start && r.date <= end)
  const ch = changeList(rows, start, end)
  const n = years(start, end)
  const turnover = ch.reduce((s, c) => s + Math.abs(EQUITY[c.to] - EQUITY[c.from]), 0)
  const whipsaw = Object.fromEntries(WHIPSAW_DAYS.map(days => {
    let pairs = 0
    for (let k = 1; k < ch.length; k += 1) if (ch[k].to === ch[k - 1].from && dayDiff(ch[k - 1].date, ch[k].date) <= days) pairs += 1
    return [`within${days}d`, pairs]
  }))
  return {
    decisions: inWin.length, changes: ch.length,
    down: ch.filter(c => c.to > c.from).length, up: ch.filter(c => c.to < c.from).length,
    changesPerYear: round(ch.length / n, 3),
    whipsaw, whipsawPerYear35: round(whipsaw.within35d / n, 3),
    targetTurnover: round(turnover, 4), turnover80: round(turnover * CAP, 4),
    turnover80PerYear: round(turnover * CAP / n, 4),
    costAt10bpPerYear: round(turnover * CAP / n * COST, 6),
  }
}

// ---------------- 1959–1972 收益（只在这段计算） ----------------
const monthKey = s => s.slice(0, 7)
// 只取 1972 年及以前的股息率与现金利率；1973 年后的不进入任何计算。
const upTo1972 = series => series.filter(p => p.observedOn <= RETURN_LIMIT)
const yieldByMonth = new Map(upTo1972(panel.yield).map(p => [monthKey(p.observedOn), p.value / 1200]))
const cashByMonth = new Map(upTo1972(panel.TB3MS).map(p => [monthKey(p.observedOn), p.value / 1200]))
const NAV_START = dates.find(d => d >= MAIN.start)            // 1959-08 月末决策在 T+1 执行的那天
const NAV_END = dates.findLast(d => d <= MAIN.end)             // 1972 年最后一个交易日
if (NAV_END > RETURN_LIMIT) throw new Error('收益窗口越界')
const i0 = indexOf.get(NAV_START); const i1 = indexOf.get(NAV_END)
const tradingDaysInMonth = new Map()
for (const d of dates) tradingDaysInMonth.set(monthKey(d), (tradingDaysInMonth.get(monthKey(d)) ?? 0) + 1)
const eqRet = new Array(dates.length).fill(null)
const cashRet = new Array(dates.length).fill(null)
for (let j = i0 + 1; j <= i1; j += 1) {
  const m = monthKey(dates[j]); const N = tradingDaysInMonth.get(m)
  const div = yieldByMonth.get(m); const cash = cashByMonth.get(m)
  if (div == null || cash == null) throw new Error(`缺 ${m} 股息或现金`)
  eqRet[j] = closeAt[j] / closeAt[j - 1] - 1 + div / N
  cashRet[j] = cash / N
}

/**
 * 执行：t 日收盘决策，第 t+lag 个交易日收盘成交；当日起持有新权重（下一日收益开始承担）。
 * 持有期内按目标权重逐日计收益（与 L-016 / L-017 相同：不计价格漂移，等同每日免费再平衡），只在权重变化时收成本。
 * 多个决策若落在同一成交日，取最新决策（不会发生于本文口径，留作防护）。
 * lag='E1'：次月第 3 个交易日收盘（现行月度执行日），只用于月度规则。
 */
function heldWeights(rows, lag) {
  const execAt = r => {
    const k = indexOf.get(r.date)
    if (lag !== 'E1') return k + lag
    let next = k + 1
    while (next < dates.length && dates[next].slice(0, 7) === r.date.slice(0, 7)) next += 1
    return next + 2
  }
  const ex = rows.map(r => [execAt(r), EQUITY[r.tier] * CAP]).sort((a, b) => a[0] - b[0])
  const target = new Array(dates.length).fill(null)
  let k = 0; let w = null
  for (let j = i0; j <= i1; j += 1) {
    while (k < ex.length && ex[k][0] <= j) { w = ex[k][1]; k += 1 } // 同一成交日多个决策：最新的覆盖
    target[j] = w
  }
  if (target[i0] == null) throw new Error('缺初始档位')
  return target
}
function simulate(held, cost = COST, from = i0, to = i1) {
  const nav = [1]; const rets = []; const excess = []
  let v = 1; let trades = 0; let turnover = 0
  for (let j = from + 1; j <= to; j += 1) {
    const w = held[j - 1]
    const r = w * eqRet[j] + (1 - w) * cashRet[j]
    v *= 1 + r
    const trade = Math.abs(held[j] - held[j - 1])
    if (trade > 1e-12) { trades += 1; turnover += trade; v *= 1 - cost * trade }
    nav.push(v); rets.push(nav.at(-1) / nav.at(-2) - 1); excess.push(rets.at(-1) - cashRet[j])
  }
  return { nav, rets, excess, trades, turnover }
}
const mean = xs => xs.reduce((s, x) => s + x, 0) / xs.length
const sd = xs => { const m = mean(xs); return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1)) }
function metrics(sim, from = i0, to = i1) {
  const n = years(dates[from], dates[to])
  let peak = -Infinity; let mdd = 0; let peakDate = null; let troughDate = null; let curPeak = null
  sim.nav.forEach((v, k) => {
    if (v > peak) { peak = v; curPeak = dates[from + k] }
    const dd = v / peak - 1
    if (dd < mdd) { mdd = dd; peakDate = curPeak; troughDate = dates[from + k] }
  })
  return {
    cagr: round(sim.nav.at(-1) ** (1 / n) - 1), vol: round(sd(sim.rets) * Math.sqrt(252)),
    sharpe: round(mean(sim.excess) / sd(sim.excess) * Math.sqrt(252), 4),
    maxDd: round(mdd), maxDdPeak: peakDate, maxDdTrough: troughDate,
    tradesPerYear: round(sim.trades / n, 3), turnoverPerYear: round(sim.turnover / n, 4),
    costPerYear: round(sim.turnover / n * COST, 6),
  }
}

// ---------------- 急跌段与反弹段（只用标普价格指数日收盘） ----------------
function findEvents() {
  const out = []
  let peakI = i0; let k = i0 + 1
  while (k <= i1) {
    if (closeAt[k] >= closeAt[peakI]) { peakI = k; k += 1; continue }
    // 在 peakI 之后、收复 peak 之前找最低点
    let rec = k; let trough = k
    while (rec <= i1 && closeAt[rec] < closeAt[peakI]) { if (closeAt[rec] < closeAt[trough]) trough = rec; rec += 1 }
    const depth = closeAt[trough] / closeAt[peakI] - 1
    if (depth <= -0.10) {
      out.push({ peak: dates[peakI], trough: dates[trough], recovered: rec <= i1 ? dates[rec] : null,
        end: rec <= i1 ? dates[rec] : dates[i1], priceDrop: round(depth, 4),
        priceRebound: round(closeAt[rec <= i1 ? rec : i1] / closeAt[trough] - 1, 4) })
    }
    if (rec > i1) break
    peakI = rec; k = rec + 1
  }
  return out
}

// ================= 计算 =================
const fixed = buildSeries('1959-06-01', COUNT_ONLY.end)
const series = { M: Mall, Mprime: fixed.Mp, K1: fixed.K1, K2: fixed.K2 }

// 每项修正对月末档 M′ 的影响（月末档数量不同的个数）
const monthEndOnly = (opts) => {
  const out = []
  for (let i = 0; i < dates.length && dates[i] <= COUNT_ONLY.end; i += 1) {
    if (dates[i] < '1959-06-01' || !isMonthEnd(i)) continue
    out.push({ date: dates[i], tier: tierOf(frameAt(i, true, opts).components, below[i]) })
  }
  return out
}
const variants = {
  none: monthEndOnly({ history: rawHistory, holidayFix: false }),
  payemsOnly: monthEndOnly({ history: fixedHistory, holidayFix: false }),
  holidayOnly: monthEndOnly({ history: rawHistory, holidayFix: true }),
  both: fixed.Mp,
  revisedOnly: monthEndOnly({ history: {}, holidayFix: true }), // 不用版本库：全部修订值（归因用）
}
const diffMonths = (a, b, start, end) => a.filter((r, k) => r.date >= start && r.date <= end && r.tier !== b[k].tier).map(r => r.date.slice(0, 7))
const mByDate = new Map(Mall.map(r => [r.date, r.tier]))
const vsM = (rows, start, end) => rows.filter(r => r.date >= start && r.date <= end && mByDate.has(r.date) && mByDate.get(r.date) !== r.tier).map(r => r.date.slice(0, 7))
// 月末落在周中（不是该周最后一个交易日）的个数；旧口径 K1 不含这些月末点
const midWeekMonthEnds = fixed.decisions.filter(d => d.official && !d.weekEnd)
const holidayMonthEnds = fixed.decisions.filter(d => d.official && monthEnd(d.date) !== d.date)
const fixImpact = {
  sameMonthVintageShifts: nextAfterShift,
  holidayMonthEnds: {
    main: holidayMonthEnds.filter(d => d.date >= MAIN.start && d.date <= MAIN.end).length,
    countOnly: holidayMonthEnds.filter(d => d.date >= COUNT_ONLY.start && d.date <= COUNT_ONLY.end).length,
  },
  midWeekMonthEnds: {
    main: midWeekMonthEnds.filter(d => d.date >= MAIN.start && d.date <= MAIN.end).length,
    countOnly: midWeekMonthEnds.filter(d => d.date >= COUNT_ONLY.start && d.date <= COUNT_ONLY.end).length,
  },
  monthEndTierChanged: {
    byPayemsFix: { main: diffMonths(variants.payemsOnly, variants.none, MAIN.start, MAIN.end), countOnly: diffMonths(variants.payemsOnly, variants.none, COUNT_ONLY.start, COUNT_ONLY.end) },
    byHolidayFix: { main: diffMonths(variants.holidayOnly, variants.none, MAIN.start, MAIN.end), countOnly: diffMonths(variants.holidayOnly, variants.none, COUNT_ONLY.start, COUNT_ONLY.end) },
    byBoth: { main: diffMonths(variants.both, variants.none, MAIN.start, MAIN.end), countOnly: diffMonths(variants.both, variants.none, COUNT_ONLY.start, COUNT_ONLY.end) },
  },
  mprimeVsM: {
    before: { main: vsM(variants.none, MAIN.start, MAIN.end), countOnly: vsM(variants.none, COUNT_ONLY.start, COUNT_ONLY.end) },
    after: { main: vsM(variants.both, MAIN.start, MAIN.end), countOnly: vsM(variants.both, COUNT_ONLY.start, COUNT_ONLY.end) },
    revisedEngineVsM: { main: vsM(variants.revisedOnly, MAIN.start, MAIN.end) },
  },
}

const counts = Object.fromEntries([['main', MAIN], ['countOnly', COUNT_ONLY]].map(([id, w]) => [id, {
  ...w, years: round(years(w.start, w.end), 4),
  rules: Object.fromEntries(Object.entries(series).map(([k, rows]) => [k, countStats(rows, w.start, w.end)])),
  oldK1WeekEndOnly: countStats(fixed.K1old, w.start, w.end),
}]))
// 逐年计数（两段都只有计数）
const yearly = {}
for (let y = 1959; y <= 2026; y += 1) {
  const s = y === 1959 ? MAIN.start : `${y}-01-01`; const e = y === 2026 ? COUNT_ONLY.end : `${y}-12-31`
  yearly[y] = Object.fromEntries(Object.entries(series).map(([k, rows]) => {
    const c = countStats(rows, s, e)
    return [k, { changes: c.changes, whipsaw35: c.whipsaw.within35d, turnover80: c.turnover80 }]
  }))
}

// 1959–1972 收益
const RULES = { M: '现行按月（修订数据留出档）', Mprime: '同口径按月 M′', K1: 'K1 每周全量重定档', K2: 'K2 月度冻结、周中只降' }
const held = {
  T1: Object.fromEntries(Object.entries(series).map(([k, rows]) => [k, heldWeights(rows, 1)])),
  T5: Object.fromEntries(Object.entries(series).map(([k, rows]) => [k, heldWeights(rows, 5)])),
  E1: { M: heldWeights(series.M, 'E1'), Mprime: heldWeights(series.Mprime, 'E1') },
}
const bh = new Array(dates.length).fill(1)
const perf = {
  T1: Object.fromEntries(Object.entries(held.T1).map(([k, h]) => [k, { ...metrics(simulate(h)), avgEquity: round(mean(h.slice(i0, i1))) }])),
  T1cost20: Object.fromEntries(Object.entries(held.T1).map(([k, h]) => [k, metrics(simulate(h, COST_HIGH))])),
  T5: Object.fromEntries(Object.entries(held.T5).map(([k, h]) => [k, metrics(simulate(h))])),
  E1: Object.fromEntries(Object.entries(held.E1).map(([k, h]) => [k, metrics(simulate(h))])),
  buyHold: metrics(simulate(bh, 0)),
}
// 平均仓位相同的恒定比例（同等暴露参照，只报告）
const sameExposure = Object.fromEntries(Object.entries(held.T1).map(([k, h]) => {
  const w = mean(h.slice(i0, i1)); return [k, { weight: round(w, 4), ...metrics(simulate(new Array(dates.length).fill(w), 0)) }]
}))

const events = findEvents()
if (FROZEN_EVENTS) {
  const got = JSON.stringify(events.map(e => [e.peak, e.trough, e.end]))
  if (got !== JSON.stringify(FROZEN_EVENTS)) throw new Error(`急跌段清单与写死清单不一致：${got}`)
}
const segRet = (h, a, b, cost = COST) => {
  const ia = indexOf.get(a); const ib = indexOf.get(b)
  const s = simulate(h, cost, ia, ib)
  return s.nav.at(-1) - 1
}
const eventRows = events.map(e => ({
  ...e,
  drop: { ...Object.fromEntries(Object.entries(held.T1).map(([k, h]) => [k, round(segRet(h, e.peak, e.trough), 4)])), buyHold: round(segRet(bh, e.peak, e.trough, 0), 4) },
  rebound: { ...Object.fromEntries(Object.entries(held.T1).map(([k, h]) => [k, round(segRet(h, e.trough, e.end), 4)])), buyHold: round(segRet(bh, e.trough, e.end, 0), 4) },
  avgEquityDrop: Object.fromEntries(Object.entries(held.T1).map(([k, h]) => [k, round(mean(h.slice(indexOf.get(e.peak), indexOf.get(e.trough))), 3)])),
}))
const chain = (key, k) => round(eventRows.reduce((p, e) => p * (1 + e[key][k]), 1) - 1, 4)
const eventTotals = Object.fromEntries([...Object.keys(series), 'buyHold'].map(k => [k, { drop: chain('drop', k), rebound: chain('rebound', k), both: round((1 + chain('drop', k)) * (1 + chain('rebound', k)) - 1, 4) }]))
// 晚一周执行下的分段合计
const eventTotalsT5 = Object.fromEntries(Object.entries(held.T5).map(([k, h]) => [k, {
  drop: round(events.reduce((p, e) => p * (1 + segRet(h, e.peak, e.trough)), 1) - 1, 4),
  rebound: round(events.reduce((p, e) => p * (1 + segRet(h, e.trough, e.end)), 1) - 1, 4),
}]))

// 检验力的粗算（与审稿口径一致：SE(ΔS) ≈ sqrt(2(1−ρ)/T)）
const weekly = () => { const out = []; for (let j = i0 + 1; j <= i1; j += 1) if (isWeekEnd(j) || j === i1) out.push(j); return out }
const wk = weekly()
const weeklyExcess = h => { const s = simulate(h); const navAt = j => s.nav[j - i0]; const out = []; let prev = i0
  for (const j of wk) { let c = 1; for (let t = prev + 1; t <= j; t += 1) c *= 1 + cashRet[t]; out.push(navAt(j) / navAt(prev) - c); prev = j } return out }
const corr = (a, b) => { const ma = mean(a); const mb = mean(b); let s = 0; let sa = 0; let sb = 0
  for (let k = 0; k < a.length; k += 1) { s += (a[k] - ma) * (b[k] - mb); sa += (a[k] - ma) ** 2; sb += (b[k] - mb) ** 2 } return s / Math.sqrt(sa * sb) }
const exM = weeklyExcess(held.T1.Mprime)
const T = years(NAV_START, NAV_END)
const power = Object.fromEntries(['K1', 'K2'].map(k => {
  const rho = corr(weeklyExcess(held.T1[k]), exM)
  const se = Math.sqrt(2 * (1 - rho) / T)
  return [k, { trackingCorrWeekly: round(rho, 4), seSharpeDiff: round(se, 4), neededDiff95: round(1.96 * se, 4) }]
}))

const report = {
  id: 'L-050', date: '2026-11-28', computedAt: new Date().toISOString(), status: '描述（不判定）',
  note: '1959–1972 描述性对比；1973–2026 只有换档与换手计数：这段的标普日收盘只用于算档位（战术条件），股息率与现金利率在进入计算前即截掉，不计算任何收益、回撤、波动或夏普（L-016 / L-017 冷却至 2027-02-23）。',
  definitions: {
    decisions: 'M / M′：每月最后一个交易日；K1 / K2：每个 ISO 周最后一个交易日 ∪ 每月最后一个交易日（修正 C）',
    K2: '月末用当日全量档重置为基线并冻结宏观组件；周中只用最新月内均价重估战术条件，目标只能比当前更防守；月内不回补；下个月末再重置',
    execution: '主口径：所有规则 t 日收盘决策、t+1 个交易日收盘成交；稳健性：t+5 个交易日（晚一周）；月度规则另报次月第 3 个交易日（E1，现行执行日）',
    holding: '持有期按目标权重逐日计收益（不计价格漂移，与 L-016 / L-017 相同），只在目标权重变化时交易并收成本',
    weight: '股票权重 = 档位股票占比 × 80% 上限，其余现金（3 个月国库券，按月利率在当月交易日均摊）；股息按当月股息率均摊',
    cost: '单边 0.10% × 组合换手；另报 0.20%',
    whipsaw: '一次换档后在 35（另报 91）个日历日内的下一次换档回到原档，计 1 次反复换档',
    events: '标普价格指数日收盘、窗口起点起算的历史高点；跌幅 ≥ 10% 为急跌段（前高 → 最低点），最低点 → 收复前高（或窗口末）为反弹段；分段收益为各规则扣成本净值在段内的变化，多段按复利连乘合计',
    turnover80: '计数口径：相邻目标档股票占比差之和 × 80%；在本文持有口径下等于实际换手',
  },
  window: { navStart: NAV_START, navEnd: NAV_END, years: round(T, 4) },
  fixImpact, counts, yearly,
  performance1959to1972: { labels: RULES, ...perf, sameExposure },
  events: eventRows, eventTotals, eventTotalsT5,
  power,
  oldCountForReference: { main: oldCount.windows.main.strategies, veto: oldCount.windows.veto.strategies },
  inputs: Object.fromEntries(Object.entries(FILES).map(([k, p]) => [k, { path: p.replace(root, ''), sha256: sha(p) }])),
}
writeFileSync(here('./report.json'), JSON.stringify(report, null, 2) + '\n')

// ---------------- ui.json ----------------
const pct = (x, d = 1) => `${(x * 100).toFixed(d)}%`
const c = counts.main.rules; const c2 = counts.countOnly.rules; const p = perf.T1
const ui = {
  title: '每周定档 vs 每月定档（L-050）',
  date: '2026-11-28',
  statusText: '描述（不判定）',
  summary: '1959–1972 年按周定档换档与反复换档更多，收益和回撤与按月相差很小；样本小、检验力低，不构成证据，维持按月。',
  keyFacts: [
    { label: '每年换档（1959–1972）', value: `按月 ${c.Mprime.changesPerYear.toFixed(1)} 次；K1 ${c.K1.changesPerYear.toFixed(1)} 次；K2 ${c.K2.changesPerYear.toFixed(1)} 次` },
    { label: '35 天内又换回原档（每年）', value: `按月 ${c.Mprime.whipsawPerYear35.toFixed(1)} 次；K1 ${c.K1.whipsawPerYear35.toFixed(1)} 次；K2 ${c.K2.whipsawPerYear35.toFixed(1)} 次` },
    { label: '年化收益（扣 0.1% 成本）', value: `按月 ${pct(p.Mprime.cagr, 2)}；K1 ${pct(p.K1.cagr, 2)}；K2 ${pct(p.K2.cagr, 2)}` },
    { label: '最大回撤', value: `按月 ${pct(p.Mprime.maxDd)}；K1 ${pct(p.K1.maxDd)}；K2 ${pct(p.K2.maxDd)}` },
    { label: '每年换档（1973–2026，只计数）', value: `按月 ${c2.Mprime.changesPerYear.toFixed(1)} 次；K1 ${c2.K1.changesPerYear.toFixed(1)} 次；K2 ${c2.K2.changesPerYear.toFixed(1)} 次` },
    { label: '要看出差别所需夏普差', value: `约 ${power.K1.neededDiff95.toFixed(2)}；实际 K1 ${(p.K1.sharpe - p.Mprime.sharpe >= 0 ? '+' : '')}${(p.K1.sharpe - p.Mprime.sharpe).toFixed(3)}、K2 ${(p.K2.sharpe - p.Mprime.sharpe).toFixed(3)}` },
  ],
  rows: Object.entries(RULES).map(([k, label]) => ({
    rule: label, 年化: pct(p[k].cagr), 最大回撤: pct(p[k].maxDd), 换档每年: c[k].changesPerYear, 换手每年: pct(c[k].turnover80PerYear, 0),
    急跌段合计: pct(eventTotals[k].drop), 反弹段合计: pct(eventTotals[k].rebound),
  })).concat([{ rule: '标普全收益（买入持有）', 年化: pct(perf.buyHold.cagr), 最大回撤: pct(perf.buyHold.maxDd), 换档每年: 0, 换手每年: '0%', 急跌段合计: pct(eventTotals.buyHold.drop), 反弹段合计: pct(eventTotals.buyHold.rebound) }]),
  counts1973: Object.entries(RULES).map(([k, label]) => ({ rule: label, 换档: c2[k].changes, 换档每年: c2[k].changesPerYear, 反复换档: c2[k].whipsaw.within35d, 换手每年: pct(c2[k].turnover80PerYear, 0) })),
  caveats: [
    '1959–1972 年缺周度宏观输入（初请 1967 年起、金融条件 1971 年起），周中变化几乎只来自价格，与已否掉的按日执行（L-017）、月中刹车（L-016）是同一机制。',
    '只有约 13 年、5 段急跌；检验力很低，这些差异不构成证据，也没有通过 / 不通过判定。',
    '1973–2026 年在冷却期内（至 2027-02-23），只数换档与换手，没有计算任何收益或回撤。',
    '收益按目标权重逐日计、不计价格漂移；成本单边 0.1%；1959–1972 年早期数据部分为修订值。',
  ],
}
writeFileSync(here('./ui.json'), JSON.stringify(ui, null, 2) + '\n')

// ---------------- 控制台摘要 ----------------
console.log(JSON.stringify({ fixImpact, counts: { main: counts.main.rules, countOnly: counts.countOnly.rules, oldK1: [counts.main.oldK1WeekEndOnly, counts.countOnly.oldK1WeekEndOnly] }, perf, sameExposure, events: eventRows, eventTotals, eventTotalsT5, power }, null, 1))
