// L-086 前推影子记录的纯计算部分：L-078 R2「谷底回补 + 管理期货补位」逐月记账。
// 口径见 docs/research/refill-shadow-2026-11-30/SPEC.md：
// - 回补信号 S = 恐慌 P ∧ 深跌 D ∧ 消退 F ∧ 趋势 T，逐行照抄 L-078 `r2common.py` 的 Signals 类（标普日收盘，两位小数）；
// - 收益月 t 用 t−1 月末「实际公布」的 v2.2 档位（macro-posture.json 前推记录里 t−1 的月末正式定档）；
// - 回补：t−6 ≤ s ≤ t−1 内有 S，且 t−1 月末站在十个月均线上 → 股票 100%；否则股票 = 档位比例 w；
// - 管理期货 = DBMF / KMLM 各半，s = min(0.15, 1 − 股票)；现金 = BIL；股票与持有 = SPY（Yahoo 复权）；
// - 套间成本 0.05% × Σ|目标 − 上月漂移后权重|，前推首月记 0；持有 SPY 不扣。
// 已写入的月末读数与月度收益只追加、不重算（复权价会随分红整体变动，重算会产生假的改写告警）。

import { lastUsSession } from './macro-posture/calendar.mjs'

export const LEDGER = 'L-086'
/** 第一个前推收益月 */
export const SINCE = '2026-12'
/** 起点读数：决定 2026-12 的权重，本身不计收益 */
export const START_READING = '2026-11'
/** 起点前的信号读数从这个月开始（2026-12 起的回补窗口最早回看到 2026-06） */
export const PRE_FROM = '2026-06'
export const COST = 0.0005
export const MF_CAP = 0.15
export const REFILL_LO = 1
export const REFILL_HI = 6
/** 管理期货部分：前推满 36 个收益月（2026-12 至 2029-11）判定 */
export const MF_MONTHS = 36
/** 回补部分：前推结算满 3 段判定 */
export const REFILL_SEGMENTS = 3
/** 任何一段回补的 R2 / E1 财富比低于这个数，回补部分立即判前推不成立 */
export const REFILL_FLOOR = 0.95
/** 回撤容差（L-078 G2）：E1 / R2 的前推最大回撤不比现行 B 深超过 1 个百分点 */
export const MDD_TOLERANCE = 0.01
export const LATEST_DESCRIBE = '2036-11-30'
export const SHARE = { offense: 1, 'lean-offense': 0.85, neutral: 0.7, 'lean-defense': 0.5, defense: 0.3 }

export function addMonth(m, k) {
  const [y, mo] = m.split('-').map(Number)
  const index = y * 12 + (mo - 1) + k
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`
}

const round = (value, digits) => (value == null || !Number.isFinite(value) ? null : Math.round(value * 10 ** digits) / 10 ** digits)
export const round2 = value => Math.round(value * 100) / 100

/**
 * L-074 / L-078 的信号函数（逐行对应 r2common.Signals）。closes: [[日期, 收盘]] 升序。
 * 返回 Map(月 → 读数)，读数含 P、D、F、T、S 与四项原始值。
 */
export function signalTable(closes) {
  const n = closes.length
  const dates = closes.map(([d]) => d)
  const px = closes.map(([, c]) => c)
  const logs = [0]
  for (let j = 1; j < n; j += 1) logs.push(Math.log(px[j] / px[j - 1]))
  const sig20 = new Array(n).fill(null)
  for (let i = 20; i < n; i += 1) {
    let mu = 0
    for (let j = i - 19; j <= i; j += 1) mu += logs[j]
    mu /= 20
    let ss = 0
    for (let j = i - 19; j <= i; j += 1) ss += (logs[j] - mu) ** 2
    sig20[i] = Math.sqrt(ss / 19) * Math.sqrt(252) * 100
  }
  const byM = new Map()
  dates.forEach((d, i) => {
    const m = d.slice(0, 7)
    if (!byM.has(m)) byM.set(m, [])
    byM.get(m).push(i)
  })
  const months = [...byM.keys()].sort()
  const rv = new Map()
  for (const m of months) {
    const vals = byM.get(m).map(i => sig20[i]).filter(v => v != null)
    if (vals.length) rv.set(m, vals.reduce((s, v) => s + v, 0) / vals.length)
  }
  const rvMonths = [...rv.keys()]
  const pRV = new Map()
  rvMonths.forEach((m, k) => {
    const w = rvMonths.slice(Math.max(0, k - 119), k + 1).map(x => rv.get(x))
    if (w.length >= 60) pRV.set(m, w.filter(v => v <= rv.get(m)).length / w.length)
  })
  const ddDay = px.map((c, i) => {
    let hi = -Infinity
    for (let j = Math.max(0, i - 251); j <= i; j += 1) if (px[j] > hi) hi = px[j]
    return c / hi - 1
  })
  const ddMin = new Map(months.map(m => [m, Math.min(...byM.get(m).map(i => ddDay[i]))]))
  const mclose = new Map(months.map(m => [m, px[byM.get(m).at(-1)]]))

  const out = new Map()
  months.forEach((m, i) => {
    const back = [0, 1, 2, 3, 4, 5].map(k => addMonth(m, -k))
    const panicMax = Math.max(...back.map(x => pRV.get(x) ?? 0))
    const ddMin6 = Math.min(...back.map(x => ddMin.get(x) ?? 0))
    const window = back.flatMap(x => byM.get(x) ?? []).map(j => sig20[j]).filter(v => v != null)
    const peak = window.length ? Math.max(...window) : null
    const last = sig20[byM.get(m).at(-1)]
    const sma10 = i >= 9 ? months.slice(i - 9, i + 1).reduce((s, x) => s + mclose.get(x), 0) / 10 : null
    const P = back.some(x => (pRV.get(x) ?? 0) >= 0.9)
    const D = back.some(x => (ddMin.get(x) ?? 0) <= -0.15)
    const F = peak != null && last != null && last <= (1 - 0.4) * peak
    const T = sma10 != null && mclose.get(m) >= sma10
    out.set(m, {
      lastDay: dates[byM.get(m).at(-1)], close: mclose.get(m), sma10,
      pRV: pRV.get(m) ?? null, panicMax, ddMin6, sig20: last, peak6: peak,
      fadeRatio: peak && last != null ? last / peak : null,
      P, D, F, T, S: P && D && F && T,
    })
  })
  return out
}

/** 每个品种每月最后一个交易日的复权收盘：Map(月 → [日期, 收盘]) */
function lastByMonth(series) {
  const out = new Map()
  for (const [d, c] of [...series].sort(([a], [b]) => a.localeCompare(b))) out.set(d.slice(0, 7), [d, c])
  return out
}

/** 月 m 已收完：该品种已有更晚月份的收盘 */
const settled = (series, m) => [...series.keys()].some(d => d.slice(0, 7) > m)

/** 收益月 t 的目标权重 */
export function targets(w, e) {
  const mfB = Math.min(MF_CAP, 1 - w)
  const mfR = Math.min(MF_CAP, 1 - e)
  return {
    R2: { eq: e, mf: round(mfR, 6), cash: round(1 - e - mfR, 6) },
    B: { eq: w, mf: 0, cash: round(1 - w, 6) },
    E1: { eq: w, mf: round(mfB, 6), cash: round(1 - w - mfB, 6) },
  }
}

const KEYS = ['eq', 'mf', 'cash']
const gross = (wt, ret) => KEYS.reduce((s, k) => s + wt[k] * ret[k], 0)
function drift(wt, ret) {
  const g = 1 + gross(wt, ret)
  return Object.fromEntries(KEYS.map(k => [k, (wt[k] * (1 + ret[k])) / g]))
}
const turnover = (target, prev) => (prev ? KEYS.reduce((s, k) => s + Math.abs(target[k] - prev[k]), 0) : 0)

/** 档位：t−1 月末正式定档；没有正式定档、而 t 月已收完时，用前推记录里 t−1 留下的最后一次预估（即当月月末页面上的档位） */
export function tierFor(liveRows, m, { allowEstimate }) {
  const rows = (liveRows ?? []).filter(r => r?.d === m && SHARE[r.final] != null)
  const official = rows.find(r => r.status === 'official')
  if (official) return { tier: official.final, tierStatus: 'official', ruleVersion: official.ruleVersion ?? null }
  const estimate = rows.find(r => r.status !== 'official')
  if (allowEstimate && estimate) return { tier: estimate.final, tierStatus: 'estimate', ruleVersion: estimate.ruleVersion ?? null }
  return null
}

function signalFields(r) {
  return {
    lastDay: r.lastDay, close: r.close, sma10: round(r.sma10, 2),
    pRV: round(r.pRV, 4), panicMax: round(r.panicMax, 4), ddMin6: round(r.ddMin6, 4),
    sig20: round(r.sig20, 2), peak6: round(r.peak6, 2), fadeRatio: round(r.fadeRatio, 4),
    P: r.P ? 1 : 0, D: r.D ? 1 : 0, F: r.F ? 1 : 0, T: r.T ? 1 : 0, S: r.S ? 1 : 0,
  }
}

/**
 * 生成新的记录。
 * - previous：已有文件（可为 null）
 * - closes: { gspc, spy, dbmf, kmlm, bil }，均为 Map(日期 → 收盘)；gspc 为价格指数收盘（两位小数），其余为复权收盘
 * - liveRows：public/data/macro-posture.json 的 backtest.live.rows
 */
export function buildRecord({ previous, closes, liveRows, generatedAt, startReading = START_READING }) {
  // startReading 只在测试 / 回放时改；正式记录固定 2026-11
  const preFrom = addMonth(startReading, -(REFILL_HI - 1))
  const since = addMonth(startReading, 1)
  const gspcRows = [...closes.gspc].sort(([a], [b]) => a.localeCompare(b)).map(([d, c]) => [d, round2(c)])
  const table = signalTable(gspcRows)
  const readings = (previous?.readings ?? []).map(r => ({ ...r }))
  const months = (previous?.months ?? []).map(r => ({ ...r }))
  const haveReading = new Set(readings.map(r => r.m))
  const isSettled = m => {
    const day = lastUsSession(m)
    return table.get(m)?.lastDay === day && Object.values(closes).every(series => series.get(day) > 0)
      && settled(closes.gspc, m) && settled(closes.spy, m)
  }

  // 1) 月末读数（按月份顺序，缺档位时停在那里等下一次运行）
  const lastMonth = gspcRows.at(-1)?.[0].slice(0, 7) ?? ''
  for (let m = preFrom; m <= lastMonth; m = addMonth(m, 1)) {
    if (haveReading.has(m)) continue
    if (!isSettled(m)) break
    const sig = signalFields(table.get(m))
    if (m < startReading) {
      readings.push({ m, phase: 'pre', ...sig })
      haveReading.add(m)
      continue
    }
    const tier = tierFor(liveRows, m, { allowEstimate: isSettled(addMonth(m, 1)) })
    if (!tier) break
    const w = SHARE[tier.tier]
    const t = addMonth(m, 1)
    const sMonths = new Set(readings.filter(r => r.S).map(r => r.m))
    if (sig.S) sMonths.add(m)
    let refillFrom = null
    for (let k = REFILL_LO; k <= REFILL_HI; k += 1) if (sMonths.has(addMonth(t, -k))) { refillFrom = addMonth(t, -k); break }
    const refill = refillFrom != null && sig.T === 1
    const e = refill ? 1 : w
    readings.push({
      m, phase: m === startReading ? 'start' : 'forward', ...sig,
      ...tier, w,
      next: { t, refill: refill ? 1 : 0, refillFrom: refill ? refillFrom : null, windowOpen: refillFrom != null ? 1 : 0, ...targets(w, e) },
    })
    haveReading.add(m)
  }

  // 2) 月度收益（收益月 t 用 t−1 月末读数）
  const last = {
    spy: lastByMonth(closes.spy), dbmf: lastByMonth(closes.dbmf), kmlm: lastByMonth(closes.kmlm), bil: lastByMonth(closes.bil),
  }
  const haveMonth = new Set(months.map(r => r.t))
  for (const r of readings) {
    if (r.phase === 'pre' || haveMonth.has(r.next.t)) continue
    const t = r.next.t
    if (!isSettled(t)) break
    const end = last.spy.get(t)
    const begin = last.spy.get(addMonth(t, -1))
    if (begin?.[0] !== lastUsSession(addMonth(t, -1)) || end?.[0] !== lastUsSession(t)) break
    const ret = {}
    let missing = false
    for (const key of ['spy', 'dbmf', 'kmlm', 'bil']) {
      const a = last[key].get(addMonth(t, -1))
      const b = last[key].get(t)
      // 防止某只基金当月最后一天缺价：两端日期须与 SPY 相同
      if (!a || !b || a[0] !== begin[0] || b[0] !== end[0]) { missing = true; break }
      ret[key] = round(b[1] / a[1] - 1, 6)
    }
    if (missing) break
    const sleeve = { eq: ret.spy, mf: round((ret.dbmf + ret.kmlm) / 2, 6), cash: ret.bil }
    const prevRow = months.at(-1)
    const net = {}
    const to = {}
    for (const id of ['R2', 'B', 'E1']) {
      const prevDrift = prevRow && prevRow.t === addMonth(t, -1) ? drift(prevRow.weights[id], prevRow.sleeve) : null
      to[id] = round(turnover(r.next[id], prevDrift), 6)
      net[id] = round(gross(r.next[id], sleeve) - COST * to[id], 6)
    }
    net.H = sleeve.eq
    months.push({
      t, from: r.m, tier: r.tier, tierStatus: r.tierStatus, w: r.w, refill: r.next.refill,
      weights: { R2: r.next.R2, B: r.next.B, E1: r.next.E1 },
      sleeve, funds: { spy: ret.spy, dbmf: ret.dbmf, kmlm: ret.kmlm, bil: ret.bil },
      days: [begin[0], end[0]], turnover: to, net,
    })
    haveMonth.add(t)
  }

  const latest = readings.filter(r => r.phase !== 'pre').at(-1) ?? null
  return {
    ledger: LEDGER,
    since,
    startReading,
    generatedAt,
    rule: '收益月 t 用 t−1 月末实际公布的 v2.2 档位定股票比例 w；L-074 回补信号（恐慌 + 深跌 ≥ 15% + 波动回落四成 + 站回十个月均线）后第 1–6 个收益月内、上月末仍站在十个月均线上时股票补满到 100%；现金部分放 min(15%, 1 − 股票) 的管理期货（DBMF / KMLM 各半），其余 BIL。对照：现行 B（股票 w、其余现金）、E1（现行 + 管理期货补位、不回补）、持有 SPY。套间成本 0.05% × 换手，持有 SPY 不扣。',
    sources: '标普 500 日收盘：Yahoo ^GSPC（两位小数，与 L-074 冻结输入同源）；SPY、DBMF、KMLM、BIL：Yahoo 复权收盘；档位：public/data/macro-posture.json 前推记录的月末正式定档。',
    latest: latest ? { m: latest.m, tier: latest.tier, w: latest.w, S: latest.S, T: latest.T, next: latest.next } : null,
    readings,
    months,
    summary: summarize(readings, months),
  }
}

// ---------------------------------------------------------------- 汇总与判定（每次运行重算，不冻结）

export function compound(rs) {
  return rs.reduce((w, r) => w * (1 + r), 1)
}

export function maxDrawdown(rs) {
  let w = 1
  let pk = 1
  let dd = 0
  for (const r of rs) {
    w *= 1 + r
    pk = Math.max(pk, w)
    dd = Math.min(dd, w / pk - 1)
  }
  return dd
}

function sharpe(rs, cash) {
  if (rs.length < 2) return null
  const ex = rs.map((r, i) => r - cash[i])
  const mu = ex.reduce((s, x) => s + x, 0) / ex.length
  const sd = Math.sqrt(ex.reduce((s, x) => s + (x - mu) ** 2, 0) / (ex.length - 1))
  return sd ? (mu / sd) * Math.sqrt(12) : null
}

function stats(rows) {
  const cash = rows.map(r => r.sleeve.cash)
  return Object.fromEntries(['R2', 'B', 'E1', 'H'].map(id => {
    const rs = rows.map(r => r.net[id])
    const cum = compound(rs) - 1
    return [id, {
      cum: round(cum, 6),
      cagr: rows.length >= 12 ? round((1 + cum) ** (12 / rows.length) - 1, 6) : null,
      mdd: round(maxDrawdown(rs), 6),
      sharpe: rows.length >= 12 ? round(sharpe(rs, cash), 4) : null,
    }]
  }))
}

/** 回补段：连续的回补收益月；最后一个月的月末读数决定下月不再回补时，这一段结束 */
export function refillSegments(readings, months) {
  const byM = new Map(readings.map(r => [r.m, r]))
  const segments = []
  for (const row of months) {
    if (!row.refill) continue
    const open = segments.at(-1)
    if (open && open.end === addMonth(row.t, -1)) open.rows.push(row)
    else segments.push({ start: row.t, rows: [row] })
    segments.at(-1).end = row.t
  }
  return segments.map(s => {
    const r2 = compound(s.rows.map(r => r.net.R2))
    const e1 = compound(s.rows.map(r => r.net.E1))
    const ended = byM.get(s.end)?.next?.refill === 0
    return {
      start: s.start, end: s.end, months: s.rows.length, complete: ended,
      ratio: round(r2 / e1, 6), r2: round(r2 - 1, 6), e1: round(e1 - 1, 6), spy: round(compound(s.rows.map(r => r.net.H)) - 1, 6),
    }
  })
}

export function summarize(readings, months) {
  const all = stats(months)
  // 管理期货部分：只看前 36 个收益月，之后的月份不改变判定
  const first = months.slice(0, MF_MONTHS)
  const mfStats = stats(first)
  let mfVerdict = 'accumulating'
  if (first.length >= MF_MONTHS) {
    const ok = mfStats.E1.cagr > mfStats.B.cagr && mfStats.E1.mdd >= mfStats.B.mdd - MDD_TOLERANCE && mfStats.E1.sharpe >= mfStats.B.sharpe
    mfVerdict = ok ? 'confirmed' : 'rejected'
  }
  const segments = refillSegments(readings, months)
  const done = segments.filter(s => s.complete)
  let refillVerdict = 'accumulating'
  const broken = done.find(s => s.ratio < REFILL_FLOOR)
  if (broken) {
    refillVerdict = 'rejected'
  } else if (done.length >= REFILL_SEGMENTS) {
    const judged = done.slice(0, REFILL_SEGMENTS)
    const product = judged.reduce((p, s) => p * s.ratio, 1)
    const wins = judged.filter(s => s.ratio > 1).length
    const through = months.findIndex(r => r.t === judged.at(-1).end) + 1
    const span = stats(months.slice(0, through))
    const ok = product > 1 && wins * 2 > judged.length && span.R2.mdd >= span.B.mdd - 0.03
    refillVerdict = ok ? 'confirmed' : 'rejected'
  }
  return {
    months: months.length,
    stats: all,
    mf: { months: first.length, target: MF_MONTHS, stats: mfStats, verdict: mfVerdict },
    refill: { segments, complete: done.length, target: REFILL_SEGMENTS, floor: REFILL_FLOOR, verdict: refillVerdict, latestDescribe: LATEST_DESCRIBE },
  }
}

/** 已写入的月末读数与月度收益不得改动 */
export function frozenViolations(previous, next) {
  if (!previous) return []
  const errors = []
  const check = (label, key, before, after) => {
    const map = new Map((after ?? []).map(r => [r[key], JSON.stringify(r)]))
    for (const row of before ?? []) {
      if (!map.has(row[key])) errors.push(`${label} ${row[key]} 被删除`)
      else if (map.get(row[key]) !== JSON.stringify(row)) errors.push(`${label} ${row[key]}`)
    }
  }
  check('读数', 'm', previous.readings, next.readings)
  check('月度收益', 't', previous.months, next.months)
  return errors
}
