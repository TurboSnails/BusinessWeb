// L-140 前推记录的纯计算部分：沪深 300「股债性价比（ERP）便宜时满仓，否则听光大 RSRS」（L-135 探索格 E9 原样）。
// 口径见 docs/research/erp-rsrs-forward-2026-12-06/SPEC.md（冻结），与 L-135 run.py 的 E9 逐日一致（check-formula.json）：
//   RSRS：18 日最高价对最低价 OLS 得 β、R²；β 的 600 日标准分（样本标准差）× R²；> 0.7 持有、< −0.7 空仓、其余维持。
//   ERP：月末 100 / 乐咕滚动 PE − 10 年国债；60 个月标准分（含当月，样本标准差）≥ +1 为便宜，从月末当天起生效到下个月末。
//   目标仓位 G_t = max(便宜, RSRS 状态)；第 d 日收益用 G_{d−2}；单边 0.1% × 仓位变动；空仓部分按一年期定存利率 × 日历天数 / 365。
// 记录（days、erp）只追加、不改写；nav、summary、current、decision、state 每次由 days 推出（确定性）。
import { addDays, hasHolidayCalendar, isTradingDay } from './trading-calendar.mjs'

export const STUDY = 'L-140'
export const SPEC = 'docs/research/erp-rsrs-forward-2026-12-06/SPEC.md'
export const SOURCE_STUDY = 'L-135 E9'
export const BASE = '2026-12-07'
export const WARMUP_END = '2026-12-04'
export const FIRST_DECISION = '2029-12-07'
export const FINAL_DECISION = '2031-12-08'
export const N = 18
export const M = 600
export const THRESH = 0.7
export const ERP_WIN = 60
export const ERP_CHEAP = 1
export const COST = 0.001
/** 人民银行一年期定存基准利率（年利率 %，自生效日起）；调整时按生效日追加（SPEC 第 2 节：数据更新，不算改规则） */
export const CASH_RATES = [['2015-10-24', 1.5]]
export const BIG_DROP = -0.2
export const D1_GAP = 0.10
export const D2_TOL = 0.01
export const NOT_HOLD_TOL = 0.01
export const LATE_SHARE = 0.1
export const MIN_ANNUAL_DAYS = 20
export const COLUMNS = ['date', 'high', 'low', 'close', 'h00300', 'beta', 'r2', 'score', 'rsrs', 'erpMonth', 'erpZ', 'cheap', 'signal', 'flags']
export const STRATEGIES = ['E9', 'RSRS', 'HOLD', 'K']
export const RULE = '沪深 300（000300）每日用最近 18 天最高价对最低价回归，斜率的 600 日标准分乘 R² 为 RSRS 值，> 0.7 持有、< −0.7 空仓、其余维持（光大 RSRS）；每月末股债性价比（100 / 乐咕滚动市盈率 − 10 年国债）处于近 60 个月 +1 倍标准差以上时，整个下月一律满仓，否则听 RSRS。收盘出信号、次一交易日收盘调仓，持有沪深 300 全收益，单边 0.1%，空仓部分按一年期定存计息。'

const C = Object.fromEntries(COLUMNS.map((c, i) => [c, i]))
export const col = (row, name) => row[C[name]]
export const num = (x) => (x === null || x === undefined || typeof x === 'boolean' || ['', '-'].includes(String(x).trim()) || !Number.isFinite(Number(x)) ? null : Number(x))
export const round = (x, n) => (x === null || x === undefined || !Number.isFinite(x) ? null : Math.round(x * 10 ** n) / 10 ** n)
const r8 = (x) => round(x, 8)
export const ym = (d) => d.slice(0, 7)
export function ymAdd(m, k) {
  let y = +m.slice(0, 4); let mo = +m.slice(5, 7) - 1 + k
  y += Math.floor(mo / 12); mo = ((mo % 12) + 12) % 12
  return `${y}-${String(mo + 1).padStart(2, '0')}`
}

// ---------------------------------------------------------------- 交易日历

export function nextTradingDay(d) { let x = addDays(d, 1); while (!isTradingDay('cn', x)) x = addDays(x, 1); return x }
/** 下一个交易日落在下个月即为月末（SPEC 第 2 节） */
export const isMonthEnd = (d) => ym(nextTradingDay(d)) !== ym(d)
/** 第 t 日的行与月末 V 的时限：t 之后第一个交易日北京 15:00（UTC 07:00） */
export const deadlineMs = (d, nextDay = nextTradingDay) => Date.parse(`${nextDay(d)}T07:00:00Z`)
export const DEFAULT_CAL = { isMonthEnd, nextTradingDay }

// ---------------------------------------------------------------- 信号

/** 窗口 [end − n + 1, end] 的 OLS High = α + β·Low → { beta, r2 }（两遍法，中心化求和） */
export function olsHL(high, low, end, n = N) {
  if (end < n - 1) return { beta: null, r2: null }
  let sx = 0, sy = 0
  for (let i = end - n + 1; i <= end; i++) { sx += low[i]; sy += high[i] }
  const mx = sx / n, my = sy / n
  let cxy = 0, cxx = 0, cyy = 0
  for (let i = end - n + 1; i <= end; i++) {
    const dx = low[i] - mx, dy = high[i] - my
    cxy += dx * dy; cxx += dx * dx; cyy += dy * dy
  }
  return { beta: cxy / cxx, r2: (cxy * cxy) / (cxx * cyy) }
}

/** 最后一个值相对 values（取最后 m 个）的标准分，样本标准差；不足 m 个返回 null */
export function zLast(values, m) {
  if (values.length < m || values.slice(-m).some((v) => v === null)) return null
  const w = values.slice(-m)
  let s = 0
  for (const v of w) s += v
  const mean = s / m
  let q = 0
  for (const v of w) q += (v - mean) ** 2
  const sd = Math.sqrt(q / (m - 1))
  return sd > 0 ? (w[m - 1] - mean) / sd : null
}

/** 全序列 RSRS：beta、r2、score（不足 n + m − 1 根为 null） */
export function rsrsSeries(high, low, { n = N, m = M } = {}) {
  const beta = [], r2 = [], score = []
  for (let i = 0; i < high.length; i++) {
    const o = olsHL(high, low, i, n)
    beta.push(o.beta); r2.push(o.r2)
    const z = o.beta === null ? null : zLast(beta.slice(Math.max(0, i - m + 1), i + 1), m)
    score.push(z === null ? null : z * o.r2)
  }
  return { beta, r2, score }
}

/** 滞回：> s → 1，< −s → 0，其余维持；null → 0（与 run.py hysteresis 相同） */
export function stepState(prev, score, s = THRESH) {
  if (score === null || score === undefined || Number.isNaN(score)) return 0
  if (score > s) return 1
  if (score < -s) return 0
  return prev
}
export function hysteresis(scores, init = 0, s = THRESH) {
  let st = init
  return scores.map((v) => (st = stepState(st, v, s)))
}

/** 月度 ERP 序列（升序 [month, erp]）→ 每月 { z, cheap }：60 个月滚动标准分，不足为 null、cheap 0 */
export function erpMonthly(rows, win = ERP_WIN) {
  const vals = rows.map((r) => r[1])
  return rows.map((r, i) => {
    const z = i + 1 >= win ? zLast(vals.slice(0, i + 1), win) : null
    return { month: r[0], erp: r[1], z, cheap: z !== null && z >= ERP_CHEAP ? 1 : 0 }
  })
}

// ---------------------------------------------------------------- 现金与净值

export function cashRateAt(date, rates = CASH_RATES) {
  let r = null
  for (const [d, v] of rates) if (d <= date) r = v
  return r
}
/** prev 收盘到 date 收盘的现金收益：date 适用的年利率 × 日历天数 / 365 */
export function cashReturn(prev, date, rates = CASH_RATES) {
  const rate = cashRateAt(date, rates)
  if (rate === null) throw new Error(`${date} 没有现金利率`)
  const days = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${prev}T00:00:00Z`)) / 864e5)
  return rate / 100 * days / 365
}

/**
 * 逐日净值（nav[0] = 1 为基点）。closes：H00300 收盘；w[j]（j ≥ 1）为第 j 个收益日的仓位，w[0] 为基点前的仓位（建仓前 0）。
 * net_j = w_j·R_j + (1 − w_j)·c_j − cost·|w_j − w_{j−1}|。
 */
export function navOf(dates, closes, w, { cost = COST, rates = CASH_RATES } = {}) {
  const nav = [1]
  for (let j = 1; j < dates.length; j++) {
    const r = closes[j] / closes[j - 1] - 1
    const c = cashReturn(dates[j - 1], dates[j], rates)
    nav.push(nav[j - 1] * (1 + w[j] * r + (1 - w[j]) * c - cost * Math.abs(w[j] - w[j - 1])))
  }
  return nav
}

/** 年化按日历日 / 365.25（与 L-135 metrics 相同），最大回撤按日终净值（含起点 1） */
export function curveStats(nav, dates, tradingDays) {
  const total = nav.at(-1) / nav[0] - 1
  const years = (Date.parse(`${dates.at(-1)}T00:00:00Z`) - Date.parse(`${dates[0]}T00:00:00Z`)) / 864e5 / 365.25
  let peak = -Infinity, mdd = 0
  for (const x of nav) { peak = Math.max(peak, x); mdd = Math.min(mdd, x / peak - 1) }
  const annual = tradingDays >= MIN_ANNUAL_DAYS && years > 0 ? (1 + total) ** (1 / years) - 1 : null
  return { total, annual, maxDrawdown: mdd }
}

/** from 到 through 的满月数 */
export function fullMonths(from, through) {
  const [y1, m1, d1] = from.split('-').map(Number)
  const [y2, m2, d2] = through.split('-').map(Number)
  return Math.max(0, (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0))
}

// ---------------------------------------------------------------- 判定

/** SPEC 第 5 节：s = { A, M, AH, MH, AK }（小数） */
export function gatesOf({ A, M: mdd, AH, MH, AK }) {
  const bigDrop = MH <= BIG_DROP
  const D1 = mdd - MH >= D1_GAP
  const D2 = A >= AH - D2_TOL
  const D3 = A > AK
  const fails = A < AH - NOT_HOLD_TOL || mdd < MH || A < AK - NOT_HOLD_TOL
  let verdict
  if (bigDrop && D1 && D2 && D3) verdict = '前推确认'
  else if (fails) verdict = '前推不成立'
  else if (!bigDrop && D2 && D3) verdict = '暂未证伪'
  else verdict = '不确定'
  return { bigDrop, D1, D2, D3, fails, verdict }
}
/** 最后一次判定：确认 / 不成立 / 其余「前推部分成立」 */
export const finalVerdict = (g) => (g.verdict === '前推确认' ? '前推确认' : g.fails ? '前推不成立' : '前推部分成立')

// ---------------------------------------------------------------- 由 days 推出

/** 仓位序列：第 j 个收益日用 G_{j−2}（j = 1 用预热快照 12-04 的 G） */
export function weightsFrom(rows, initial, name = 'signal') {
  const w = [0]
  for (let j = 1; j < rows.length; j++) w.push(j === 1 ? initial : col(rows[j - 2], name))
  return w
}

function evaluate(rows, warmupState) {
  const dates = rows.map((r) => r[0])
  const closes = rows.map((r) => col(r, 'h00300'))
  const w9 = weightsFrom(rows, warmupState.signal)
  const wr = weightsFrom(rows, warmupState.rsrs, 'rsrs')
  const nav = { E9: navOf(dates, closes, w9), RSRS: navOf(dates, closes, wr), HOLD: navOf(dates, closes, rows.map(() => 1), { cost: 0 }) }
  const n = rows.length - 1
  const avgW = n ? w9.slice(1).reduce((a, b) => a + b, 0) / n : 0
  nav.K = navOf(dates, closes, rows.map(() => avgW), { cost: 0 })
  const stat = (k) => curveStats(nav[k], dates, n)
  const s = Object.fromEntries(STRATEGIES.map((k) => [k, stat(k)]))
  const trades = w9.slice(1).filter((x, i) => x !== w9[i]).length
  return { dates, nav, s, avgW, avgRsrs: n ? wr.slice(1).reduce((a, b) => a + b, 0) / n : 0, trades, n }
}

function gatesFromEval(e) {
  const { E9, HOLD, K } = e.s
  if (E9.annual === null || HOLD.annual === null || K.annual === null) return null
  return gatesOf({ A: E9.annual, M: E9.maxDrawdown, AH: HOLD.annual, MH: HOLD.maxDrawdown, AK: K.annual })
}

export function derive({ days, warmupState, base = BASE, firstDecision = FIRST_DECISION, finalDecision = FINAL_DECISION }) {
  const rows = [...days].sort((a, b) => a[0].localeCompare(b[0]))
  const emptyNav = { dates: [], ...Object.fromEntries(STRATEGIES.map((k) => [k, []])) }
  if (!rows.length) {
    return { nav: emptyNav, summary: null, current: null, decision: null, state: stateOf(rows, warmupState) }
  }
  const e = evaluate(rows, warmupState)
  const nav = { dates: e.dates, ...Object.fromEntries(STRATEGIES.map((k) => [k, e.nav[k].map(r8)])) }
  let summary = null, current = null, decision = null
  const late = rows.filter((r) => col(r, 'flags').includes('late')).length
  if (rows.length >= 2) {
    const through = e.dates.at(-1)
    const pack = (k) => ({ total: r8(e.s[k].total), annual: r8(e.s[k].annual), maxDrawdown: r8(e.s[k].maxDrawdown) })
    summary = {
      from: base, through, tradingDays: e.n, months: fullMonths(base, through),
      strategies: Object.fromEntries(STRATEGIES.map((k) => [k, pack(k)])),
      avgPosition: r8(e.avgW), avgRsrsPosition: r8(e.avgRsrs), trades: e.trades,
      cheapDays: rows.filter((r) => col(r, 'cheap') === 1).length, lateRows: late,
      erpMissingMonths: rows.filter((r) => col(r, 'flags').includes('erpMissing')).length,
    }
    const g = gatesFromEval(e)
    if (g) current = g
    const at = (date) => rows.findIndex((r) => r[0] >= date)
    const lateTooMany = (sub) => sub.filter((r) => col(r, 'flags').includes('late')).length / (sub.length - 1) > LATE_SHARE
    const DESCRIBE = '只描述、不判定（迟写行超过区间交易日的 1/10）'
    const i1 = at(firstDecision)
    if (i1 > 0) {
      const sub = rows.slice(0, i1 + 1)
      const g1 = gatesFromEval(evaluate(sub, warmupState))
      decision = { kind: 'first', date: rows[i1][0], ...g1, ...(lateTooMany(sub) ? { verdict: DESCRIBE } : {}) }
      const i2 = at(finalDecision)
      if (i2 > 0 && ['暂未证伪', '不确定'].includes(decision.verdict)) {
        const sub2 = rows.slice(0, i2 + 1)
        const g2 = gatesFromEval(evaluate(sub2, warmupState))
        decision = { kind: 'final', date: rows[i2][0], ...g2, verdict: lateTooMany(sub2) ? DESCRIBE : finalVerdict(g2), first: { date: rows[i1][0], verdict: decision.verdict } }
      }
    }
  }
  return { nav, summary, current, decision, state: stateOf(rows, warmupState) }
}

function stateOf(rows, ws) {
  const last = rows.at(-1)
  if (!last) {
    return { asOf: ws.date, fromWarmup: true, score: ws.rsrsScore, rsrs: ws.rsrs, erpMonth: ws.cheapMonth, erpZ: ws.erpZ, cheap: ws.cheap, signal: ws.signal, positionNext: ws.signal, positionAfter: null }
  }
  const prev = rows.at(-2)
  return {
    asOf: last[0], fromWarmup: false, score: col(last, 'score'), rsrs: col(last, 'rsrs'), erpMonth: col(last, 'erpMonth'), erpZ: col(last, 'erpZ'),
    cheap: col(last, 'cheap'), signal: col(last, 'signal'),
    // 下一交易日的收益用上一行（最后一行的前一行）的 G，再下一个交易日用最后一行的 G
    positionNext: prev ? col(prev, 'signal') : ws.signal, positionAfter: col(last, 'signal'),
  }
}

// ---------------------------------------------------------------- ERP（L-057 前推记录行）

/** l057.jsonl 全文 → Map(月份 → 行)；只做 JSON 解析（哈希链由 L-057 自己的脚本校验） */
export function parseL057(text) {
  const out = new Map()
  for (const line of String(text ?? '').split('\n')) {
    if (!line.trim()) continue
    let row
    try { row = JSON.parse(line) } catch { continue }
    if (typeof row?.decision_date === 'string') out.set(ym(row.decision_date), row)
  }
  return out
}

/** 预热快照的 ERP 原料 → Map(月份 → erp) */
export function warmupErp(warmup) {
  return new Map((warmup.erp ?? []).map((r) => [r[0], 100 / r[2] - r[4]]))
}

/** 月份 k 在 z 窗口里的值：≤ 预热最后一个月取快照；之后取 L-057 行里 pe_lg 与 y10 都有值的月份（不论写入早晚） */
function windowValue(k, wErp, lastWarmMonth, l057) {
  if (k <= lastWarmMonth) return wErp.get(k) ?? null
  const r = l057.get(k)
  const pe = num(r?.pe_lg), y = num(r?.y10)
  return r && !r.missing && pe > 0 && y !== null ? 100 / pe - y : null
}

/**
 * 决策月 m（月末交易日 D）的 V：
 *   L-057 当月行可用（不是 missing、pe_lg 与 y10 有值、written_at ≤ D 的时限）→ { status: 'ok', entry }；
 *   不可用且 nowMs 未过时限 → { status: 'wait' }；过了时限 → { status: 'missing', entry }（V = 0）。
 */
export function decideErp({ m, D, l057, warmup, nowMs, cal = DEFAULT_CAL }) {
  const wErp = warmupErp(warmup)
  const lastWarm = warmup.erp.at(-1)[0]
  const limit = deadlineMs(D, cal.nextTradingDay)
  const r = l057.get(m)
  const pe = num(r?.pe_lg), y = num(r?.y10)
  const written = r?.written_at ? Date.parse(r.written_at) : NaN
  const usable = r && !r.missing && pe > 0 && y !== null && Number.isFinite(written) && written <= limit
  if (!usable) {
    if (nowMs < limit) return { status: 'wait', reason: r ? `L-057 ${m} 行不可用（${r.missing ? 'missing' : pe > 0 ? '写入晚于时限' : '没有乐咕 PE'}）` : `L-057 还没写 ${m} 行` }
    const why = !r ? 'L-057 当月行在时限前不存在' : r.missing ? 'L-057 当月行为 missing' : !(pe > 0) ? 'L-057 当月没有乐咕 PE（切换了中证官网）' : y === null ? 'L-057 当月没有 10 年国债' : 'L-057 当月行写入晚于时限'
    return { status: 'missing', entry: { month: m, decisionDate: D, pe: pe ?? null, y10: y ?? null, source: r ? `L-057 ${r.decision_date}` : null, erp: null, z: null, cheap: 0, status: 'missing', note: why } }
  }
  const prior = []
  for (let k = ymAdd(m, -1); prior.length < ERP_WIN - 1 && k >= '2005-01'; k = ymAdd(k, -1)) {
    const v = windowValue(k, wErp, lastWarm, l057)
    if (v !== null) prior.unshift(v)
  }
  const erp = 100 / pe - y
  const z = prior.length === ERP_WIN - 1 ? zLast([...prior, erp], ERP_WIN) : null
  return {
    status: 'ok',
    entry: {
      month: m, decisionDate: D, pe, y10: y, source: `L-057 ${r.decision_date}（${r.pe_source ?? 'legulegu'}；${r.y10_source ?? ''}；写入 ${r.written_at}）`,
      erp: round(erp, 10), z: round(z, 10), cheap: z !== null && z >= ERP_CHEAP ? 1 : 0, status: 'ok',
      ...(r.decision_date !== D ? { note: `L-057 决策日 ${r.decision_date} 与本记录月末 ${D} 不同` } : {}),
    },
  }
}

// ---------------------------------------------------------------- 记录维护

export function emptyRecord(warmup, generatedAt = null) {
  return {
    study: STUDY, spec: SPEC, source: SOURCE_STUDY, since: BASE, basePoint: BASE, warmupEnd: WARMUP_END, generatedAt, rule: RULE,
    params: {
      n: N, m: M, threshold: THRESH, erpWindow: ERP_WIN, erpCheapZ: ERP_CHEAP, cost: COST, cashRates: CASH_RATES,
      firstDecision: FIRST_DECISION, finalDecision: FINAL_DECISION, bigDrop: BIG_DROP, d1Gap: D1_GAP, d2Tol: D2_TOL, lateShare: LATE_SHARE,
      warmup: 'scripts/research/erp-rsrs-forward/warmup.json', erpSource: 'public/data/erp-forward/l057.jsonl',
    },
    warmupState: warmup.state,
    columns: COLUMNS, days: [], erp: [],
    ...derive({ days: [], warmupState: warmup.state }),
  }
}

/**
 * 生成新的记录（只追加）。
 * bars：Map(date → { high, low, close })（中证官网 000300，预热之后的交易日）；h00300：Map(date → close)；
 * l057：parseL057 的结果；closedDay：最近一个已收盘的交易日（北京时间）；nowMs：当前时刻；
 * opts.cal（核对用）替换交易日历函数；opts.base / warmupEnd 同理。
 * 返回 { record, added, conflicts, alarms, deferred }。
 */
export function buildRecord({ previous, warmup, bars, h00300, l057, closedDay, nowMs, generatedAt = null, cal = DEFAULT_CAL, base = BASE, warmupEnd = WARMUP_END, firstDecision, finalDecision }) {
  if (warmup.state.date !== warmupEnd || warmup.bars.at(-1)[0] !== warmupEnd) throw new Error(`预热快照截止日不是 ${warmupEnd}`)
  const prev = previous ?? emptyRecord(warmup)
  const days = (prev.days ?? []).map((r) => structuredClone(r))
  const erp = (prev.erp ?? []).map((e) => structuredClone(e))
  const conflicts = [], alarms = [], added = []
  let deferred = null

  // 官网重取值与已记值核对（冻结值不改，只报告）
  for (const r of days) {
    const b = bars.get(r[0]), h = h00300.get(r[0])
    if (b) for (const k of ['high', 'low', 'close']) if (Math.abs(b[k] - col(r, k)) > 1e-6) conflicts.push(`${r[0]} ${k} 官网 ${b[k]} ≠ 已记 ${col(r, k)}`)
    if (h !== undefined && Math.abs(h - col(r, 'h00300')) > 1e-6) conflicts.push(`${r[0]} H00300 官网 ${h} ≠ 已记 ${col(r, 'h00300')}`)
  }

  // 预热 + 已记行 → β 计算用的最高 / 最低序列，并复算已记行的 RSRS 值与状态
  const high = warmup.bars.map((b) => b[1]), low = warmup.bars.map((b) => b[2])
  const betas = high.map((_, i) => olsHL(high, low, i).beta)
  const pushBar = (hi, lo) => { high.push(hi); low.push(lo) }
  let state = warmup.state.rsrs
  for (const r of days) {
    pushBar(col(r, 'high'), col(r, 'low'))
    const o = olsHL(high, low, high.length - 1)
    betas.push(o.beta)
    const z = zLast(betas.slice(-M), M)
    const score = z === null ? null : z * o.r2
    state = stepState(state, score)
    if (Math.abs(round(score, 10) - col(r, 'score')) > 1e-8) conflicts.push(`${r[0]} RSRS 值复算 ${round(score, 10)} ≠ 已记 ${col(r, 'score')}`)
    if (state !== col(r, 'rsrs')) conflicts.push(`${r[0]} RSRS 状态复算 ${state} ≠ 已记 ${col(r, 'rsrs')}`)
  }

  const lastErp = () => (erp.length ? erp.at(-1) : { month: warmup.state.cheapMonth, z: warmup.state.erpZ, cheap: warmup.state.cheap })
  const lastDate = days.length ? days.at(-1)[0] : warmupEnd
  const calendar = [...bars.keys()].filter((d) => d > lastDate && d <= closedDay).sort()
  if (!days.length && calendar.length && calendar[0] < base) throw new Error(`预热截止日与基点之间有交易日 ${calendar[0]}`)

  for (const d of calendar) {
    const expected = cal.nextTradingDay(days.at(-1)?.[0] ?? warmupEnd)
    if (expected < d && hasHolidayCalendar('cn', expected)) {
      deferred = `${expected} 沪深 300 日线缺失，等待补齐`
      if (nowMs > deadlineMs(expected, cal.nextTradingDay)) alarms.push(`${expected} 过了时限仍没写入：${deferred}`)
      break
    }
    const b = bars.get(d), h = h00300.get(d)
    const limit = deadlineMs(d, cal.nextTradingDay)
    if (!(b?.high > 0 && b?.low > 0 && b?.close > 0) || !(h > 0)) {
      deferred = `${d} 收盘未齐（000300 ${b ? `${b.high}/${b.low}/${b.close}` : '无'}，H00300 ${h ?? '无'}）`
      if (nowMs > limit) alarms.push(`${d} 过了时限仍没写入：${deferred}`)
      break
    }
    const flags = []
    if (!days.length) flags.push('base')
    // 上个月没有 V（日历认错月末）：在这一行补出上月的 V，晚一天生效
    let le = lastErp()
    const prevMonth = ymAdd(ym(d), -1)
    if (le.month < prevMonth && days.length && prevMonth > (warmup.erp.at(-1)[0])) {
      const D = days.at(-1)[0]
      const res = decideErp({ m: prevMonth, D, l057, warmup, nowMs: Infinity, cal })
      erp.push({ ...res.entry, flags: ['erpMonthEndLate'] })
      flags.push('erpMonthEndLate')
      if (res.status === 'missing') { flags.push('erpMissing'); alarms.push(`${prevMonth} 的 V 取不到（${res.entry.note}），本月只听 RSRS`) }
      le = lastErp()
    }
    if (cal.isMonthEnd(d)) {
      const res = decideErp({ m: ym(d), D: d, l057, warmup, nowMs, cal })
      if (res.status === 'wait') { deferred = `${d} 是月末，等 L-057 写入 ${ym(d)} 的 ERP（${res.reason}）`; break }
      erp.push(res.entry)
      if (res.status === 'missing') { flags.push('erpMissing'); alarms.push(`${ym(d)} 的 V 取不到（${res.entry.note}），本月只听 RSRS`) }
      le = lastErp()
    }
    pushBar(b.high, b.low)
    const o = olsHL(high, low, high.length - 1)
    betas.push(o.beta)
    const z = zLast(betas.slice(-M), M)
    const score = z === null ? null : z * o.r2
    state = stepState(state, score)
    if (nowMs > limit) { flags.push('late'); alarms.push(`${d} 晚于时限写入（信号照规则算）`) }
    const row = [d, b.high, b.low, b.close, h, round(o.beta, 10), round(o.r2, 10), round(score, 10), state, le.month, le.z ?? null, le.cheap, Math.max(le.cheap, state), flags]
    days.push(row)
    added.push(d)
  }

  const record = {
    ...emptyRecord(warmup, generatedAt), days, erp,
    ...derive({ days, warmupState: warmup.state, base, ...(firstDecision ? { firstDecision } : {}), ...(finalDecision ? { finalDecision } : {}) }),
  }
  return { record, added, conflicts, alarms, deferred }
}

/** 已写入的行、erp 条目与表头不得改动或删除，也不得在已记区间内补录 */
export function frozenViolations(previous, next) {
  if (!previous) return []
  const errors = []
  for (const k of ['study', 'since', 'basePoint', 'warmupEnd']) if (previous[k] !== next[k]) errors.push(`表头 ${k}`)
  if (JSON.stringify(previous.columns) !== JSON.stringify(next.columns)) errors.push('表头 columns')
  if (previous.warmupState && JSON.stringify(previous.warmupState) !== JSON.stringify(next.warmupState)) errors.push('表头 warmupState')
  const prevDays = previous.days ?? [], nextDays = next.days ?? []
  for (let i = 0; i < prevDays.length; i++) if (JSON.stringify(prevDays[i]) !== JSON.stringify(nextDays[i])) errors.push(`行 ${prevDays[i][0]}`)
  const prevErp = previous.erp ?? [], nextErp = next.erp ?? []
  for (let i = 0; i < prevErp.length; i++) if (JSON.stringify(prevErp[i]) !== JSON.stringify(nextErp[i])) errors.push(`ERP ${prevErp[i].month}`)
  const lastKnown = prevDays.at(-1)?.[0]
  if (lastKnown) for (const r of nextDays.slice(prevDays.length)) if (r[0] <= lastKnown) errors.push(`补录 ${r[0]}`)
  return errors
}

// ---------------------------------------------------------------- 解析

/**
 * 中证指数官网 index-perf → Map(date → { high, low, close })。startDate 那一行（可能是假行）一律丢掉；周末行、收盘缺失的行丢掉。
 */
export function parseCsindexBars(body, code, startDate) {
  if (String(body?.code) !== '200' || !Array.isArray(body?.data)) throw new Error(`中证指数 ${code} 返回异常`)
  const start = String(startDate ?? '').replaceAll('-', '')
  const out = new Map()
  for (const r of body.data) {
    if (r?.indexCode !== code) throw new Error(`中证指数返回的指数不符：${r?.indexCode}（要 ${code}）`)
    const d = String(r.tradeDate ?? '')
    const close = num(r.close)
    if (!/^\d{8}$/.test(d) || d === start || !(close > 0)) continue
    const day = `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`
    if ([0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay())) continue
    out.set(day, { high: num(r.high), low: num(r.low), close })
  }
  return new Map([...out].sort((a, b) => a[0].localeCompare(b[0])))
}
