// 按分红比例复权（CRSP 写法）：用「不复权 + 前复权」两份日线合成，不依赖分红送配表。
// 背景（L-095，docs/research/etf-adjust-audit-2026-11-30/）：东财 fqt=1 / 腾讯 qfq 前复权是「减法」（早年价格减去之后的累计分红），
// 东财 fqt=2 / 腾讯 hfq 后复权是「加法」（加上之前的累计分红），百分比收益都失真；按比例复权才与全收益指数 1 比 1。
// 影子运行（scripts/research/etf-strategy-oos/）、Train 长历史（docs/research/train-long-backtests/fetch.mjs）、
// 行情代理（server/market.mjs 的 adjust=tr）与 /lab/etf-signal-plans（src/features/etf-signal-plans/bars.ts）共用这一份。纯函数。
//
// 推导：在两次事件之间，前复权与不复权满足 F·q_t = C_t − A_t（F = 之后各次拆分比例之积，A = 之后累计分红，按当时份额计），
// 所以平常日子 ΔC = F·Δq；除息日 D_t = F·Δq_t − ΔC_t（> 0）；拆分日 C/q 的斜率从 F 变成 k·F。
// 比例复权日收益 r_t = (C_t·m_t + D_t) / C_{t−1}（m_t 为当天拆分比例），从最后一天往回推，最后一天 = 不复权价。
// 与 L-095 audit.mjs 的 buildP() 同一公式；差别只在分红 / 拆分从两份日线推出，而不是读分红送配表。

const WINDOW = 30
const r6 = (x) => Math.round(x * 1e6) / 1e6
const median = (a) => {
  const s = [...a].sort((x, y) => x - y)
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2
}
/** 价格四舍五入到 0.001 带来的容差（与 audit.mjs 相同）：F 越大前复权的舍入误差被放大越多 */
const tolerance = (F) => 0.0015 * Math.max(1, F)

/** 拆分比例贴近整数或整数倒数（1:2、1:3、2:1……）时取整，消除舍入误差 */
export function snapRatio(k) {
  for (let n = 1; n <= 10; n++) {
    for (const c of n === 1 ? [1] : [n, 1 / n]) if (Math.abs(Math.log(k / c)) < 0.02) return c
  }
  return k
}

/**
 * 区间 (lo, hi] 内相邻两天 ΔC / Δq 的稳健斜率（先中位数剔除事件日，再最小二乘）；有效天数不足返回 null。
 * 平常日子斜率 = F（之后各次拆分比例之积）。
 */
function slope(C, q, lo, hi) {
  const pairs = []
  for (let s = Math.max(1, lo + 1); s <= hi; s++) {
    const dq = q[s] - q[s - 1], dc = C[s] - C[s - 1]
    if (dq !== 0) pairs.push([dc, dq])
  }
  if (pairs.length < 5) return null
  const m = median(pairs.map(([dc, dq]) => dc / dq))
  const keep = pairs.filter(([dc, dq]) => Math.abs(dc - m * dq) <= 3 * tolerance(Math.abs(m)))
  const sxy = keep.reduce((s, [dc, dq]) => s + dc * dq, 0), sxx = keep.reduce((s, [, dq]) => s + dq * dq, 0)
  if (keep.length < 5 || sxx <= 0) return null
  const b = sxy / sxx
  // 舍入误差（每个价格约 0.0003 标准差）下斜率的相对误差；3 倍标准差超过 5% 的拆分判定线就不可信
  if (b <= 0 || (3 * 0.0004 * Math.sqrt(1 + b * b)) / (b * Math.sqrt(sxx)) > 0.05) return null
  return b
}

/** 拆分表的日期（折算基准日）→ 实际生效的交易日：之后 5 个交易日内按比例折算后开盘相对前收最接近不变的那天（audit.mjs 同法） */
function splitIndex(raw, date, k) {
  const i = raw.findIndex((b) => b.date >= date)
  if (i <= 0) return -1
  let best = Infinity, j = i
  for (let x = i; x < Math.min(raw.length, i + 5); x++) {
    const e = Math.abs(Math.log((raw[x].open * k) / raw[x - 1].close))
    if (e < best) { best = e; j = x }
  }
  return j
}

/**
 * 最后一天的 F（之后各次拆分比例之积）未知时的估计：候选为末段斜率与末日 不复权 ÷ 前复权（之后没有分红时恰为 F），
 * 取从末日往回「差额都在容差内」连续天数最长的那个（末段跨过一次拆分时斜率会混入拆分前的 F）。
 */
function estimateEndFactor(C, q) {
  const n = C.length
  const cands = [C[n - 1] / q[n - 1], slope(C, q, n - 1 - WINDOW, n - 1)].filter((x) => x > 0 && Number.isFinite(x)).map(snapRatio)
  if (!cands.length) return 1
  const run = (F) => {
    let t = n - 1
    while (t >= 1 && Math.abs(F * (q[t] - q[t - 1]) - (C[t] - C[t - 1])) <= tolerance(F)) t--
    return n - 1 - t
  }
  return cands.reduce((best, F) => (run(F) > run(best) ? F : best))
}

/**
 * 核心实现：不复权 + 前复权 → { bars, startFactor, dividends, splits }。
 * bars：按分红比例复权的日线 [{date, open, close, high, low}]（只保留两份都有的日期；最后一天 = 不复权价）。
 * opts.splits（可选）：[{ date, k }]，k = 拆分后份数 ÷ 拆分前份数（1:2 → 2；份额折算 1:0.3709 → 0.3709）；给出的直接采用。
 *   其余事件从两份日线推出：前复权斜率变化 ≥ 5% 判为拆分，否则正的差额判为分红；
 *   推不出斜率时（序列太短、波动太小）退回「不复权开盘相对前收跳变超过 ±25%」判拆分。
 * opts.endFactor（可选）：最后一天之后各次拆分比例之积 F。前复权锚定在「今天」，较早的分页最后一天之后可能还有拆分：
 *   分页时把较新一页返回的 startFactor 传给相邻较早一页（两页重叠一天），各页的 F 就首尾相接、不必估计。
 *   不给时：前复权 = 不复权（全历史的常见情形）取 1，否则用末段斜率估。
 * startFactor：第一天之后各次拆分比例之积（即第一天的 F），供上述分页续接。
 */
export function proportionalAdjust(rawBars, qfqBars, opts = {}) {
  const qByDate = new Map(qfqBars.map((b) => [b.date, b.close]))
  const raw = [...rawBars].filter((b) => qByDate.has(b.date)).sort((a, b) => a.date.localeCompare(b.date))
  const n = raw.length
  if (!n) return { bars: [], startFactor: opts.endFactor ?? 1, dividends: [], splits: [] }
  const C = raw.map((b) => b.close), q = raw.map((b) => qByDate.get(b.date))
  const D = new Array(n).fill(0), M = new Array(n).fill(1)
  const given = new Map()
  for (const s of opts.splits ?? []) {
    const j = splitIndex(raw, s.date, s.k)
    if (j > 0) given.set(j, (given.get(j) ?? 1) * s.k)
  }
  let F = opts.endFactor > 0 ? opts.endFactor : Math.abs(C[n - 1] - q[n - 1]) <= 1e-9 ? 1 : estimateEndFactor(C, q)
  for (let t = n - 1; t >= 1; t--) {
    if (given.has(t)) { M[t] = given.get(t); F *= M[t]; continue }
    const e = F * (q[t] - q[t - 1]) - (C[t] - C[t - 1])
    if (Math.abs(e) <= tolerance(F)) continue
    const before = slope(C, q, t - 1 - WINDOW, t - 1)
    const kHat = (C[t - 1] / C[t]) * (q[t] / q[t - 1])
    let isSplit, k
    if (before != null) {
      const rho = before / F
      isSplit = Math.abs(Math.log(rho)) >= 0.05
      // 前复权早年接近 0 时 kHat 不稳，与斜率差太多就用斜率
      k = snapRatio(kHat > 0 && Math.abs(Math.log(kHat / rho)) < 0.03 ? kHat : rho)
    } else {
      isSplit = Math.abs(raw[t].open / C[t - 1] - 1) > 0.25 && kHat > 0
      k = snapRatio(kHat)
    }
    if (isSplit) { M[t] = k; F *= k } else if (e > 0) D[t] = e
  }
  // 从第一天往后累计总收益指数，再整体缩放到最后一天 = 不复权价
  const g = new Array(n), go = new Array(n), gh = new Array(n), gl = new Array(n)
  g[0] = 1; go[0] = raw[0].open / C[0]; gh[0] = raw[0].high / C[0]; gl[0] = raw[0].low / C[0]
  for (let t = 1; t < n; t++) {
    const base = g[t - 1] / C[t - 1]
    g[t] = base * (C[t] * M[t] + D[t])
    go[t] = base * (raw[t].open * M[t] + D[t])
    gh[t] = base * (raw[t].high * M[t] + D[t])
    gl[t] = base * (raw[t].low * M[t] + D[t])
  }
  const s = C[n - 1] / g[n - 1]
  return {
    bars: raw.map((b, t) => ({ date: b.date, open: r6(go[t] * s), close: r6(g[t] * s), high: r6(gh[t] * s), low: r6(gl[t] * s) })),
    startFactor: F,
    dividends: raw.flatMap((b, t) => (D[t] ? [{ date: b.date, D: r6(D[t]) }] : [])),
    splits: raw.flatMap((b, t) => (M[t] !== 1 ? [{ date: b.date, k: r6(M[t]) }] : [])),
  }
}

/**
 * 不复权 + 前复权 → 按分红比例复权的日线（L-095 INTEGRATION 8.1 的接口）。events 同 proportionalAdjust 的 opts（{ splits, endFactor }）。
 * 与 audit.mjs buildP()（读分红送配表）对照：L-095 冻结的 92 只 ETF 东财 fqt=0/1，逐日收益最大差见 FIX-NOTES。
 */
export function proportionalFromPair(rawBars, qfqBars, events = {}) {
  return proportionalAdjust(rawBars, qfqBars, events).bars
}

/** 两份日线是否有事件（分红 / 拆分）：前复权与不复权逐日相同则没有，比例复权 = 不复权 = 前复权 */
export function hasAdjustEvents(rawBars, qfqBars) {
  const r = new Map(rawBars.map((b) => [b.date, b.close]))
  return qfqBars.some((b) => r.has(b.date) && Math.abs(r.get(b.date) - b.close) > 1e-9)
}
