// L-138 前推记录的纯计算部分：L-132 探索格 X4「现行 v2.2（不借钱）+ 金融湍流时股票减半、减下来的仓位放管理期货」。
// 口径见 docs/research/turbulence-mf-forward-2026-12-06/SPEC.md：
// - 湍流：9 只 SPDR 板块 ETF（XLB XLE XLF XLI XLK XLP XLU XLV XLY）复权月收益向量 r(m)，
//   d(m) = (r(m) − μ)ᵀ Σ⁻¹ (r(m) − μ) / 9，μ、Σ 为 m 之前 120 个月的样本均值与样本协方差（ddof = 1）；
//   信号月 m 湍流 ⇔ d(m) ≥ 截至 m 的全部 d 的 80% 分位（线性插值，至少 120 个 d）。逐行对应 L-132 common.turbulence / turb_flags；
// - 收益月 t 的股票比例 w = t−1 月末实际公布的 v2.2 档位（macro-posture.json 前推记录里 t−1 的月末正式定档）；
// - X4：t−1 湍流时 SPY w/2、管理期货 w/2、现金 1 − w；否则 SPY w、现金 1 − w。管理期货 = DBMF / KMLM 各半，现金 = BIL；
// - 对照：现行 B（SPY w、BIL 1 − w）；另报 C2（湍流减下的放现金）与持有 SPY；
// - 套间成本 0.05% × Σ|目标 − 上月漂移后权重|，前推首月记 0；持有 SPY 不扣。
// 已写入的月末读数与月度收益只追加、不重算。

import { lastUsSession } from './macro-posture/calendar.mjs'

export const LEDGER = 'L-138'
/** 第一个前推收益月 */
export const SINCE = '2027-01'
/** 起点读数：2026-12 月末，决定 2027-01 的权重，本身不计收益 */
export const START_READING = '2026-12'
export const SECTORS = ['XLB', 'XLE', 'XLF', 'XLI', 'XLK', 'XLP', 'XLU', 'XLV', 'XLY']
/** 板块 ETF 月收益从这个月开始（1998-12 上市，1998-12 月末为第一个价格） */
export const SECTOR_FROM = '1999-01'
export const WIN = 120
export const QUANTILE = 0.8
export const MIN_D = 120
export const COST = 0.0005
export const FIRST_JUDGE = 36
export const FINAL_JUDGE = 60
/** D1：前推最大回撤比现行浅至少 3 个百分点 */
export const D1_MARGIN = 0.03
/** D2：年化不低于现行 − 0.5 个百分点 */
export const D2_TOLERANCE = 0.005
/** 不成立：年化比现行低超过 1 个百分点（D2 容差的 2 倍） */
export const REJECT_CAGR = 0.01
/** 读数应在次月 16 日（UTC）之前写入；晚了照样有效（全部输入是已收盘的价格与已冻结的档位），只标 late */
export const WRITE_DEADLINE_DAY = 16
export const SHARE = { offense: 1, 'lean-offense': 0.85, neutral: 0.7, 'lean-defense': 0.5, defense: 0.3 }

export function addMonth(m, k) {
  const [y, mo] = m.split('-').map(Number)
  const index = y * 12 + (mo - 1) + k
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`
}

export function monthsBetween(a, b) {
  const out = []
  for (let m = a; m <= b; m = addMonth(m, 1)) out.push(m)
  return out
}

const round = (value, digits) => (value == null || !Number.isFinite(value) ? null : Math.round(value * 10 ** digits) / 10 ** digits)

// ---------------------------------------------------------------- 线性代数与湍流

/** 解 A x = b（高斯消元、部分选主元），A 为 n×n 数组 */
export function solve(A, b) {
  const n = b.length
  const M = A.map((row, i) => [...row, b[i]])
  for (let c = 0; c < n; c += 1) {
    let p = c
    for (let r = c + 1; r < n; r += 1) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r
    if (Math.abs(M[p][c]) < 1e-300) throw new Error('协方差矩阵奇异')
    if (p !== c) [M[p], M[c]] = [M[c], M[p]]
    for (let r = c + 1; r < n; r += 1) {
      const f = M[r][c] / M[c][c]
      if (f === 0) continue
      for (let k = c; k <= n; k += 1) M[r][k] -= f * M[c][k]
    }
  }
  const x = new Array(n).fill(0)
  for (let r = n - 1; r >= 0; r -= 1) {
    let s = M[r][n]
    for (let k = r + 1; k < n; k += 1) s -= M[r][k] * x[k]
    x[r] = s / M[r][r]
  }
  return x
}

/**
 * 马氏距离湍流（Kritzman-Li 2010）。rows: [[月, 收益向量]] 升序且连续。
 * 返回 Map(月 → d)：d(m) = (r(m) − μ)ᵀ Σ⁻¹ (r(m) − μ) / n，μ、Σ 用 m 之前 win 个月（样本协方差 ddof = 1）。
 */
export function turbulence(rows, win = WIN) {
  const out = new Map()
  const n = rows[0]?.[1].length ?? 0
  for (let j = win; j < rows.length; j += 1) {
    const H = rows.slice(j - win, j).map(([, v]) => v)
    const mu = new Array(n).fill(0)
    for (const v of H) for (let i = 0; i < n; i += 1) mu[i] += v[i] / win
    const S = Array.from({ length: n }, () => new Array(n).fill(0))
    for (const v of H) {
      for (let a = 0; a < n; a += 1) {
        const da = v[a] - mu[a]
        for (let b = 0; b < n; b += 1) S[a][b] += (da * (v[b] - mu[b])) / (win - 1)
      }
    }
    const e = rows[j][1].map((x, i) => x - mu[i])
    const x = solve(S, e)
    out.set(rows[j][0], e.reduce((s, ei, i) => s + ei * x[i], 0) / n)
  }
  return out
}

/** numpy.quantile 默认（linear）：sorted 升序 */
export function quantileLinear(sorted, q) {
  const pos = q * (sorted.length - 1)
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)
}

/** 扩张分位信号：信号月 m 湍流 ⇔ d(m) ≥ {d(s): s ≤ m} 的 q 分位，至少 minN 个 d。返回 Map(月 → {d, threshold, nD, on}) */
export function turbFlags(dMap, q = QUANTILE, minN = MIN_D) {
  const out = new Map()
  const sorted = []
  for (const m of [...dMap.keys()].sort()) {
    const d = dMap.get(m)
    // 插入排序保持升序
    let lo = 0
    let hi = sorted.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (sorted[mid] < d) lo = mid + 1
      else hi = mid
    }
    sorted.splice(lo, 0, d)
    if (sorted.length >= minN) {
      const threshold = quantileLinear(sorted, q)
      out.set(m, { d, threshold, nD: sorted.length, on: d >= threshold })
    }
  }
  return out
}

// ---------------------------------------------------------------- 价格 → 月收益

/** 每月最后一个交易日的收盘：Map(月 → [日期, 收盘]) */
export function lastByMonth(series) {
  const out = new Map()
  for (const [d, c] of [...series].sort(([a], [b]) => a.localeCompare(b))) out.set(d.slice(0, 7), [d, c])
  return out
}

/** 月 m 已收完：该品种已有更晚月份的收盘 */
export const settled = (series, m) => [...series.keys()].some(d => d.slice(0, 7) > m)

/**
 * 板块月收益矩阵（1999-01 至 to）。每个月各 ETF 的月末日期须相同（与 SPY 同一天），否则停在缺口前。
 * 返回 [[月, [9 个收益]]]。
 */
export function sectorRows(sectorLast, spyLast, to) {
  const rows = []
  for (const m of monthsBetween(SECTOR_FROM, to)) {
    const end = spyLast.get(m)
    const begin = spyLast.get(addMonth(m, -1))
    if (!end || !begin) break
    const v = []
    for (const s of SECTORS) {
      const a = sectorLast[s].get(addMonth(m, -1))
      const b = sectorLast[s].get(m)
      if (!a || !b || a[0] !== begin[0] || b[0] !== end[0]) return rows
      v.push(b[1] / a[1] - 1)
    }
    rows.push([m, v])
  }
  return rows
}

// ---------------------------------------------------------------- 组合

/** 收益月 t 的目标权重：w = 档位股票比例，on = t−1 湍流 */
export function targets(w, on) {
  const h = on ? 0.5 : 1
  return {
    X4: { eq: round(w * h, 6), mf: round(w * (1 - h), 6), cash: round(1 - w, 6) },
    B: { eq: w, mf: 0, cash: round(1 - w, 6) },
    C2: { eq: round(w * h, 6), mf: 0, cash: round(1 - w * h, 6) },
  }
}

const KEYS = ['eq', 'mf', 'cash']
export const grossReturn = (wt, ret) => KEYS.reduce((s, k) => s + wt[k] * ret[k], 0)
export function drift(wt, ret) {
  const g = 1 + grossReturn(wt, ret)
  return Object.fromEntries(KEYS.map(k => [k, (wt[k] * (1 + ret[k])) / g]))
}
export const turnover = (target, prev) => (prev ? KEYS.reduce((s, k) => s + Math.abs(target[k] - prev[k]), 0) : 0)

/** 一串 [{weights, sleeve}] 按 L-132 run_portfolio 记账：首月换手 0，成本 cost × 换手 */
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

/** 档位：t−1 月末正式定档；没有正式定档、而 t 月已收完时，用前推记录里 t−1 留下的最后一次预估（同 L-086） */
export function tierFor(liveRows, m, { allowEstimate }) {
  const rows = (liveRows ?? []).filter(r => r?.d === m && SHARE[r.final] != null)
  const official = rows.find(r => r.status === 'official')
  if (official) return { tier: official.final, tierStatus: 'official', ruleVersion: official.ruleVersion ?? null }
  const estimate = rows.find(r => r.status !== 'official')
  if (allowEstimate && estimate) return { tier: estimate.final, tierStatus: 'estimate', ruleVersion: estimate.ruleVersion ?? null }
  return null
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
  const sectorLast = Object.fromEntries(SECTORS.map(s => [s, last[s]]))
  const isSettled = m => {
    const day = lastUsSession(m)
    return Object.values(last).every(series => series.get(m)?.[0] === day && series.get(m)[1] > 0)
      && ['spy', ...SECTORS].every(s => settled(closes[s], m))
  }
  const readings = (previous?.readings ?? []).map(r => ({ ...r }))
  const months = (previous?.months ?? []).map(r => ({ ...r }))
  const haveReading = new Set(readings.map(r => r.m))

  // 1) 月末读数：最近一个已收完的月份
  const lastSpy = [...last.spy.keys()].sort()
  let to = null
  for (let i = lastSpy.length - 1; i >= 0; i -= 1) if (isSettled(lastSpy[i])) { to = lastSpy[i]; break }
  const rows = to ? sectorRows(sectorLast, last.spy, to) : []
  const flags = rows.length > WIN ? turbFlags(turbulence(rows)) : new Map()
  const today = generatedAt.slice(0, 10)
  for (const m of [...flags.keys()].filter(x => x >= startReading).sort()) {
    if (haveReading.has(m)) continue
    if (!isSettled(m) || last.spy.get(addMonth(m, -1))?.[0] !== lastUsSession(addMonth(m, -1))) break
    const tier = tierFor(liveRows, m, { allowEstimate: isSettled(addMonth(m, 1)) })
    if (!tier) break
    const f = flags.get(m)
    const w = SHARE[tier.tier]
    readings.push({
      m, lastDay: last.spy.get(m)[0], phase: m === startReading ? 'start' : 'forward',
      d: round(f.d, 6), threshold: round(f.threshold, 6), nD: f.nD, turbulent: f.on ? 1 : 0,
      ...tier, w, writtenAt: generatedAt, late: today > deadline(m) ? 1 : 0,
      next: { t: addMonth(m, 1), ...targets(w, f.on) },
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
    if (begin?.[0] !== lastUsSession(addMonth(t, -1)) || end?.[0] !== lastUsSession(t)) break
    const ret = {}
    let missing = false
    for (const key of ['spy', 'dbmf', 'kmlm', 'bil']) {
      const a = last[key].get(addMonth(t, -1))
      const b = last[key].get(t)
      if (!a || !b || a[0] !== begin[0] || b[0] !== end[0]) { missing = true; break }
      ret[key] = round(b[1] / a[1] - 1, 6)
    }
    if (missing) break
    const sleeve = { eq: ret.spy, mf: round((ret.dbmf + ret.kmlm) / 2, 6), cash: ret.bil }
    const prevRow = months.at(-1)
    const net = {}
    const tos = {}
    for (const id of ['X4', 'B', 'C2']) {
      const prevDrift = prevRow && prevRow.t === addMonth(t, -1) ? drift(prevRow.weights[id], prevRow.sleeve) : null
      tos[id] = round(turnover(r.next[id], prevDrift), 6)
      net[id] = round(grossReturn(r.next[id], sleeve) - COST * tos[id], 6)
    }
    net.H = sleeve.eq
    months.push({
      t, from: r.m, tier: r.tier, tierStatus: r.tierStatus, w: r.w, turbulent: r.turbulent,
      weights: { X4: r.next.X4, B: r.next.B, C2: r.next.C2 },
      sleeve, funds: { ...ret }, days: [begin[0], end[0]], turnover: tos, net,
    })
    haveMonth.add(t)
  }

  const latest = readings.at(-1) ?? null
  return {
    ledger: LEDGER,
    since,
    startReading,
    generatedAt,
    rule: '收益月 t 用 t−1 月末实际公布的 v2.2 档位定股票比例 w（不借钱）；t−1 月末 9 只 SPDR 板块 ETF 的月收益相对过去 120 个月的马氏距离进入截至当月全部读数的最高 20%（金融湍流）时，股票减半为 w/2，减下来的 w/2 放管理期货（DBMF / KMLM 各半），现金 1 − w 放 BIL；不湍流时 SPY w、BIL 1 − w。对照：现行 B（SPY w、BIL 1 − w）；另报 C2（湍流时减下来的放现金）与持有 SPY。套间成本 0.05% × 换手，持有 SPY 不扣。',
    sources: '板块 ETF（XLB XLE XLF XLI XLK XLP XLU XLV XLY）、SPY、DBMF、KMLM、BIL：Yahoo 复权收盘（每月最后一个交易日）；档位：public/data/macro-posture.json 前推记录的月末正式定档。',
    latest: latest ? { m: latest.m, d: latest.d, threshold: latest.threshold, turbulent: latest.turbulent, tier: latest.tier, w: latest.w, next: latest.next } : null,
    readings,
    months,
    summary: summarize(months),
  }
}

// ---------------------------------------------------------------- 汇总与判定（每次运行由 months 重算）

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

export const cagrOf = rs => (rs.length ? compound(rs) ** (12 / rs.length) - 1 : null)

function sharpe(rs, cash) {
  if (rs.length < 2) return null
  const ex = rs.map((r, i) => r - cash[i])
  const mu = ex.reduce((s, x) => s + x, 0) / ex.length
  const sd = Math.sqrt(ex.reduce((s, x) => s + (x - mu) ** 2, 0) / (ex.length - 1))
  return sd ? (mu / sd) * Math.sqrt(12) : null
}

/** D3 对照 Bs：SPY c·w、BIL 1 − c·w，c = 窗口内 X4 股票权重之和 ÷ B 股票权重之和（同平均比例恒定缩小） */
export function scaledBaseline(rows) {
  const sb = rows.reduce((s, r) => s + r.weights.B.eq, 0)
  const c = sb ? rows.reduce((s, r) => s + r.weights.X4.eq, 0) / sb : 1
  const net = runPortfolio(rows.map(r => ({ weights: { eq: c * r.w, mf: 0, cash: 1 - c * r.w }, sleeve: r.sleeve })))
  return { c, net }
}

export function windowStats(rows) {
  const cash = rows.map(r => r.sleeve.cash)
  const ids = ['X4', 'B', 'C2', 'H']
  const series = Object.fromEntries(ids.map(id => [id, rows.map(r => r.net[id])]))
  const bs = scaledBaseline(rows)
  series.Bs = bs.net
  const stats = Object.fromEntries(Object.entries(series).map(([id, rs]) => [id, {
    cum: round(compound(rs) - 1, 6),
    cagr: rows.length >= 12 ? round(cagrOf(rs), 6) : null,
    mdd: round(maxDrawdown(rs), 6),
    sharpe: rows.length >= 12 ? round(sharpe(rs, cash), 4) : null,
  }]))
  return { months: rows.length, c: round(bs.c, 6), turbulentMonths: rows.filter(r => r.turbulent).length, stats }
}

/** SPEC 第 5 节判定公式（用未取整的数值） */
export function judge(rows) {
  const x = rows.map(r => r.net.X4)
  const b = rows.map(r => r.net.B)
  const bs = scaledBaseline(rows).net
  const cx = cagrOf(x)
  const cb = cagrOf(b)
  const cs = cagrOf(bs)
  const mx = maxDrawdown(x)
  const mb = maxDrawdown(b)
  const D1 = mx - mb >= D1_MARGIN
  const D2 = cx >= cb - D2_TOLERANCE
  const D3 = cx > cs
  let verdict = 'uncertain'
  if (D1 && D2 && D3) verdict = 'confirmed'
  else if (mx < mb - 1e-12 || cx < cb - REJECT_CAGR) verdict = 'rejected'
  return { D1, D2, D3, verdict, dCagr: round(cx - cb, 6), dMdd: round(mx - mb, 6), cagrBs: round(cs, 6) }
}

export function summarize(months) {
  const all = windowStats(months)
  let first = null
  let final = null
  let verdict = 'accumulating'
  if (months.length >= FIRST_JUDGE) {
    first = { through: months[FIRST_JUDGE - 1].t, ...judge(months.slice(0, FIRST_JUDGE)) }
    verdict = first.verdict === 'uncertain' ? 'uncertain' : first.verdict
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
