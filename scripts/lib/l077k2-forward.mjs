// L-141 前推记录的纯计算部分：L-077 K2「现行 v2.2 的股票比例不变，股票部分换成板块轮动 S1，现金部分放一部分管理期货」。
// 口径见 docs/research/l077k2-forward-2026-12-06/SPEC.md：
// - 收益月 t 的股票比例 w = t−1 月末实际公布的 v2.2 档位（macro-posture.json 前推记录里 t−1 的月末正式定档，同 L-086 / L-138）；
// - 板块轮动 S1（L-037）：t−1 月末，9 只 SPDR 板块 ETF 按 12−1 月动量 P(t−2) / P(t−13) − 1 降序取前 3（同值按代码序），t 月等权持有；
//   板块部分内部成本 0.05% × Σ|目标 − 上月漂移后权重|（9 只合计，前推首月 0），基金费率已含在复权价里；
// - K2：板块部分 w，管理期货 s = min(15%, 1 − w)（DBMF / KMLM 各半），现金 1 − w − s（BIL）；
// - 对照：H 持有 SPY（主检验）、B 现行（SPY w、BIL 1 − w，次检验）；另报 K1（板块部分 w、BIL 1 − w，不放管理期货）；
// - 套间成本 0.05% × Σ|目标 − 上月漂移后权重|，前推首月记 0；持有 SPY 不扣；不借钱。
// 已写入的月末读数与月度收益只追加、不重算。
import { lastUsSession } from './macro-posture/calendar.mjs'
import {
  SHARE, addMonth, cagrOf, compound, frozenViolations, lastByMonth, maxDrawdown, monthsBetween, settled, tierFor,
} from './turbulence-mf-forward.mjs'

export { SHARE, addMonth, cagrOf, compound, frozenViolations, lastByMonth, maxDrawdown, monthsBetween, settled, tierFor }

export const LEDGER = 'L-141'
/** 第一个前推收益月 */
export const SINCE = '2027-01'
/** 起点读数：2026-12 月末，决定 2027-01 的权重，本身不计收益 */
export const START_READING = '2026-12'
export const SECTORS = ['XLB', 'XLE', 'XLF', 'XLI', 'XLK', 'XLP', 'XLU', 'XLV', 'XLY']
export const TOP = 3
/** 套间成本（单边 0.05% × 换手） */
export const COST = 0.0005
/** 板块部分内部换手成本（L-077 9 只 ETF 报告项写法） */
export const SEC_COST = 0.0005
export const MF_CAP = 0.15
export const FIRST_JUDGE = 36
export const FINAL_JUDGE = 60
/** 护栏：年化不比持有 SPY 少超过 1 个百分点 */
export const GUARD_CAGR = 0.01
/** 不成立：年化比持有 SPY 少超过 2 个百分点（护栏的 2 倍） */
export const REJECT_CAGR = 0.02
/** 不成立：「年化多出 − 回撤多出」对持有 SPY 或对现行低于 −1 个百分点 */
export const REJECT_GAIN = 0.01
/** 读数应在次月 16 日（UTC）之前写入；晚了照样有效（全部输入是已收盘的价格与已冻结的档位），只标 late */
export const WRITE_DEADLINE_DAY = 16

const round = (value, digits) => (value == null || !Number.isFinite(value) ? null : Math.round(value * 10 ** digits) / 10 ** digits)
const r6 = v => round(v, 6)

// ---------------------------------------------------------------- 板块轮动 S1

/**
 * 信号月 m（m 月末读数）的 12−1 月动量与入选：mom = P(m−1) / P(m−12) − 1，降序取前 3，同值按代码序。
 * price(s, month) → 该月末复权收盘（缺则 null）。缺任何一个价格返回 null。
 */
export function selectAt(price, m) {
  const a = addMonth(m, -12)
  const b = addMonth(m, -1)
  const mom = {}
  for (const s of SECTORS) {
    const pa = price(s, a)
    const pb = price(s, b)
    if (pa == null || pb == null) return null
    mom[s] = pb / pa - 1
  }
  const order = [...SECTORS].sort((x, y) => (mom[y] - mom[x]) || (x < y ? -1 : x > y ? 1 : 0))
  return { picks: order.slice(0, TOP), mom }
}

const equalWeights = picks => Object.fromEntries(SECTORS.map(s => [s, picks.includes(s) ? 1 / TOP : 0]))

/** 板块部分一个月：picks 等权，ret 为 9 只的月收益；prevDrift 为上月漂移后的 9 只权重（首月 null → 换手 0） */
export function sleeveStep(picks, ret, prevDrift, cost = SEC_COST) {
  const w = equalWeights(picks)
  const gross = SECTORS.reduce((s, k) => s + w[k] * (w[k] ? ret[k] : 0), 0)
  const to = prevDrift ? SECTORS.reduce((s, k) => s + Math.abs(w[k] - prevDrift[k]), 0) : 0
  const drift = Object.fromEntries(SECTORS.map(k => [k, w[k] ? (w[k] * (1 + ret[k])) / (1 + gross) : 0]))
  return { gross, turnover: to, net: gross - cost * to, drift }
}

/** 一串 [{picks, ret}] 连续记账，返回板块部分月净收益 */
export function sleeveSeries(steps, cost = SEC_COST) {
  const out = []
  let drift = null
  for (const { picks, ret } of steps) {
    const s = sleeveStep(picks, ret, drift, cost)
    out.push(s.net)
    drift = s.drift
  }
  return out
}

// ---------------------------------------------------------------- 组合

/** 收益月 t 的目标权重（w = t−1 月末档位股票比例）；四个键 sec / eq / mf / cash */
export function targets(w) {
  const s = Math.min(MF_CAP, r6(1 - w))
  return {
    K2: { sec: w, eq: 0, mf: s, cash: r6(1 - w - s) },
    K1: { sec: w, eq: 0, mf: 0, cash: r6(1 - w) },
    B: { sec: 0, eq: w, mf: 0, cash: r6(1 - w) },
  }
}

const KEYS = ['sec', 'eq', 'mf', 'cash']
export const grossReturn = (wt, ret) => KEYS.reduce((s, k) => s + (wt[k] ? wt[k] * ret[k] : 0), 0)
export function drift(wt, ret) {
  const g = 1 + grossReturn(wt, ret)
  return Object.fromEntries(KEYS.map(k => [k, wt[k] ? (wt[k] * (1 + ret[k])) / g : 0]))
}
export const turnover = (target, prev) => (prev ? KEYS.reduce((s, k) => s + Math.abs(target[k] - prev[k]), 0) : 0)

/** 一串 [{weights, sleeve}] 按 L-077 run_portfolio 记账：首月换手 0，成本 cost × 换手 */
export function runPortfolio(steps, cost = COST) {
  const out = []
  let prev = null
  for (const { weights, sleeve } of steps) {
    const to = turnover(weights, prev)
    out.push(grossReturn(weights, sleeve) - cost * to)
    prev = drift(weights, sleeve)
  }
  return out
}

const deadline = m => `${addMonth(m, 1)}-${String(WRITE_DEADLINE_DAY).padStart(2, '0')}`

/**
 * 生成新的记录。
 * - previous：已有文件（可为 null）
 * - closes: { XLB … XLY, spy, dbmf, kmlm, bil }，均为 Map(日期 → 复权收盘)
 * - liveRows：public/data/macro-posture.json 的 backtest.live.rows
 */
export function buildRecord({ previous, closes, liveRows, generatedAt, startReading = START_READING }) {
  const since = addMonth(startReading, 1)
  const last = Object.fromEntries(Object.entries(closes).map(([k, v]) => [k, lastByMonth(v)]))
  const isSettled = m => {
    const day = lastUsSession(m)
    return ['spy', ...SECTORS].every(s => closes[s].get(day) > 0 && settled(closes[s], m))
  }
  // 月末价：须与 SPY 的月末是同一天，否则当作缺失
  const price = (s, m) => {
    const spy = last.spy.get(m)
    const row = last[s]?.get(m)
    return spy && row && row[0] === spy[0] && row[0] === lastUsSession(m) ? row[1] : null
  }
  const readings = (previous?.readings ?? []).map(r => ({ ...r }))
  const months = (previous?.months ?? []).map(r => ({ ...r }))
  const haveReading = new Set(readings.map(r => r.m))
  const today = generatedAt.slice(0, 10)

  // 1) 月末读数：起点之后每个已收完的月份
  const lastSpy = [...last.spy.keys()].sort()
  for (const m of lastSpy.filter(x => x >= startReading)) {
    if (haveReading.has(m)) continue
    if (!isSettled(m)) break
    const sel = selectAt(price, m)
    if (!sel) break
    const tier = tierFor(liveRows, m, { allowEstimate: isSettled(addMonth(m, 1)) })
    if (!tier) break
    const w = SHARE[tier.tier]
    readings.push({
      m, lastDay: last.spy.get(m)[0], phase: m === startReading ? 'start' : 'forward',
      momFrom: addMonth(m, -12), momTo: addMonth(m, -1),
      mom: Object.fromEntries(SECTORS.map(s => [s, r6(sel.mom[s])])), picks: sel.picks,
      ...tier, w, writtenAt: generatedAt, late: today > deadline(m) ? 1 : 0,
      next: { t: addMonth(m, 1), picks: sel.picks, ...targets(w) },
    })
    haveReading.add(m)
  }

  // 2) 月度收益（收益月 t 用 t−1 月末读数）
  const haveMonth = new Set(months.map(r => r.t))
  for (const r of readings) {
    const t = r.next.t
    if (haveMonth.has(t)) continue
    if (!isSettled(t)) break
    const end = last.spy.get(t)
    const begin = last.spy.get(addMonth(t, -1))
    if (!end || !begin) break
    const funds = {}
    const etf = {}
    let missing = false
    for (const key of ['spy', 'dbmf', 'kmlm', 'bil', ...SECTORS]) {
      const a = last[key]?.get(addMonth(t, -1))
      const b = last[key]?.get(t)
      if (!a || !b || a[0] !== begin[0] || b[0] !== end[0]) { missing = true; break }
      if (SECTORS.includes(key)) etf[key] = r6(b[1] / a[1] - 1)
      else funds[key] = r6(b[1] / a[1] - 1)
    }
    if (missing) break
    const prevRow = months.at(-1)
    const contiguous = prevRow && prevRow.t === addMonth(t, -1)
    const prevSecDrift = contiguous ? sleeveStep(prevRow.picks, prevRow.etf, null).drift : null
    const sec = sleeveStep(r.next.picks, etf, prevSecDrift)
    const sleeve = { sec: r6(sec.net), eq: funds.spy, mf: r6((funds.dbmf + funds.kmlm) / 2), cash: funds.bil }
    const net = {}
    const tos = {}
    for (const id of ['K2', 'K1', 'B']) {
      const prevDrift = contiguous ? drift(prevRow.weights[id], prevRow.sleeve) : null
      tos[id] = r6(turnover(r.next[id], prevDrift))
      net[id] = r6(grossReturn(r.next[id], sleeve) - COST * tos[id])
    }
    net.H = sleeve.eq
    months.push({
      t, from: r.m, tier: r.tier, tierStatus: r.tierStatus, w: r.w, picks: r.next.picks,
      weights: { K2: r.next.K2, K1: r.next.K1, B: r.next.B },
      etf, funds, secGross: r6(sec.gross), secTurnover: r6(sec.turnover),
      sleeve, days: [begin[0], end[0]], turnover: tos, net,
    })
    haveMonth.add(t)
  }

  const latest = readings.at(-1) ?? null
  return {
    ledger: LEDGER,
    since,
    startReading,
    generatedAt,
    rule: '收益月 t 用 t−1 月末实际公布的 v2.2 档位定股票比例 w（不借钱）。K2：股票部分 w 不买 SPY，改为等权持有 9 只 SPDR 板块 ETF 里 12−1 月动量（t−13 至 t−2 月末的涨幅，跳过最近一个月）最强的 3 只；管理期货 min(15%, 1 − w)（DBMF / KMLM 各半）；其余现金放 BIL。主检验对照持有 SPY，次检验对照现行（SPY w、BIL 1 − w）；另报 K1（板块轮动、不放管理期货）。板块部分内部与组合各扣 0.05% × 换手，持有 SPY 不扣。',
    sources: '板块 ETF（XLB XLE XLF XLI XLK XLP XLU XLV XLY）、SPY、DBMF、KMLM、BIL：Yahoo 复权收盘（每月最后一个交易日）；档位：public/data/macro-posture.json 前推记录的月末正式定档。',
    latest: latest ? { m: latest.m, picks: latest.picks, tier: latest.tier, w: latest.w, next: latest.next } : null,
    readings,
    months,
    summary: summarize(months),
  }
}

// ---------------------------------------------------------------- 汇总与判定（每次运行由 months 重算）

function sharpe(rs, cash) {
  if (rs.length < 2) return null
  const ex = rs.map((r, i) => r - cash[i])
  const mu = ex.reduce((s, x) => s + x, 0) / ex.length
  const sd = Math.sqrt(ex.reduce((s, x) => s + (x - mu) ** 2, 0) / (ex.length - 1))
  return sd ? (mu / sd) * Math.sqrt(12) : null
}

/** 年化多出的百分点 − 回撤多出的百分点（回撤按正数量级，变浅记负）：(cx − cy) − (|mx| − |my|) */
export const netGain = (cx, mx, cy, my) => (cx - cy) - (-mx + my)

export function windowStats(rows) {
  const cash = rows.map(r => r.sleeve.cash)
  const ids = ['K2', 'K1', 'B', 'H']
  const stats = Object.fromEntries(ids.map(id => {
    const rs = rows.map(r => r.net[id])
    return [id, {
      cum: r6(compound(rs) - 1),
      cagr: rows.length >= 12 ? r6(cagrOf(rs)) : null,
      mdd: r6(maxDrawdown(rs)),
      sharpe: rows.length >= 12 ? round(sharpe(rs, cash), 4) : null,
    }]
  }))
  return { months: rows.length, stats }
}

/** SPEC 第 5 节判定公式（用未取整的数值） */
export function judge(rows) {
  const k = rows.map(r => r.net.K2)
  const b = rows.map(r => r.net.B)
  const h = rows.map(r => r.net.H)
  const ck = cagrOf(k)
  const cb = cagrOf(b)
  const ch = cagrOf(h)
  const mk = maxDrawdown(k)
  const mb = maxDrawdown(b)
  const mh = maxDrawdown(h)
  const gainH = netGain(ck, mk, ch, mh)
  const gainB = netGain(ck, mk, cb, mb)
  const P1 = gainH > 0
  const P2 = ck >= ch - GUARD_CAGR
  const S1 = gainB > 0
  let verdict = 'uncertain'
  if (P1 && P2 && S1) verdict = 'confirmed'
  else if (ck < ch - REJECT_CAGR || gainH < -REJECT_GAIN || gainB < -REJECT_GAIN) verdict = 'rejected'
  return {
    P1, P2, S1, verdict,
    gainH: r6(gainH), gainB: r6(gainB),
    dCagrH: r6(ck - ch), dMddH: r6(-mk + mh), dCagrB: r6(ck - cb), dMddB: r6(-mk + mb),
  }
}

export function summarize(months) {
  const all = windowStats(months)
  let first = null
  let final = null
  let verdict = 'accumulating'
  if (months.length >= FIRST_JUDGE) {
    first = { through: months[FIRST_JUDGE - 1].t, ...judge(months.slice(0, FIRST_JUDGE)) }
    verdict = first.verdict
  }
  if (first?.verdict === 'uncertain' && months.length >= FINAL_JUDGE) {
    final = { through: months[FINAL_JUDGE - 1].t, ...judge(months.slice(0, FINAL_JUDGE)) }
    verdict = final.verdict === 'uncertain' ? 'partial' : final.verdict
  }
  return {
    ...all,
    progress: { months: months.length, first: FIRST_JUDGE, final: FINAL_JUDGE },
    judgement: { verdict, first, final },
  }
}
