// 科技 / 成长 ETF 对比页（public/data/tech-etf-compare.json）的纯计算：区间收益、回撤、波动、夏普、滚动胜率、起点敏感度、
// 周线序列与持仓重合度。只用 Node 内置能力，网络与落盘在 scripts/tech-etf-compare.mjs。
//
// 口径（页面「口径」一节照抄这里）：
// - 收益：复权收盘价（拆股 + 分红再投资，Yahoo adjclose）。区间起点取「起点日当天或之前最后一个收盘」，
//   与基金公司公布的累计 / 年化业绩同一算法；市价口径，基金公司官网通常同时给净值（NAV）与市价两套。
// - 年化：(1 + 累计)^(365.25 / 自然日数) − 1；不足 360 个自然日的区间只给累计，不年化（近 1 年按周末落点可能只有 364 天，也照常年化）。
// - 超额：同一区间内基金年化 − QQQ 年化（不足 1 年用累计差）。
// - 最大回撤：区间内从任一高点到其后最低点的最大跌幅（逐日收盘）；全历史另给回到前高的日期。
// - 波动：日收益样本标准差 × √252。夏普：(日收益 − 当日 3 个月美国国债日收益) 的均值 × 252 ÷ 年化波动；
//   无风险利率用 13 周国库券收益率（Yahoo ^IRX，年化百分比 ÷ 100 ÷ 252）。
// - 滚动胜率：按月末取点，每个滚动 N 年窗口比较基金与 QQQ 的年化，基金更高记一胜；中位超额是这些窗口超额的中位数。

const DAY = /^\d{4}-\d{2}-\d{2}$/
const MS_DAY = 86_400_000

export const round = (x, n = 4) => (Number.isFinite(x) ? Math.round(x * 10 ** n) / 10 ** n : null)
const sig = (x, n = 6) => (Number.isFinite(x) ? Number(x.toPrecision(n)) : null)
const daysBetween = (a, b) => (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / MS_DAY

/** YYYY-MM-DD 加减整月（月末对齐：3-31 减 1 个月 → 2-28/29） */
export function shiftMonths(date, months) {
  const [y, m, d] = date.split('-').map(Number)
  const total = y * 12 + (m - 1) + months
  const ny = Math.floor(total / 12), nm = total % 12
  const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate()
  return `${ny}-${String(nm + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`
}

/** 清洗 [[date, price]]：日期合法、价格为正，按日期升序去重（同日保留后一条） */
export function cleanRows(rows) {
  const map = new Map()
  for (const r of rows ?? []) {
    if (!Array.isArray(r) || !DAY.test(r[0])) continue
    const v = Number(r[1])
    if (Number.isFinite(v) && v > 0) map.set(r[0], v)
  }
  return [...map].sort(([a], [b]) => a.localeCompare(b))
}

/** 一只基金的序列：dates / px，加按日期查下标的二分 */
export function makeSeries(rows) {
  const clean = cleanRows(rows)
  const dates = clean.map(r => r[0])
  const px = clean.map(r => r[1])
  /** 当天或之前最后一个收盘的下标；早于首日返回 -1 */
  const atOrBefore = date => {
    let lo = 0, hi = dates.length - 1, ans = -1
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      if (dates[mid] <= date) { ans = mid; lo = mid + 1 } else hi = mid - 1
    }
    return ans
  }
  return { dates, px, first: dates[0] ?? null, last: dates.at(-1) ?? null, atOrBefore }
}

/** 区间 [i0, i1] 内的最大回撤：{ dd（负数）, peak, trough } */
export function maxDrawdown(series, i0, i1) {
  let peakI = i0, best = { dd: 0, peak: null, trough: null }
  for (let i = i0; i <= i1; i++) {
    if (series.px[i] > series.px[peakI]) peakI = i
    const dd = series.px[i] / series.px[peakI] - 1
    if (dd < best.dd) best = { dd, peak: series.dates[peakI], trough: series.dates[i] }
  }
  return { dd: round(best.dd), peak: best.peak, trough: best.trough }
}

/** 全历史最大回撤，加回到前高的日期（未回到为 null）与水下自然日数 */
export function fullDrawdown(series) {
  if (series.dates.length < 2) return null
  const md = maxDrawdown(series, 0, series.dates.length - 1)
  if (!md.peak) return { ...md, recovered: null, underwaterDays: 0 }
  const peakPx = series.px[series.atOrBefore(md.peak)]
  let recovered = null
  for (let i = series.atOrBefore(md.trough) + 1; i < series.dates.length; i++) if (series.px[i] >= peakPx) { recovered = series.dates[i]; break }
  return { ...md, recovered, underwaterDays: Math.round(daysBetween(md.peak, recovered ?? series.last)) }
}

/** 日收益（i0 之后每一天相对前一天） */
function dailyReturns(series, i0, i1) {
  const out = []
  for (let i = i0 + 1; i <= i1; i++) out.push({ date: series.dates[i], r: series.px[i] / series.px[i - 1] - 1 })
  return out
}

function stdev(xs) {
  if (xs.length < 2) return null
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length
  return Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / (xs.length - 1))
}

export const annualize = (ret, days) => (days >= 360 ? (1 + ret) ** (365.25 / days) - 1 : null)

/**
 * 基金在 [start, end] 的统计。start 是起点日（取当天或之前最后一个收盘为基点）；基金首日晚于 start 时返回 null。
 * rf(date) → 当日无风险日收益（小数），没有利率时传 null 不算夏普。
 */
export function windowStats(series, start, end, rf = null) {
  const i0 = series.atOrBefore(start), i1 = series.atOrBefore(end)
  if (i0 < 0 || i1 <= i0 || series.first > start) return null
  const ret = series.px[i1] / series.px[i0] - 1
  const days = daysBetween(series.dates[i0], series.dates[i1])
  const ann = annualize(ret, days)
  const rets = dailyReturns(series, i0, i1)
  const sd = stdev(rets.map(x => x.r))
  const vol = sd === null ? null : sd * Math.sqrt(252)
  let sharpe = null
  if (rf && vol > 1e-8 && days >= 360) {
    const ex = rets.map(x => x.r - rf(x.date))
    sharpe = (ex.reduce((a, b) => a + b, 0) / ex.length) * 252 / vol
  }
  const md = maxDrawdown(series, i0, i1)
  return {
    from: series.dates[i0], to: series.dates[i1],
    ret: round(ret), ann: round(ann), vol: days >= 60 ? round(vol) : null, sharpe: round(sharpe, 2),
    maxDD: md.dd, ddPeak: md.peak, ddTrough: md.trough,
  }
}

/** 页面窗口：起点 = 截至日往前推；ytd 取上一年最后一个收盘；max = 基金首日 */
export const WINDOWS = [
  { id: '1m', label: '近 1 月', months: 1 },
  { id: '3m', label: '近 3 月', months: 3 },
  { id: 'ytd', label: '今年以来' },
  { id: '1y', label: '近 1 年', months: 12 },
  { id: '3y', label: '近 3 年', months: 36 },
  { id: '5y', label: '近 5 年', months: 60 },
  { id: '10y', label: '近 10 年', months: 120 },
  { id: '15y', label: '近 15 年', months: 180 },
  { id: '20y', label: '近 20 年', months: 240 },
  { id: 'max', label: '成立以来' },
]

export function windowStart(win, asOf, first) {
  if (win.id === 'ytd') return `${Number(asOf.slice(0, 4)) - 1}-12-31`
  if (win.id === 'max') return first
  return shiftMonths(asOf, -win.months)
}

/** 基金各窗口统计，附同区间 QQQ 的收益与超额 */
export function windowTable(series, bench, asOf, rf) {
  const out = {}
  for (const win of WINDOWS) {
    const start = windowStart(win, asOf, series.first)
    const s = windowStats(series, start, asOf, rf)
    if (!s) { out[win.id] = null; continue }
    const b = windowStats(bench, s.from, asOf, rf)
    const benchCovers = b && b.from === s.from
    out[win.id] = {
      ...s,
      benchRet: benchCovers ? b.ret : null,
      benchAnn: benchCovers ? b.ann : null,
      benchMaxDD: benchCovers ? b.maxDD : null,
      excess: benchCovers ? round(s.ann !== null && b.ann !== null ? s.ann - b.ann : s.ret - b.ret) : null,
    }
  }
  return out
}

/** 历次大跌：窗口内的最大回撤；基金首日晚于窗口起点记 partial（只覆盖后半段） */
export const CRISES = [
  { id: 'dotcom', label: '2000–02 互联网泡沫', from: '2000-01-01', to: '2002-12-31' },
  { id: 'gfc', label: '2007–09 金融危机', from: '2007-10-01', to: '2009-06-30' },
  { id: 'covid', label: '2020 新冠', from: '2020-02-01', to: '2020-04-30' },
  { id: 'y2022', label: '2022 加息', from: '2021-11-01', to: '2022-12-31' },
  { id: 'y2025', label: '2025 关税', from: '2025-02-01', to: '2025-04-30' },
]

export function crisisTable(series) {
  const out = {}
  for (const c of CRISES) {
    if (!series.first || series.first > c.to || series.last < c.from) { out[c.id] = null; continue }
    const i0 = Math.max(0, series.atOrBefore(c.from) < 0 ? 0 : series.atOrBefore(c.from))
    const i1 = series.atOrBefore(c.to)
    if (i1 <= i0) { out[c.id] = null; continue }
    const md = maxDrawdown(series, i0, i1)
    out[c.id] = { maxDD: md.dd, peak: md.peak, trough: md.trough, ...(series.first > c.from ? { partial: true } : {}) }
  }
  return out
}

/** 月末下标（按序列自身日历：每个月最后一个交易日） */
export function monthEnds(series) {
  const out = []
  for (let i = 0; i < series.dates.length; i++) {
    const next = series.dates[i + 1]
    if (!next || next.slice(0, 7) !== series.dates[i].slice(0, 7)) out.push(i)
  }
  return out
}

const median = xs => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/** 滚动 N 年（按月末取点）基金 vs 基准的年化比较 */
export function rollingVs(series, bench, years) {
  const ends = monthEnds(bench).map(i => bench.dates[i])
  const months = years * 12
  const excess = []
  let firstStart = null
  for (let k = months; k < ends.length; k++) {
    const start = ends[k - months], end = ends[k]
    if (series.first > start) continue
    const fi0 = series.atOrBefore(start), fi1 = series.atOrBefore(end)
    const bi0 = bench.atOrBefore(start), bi1 = bench.atOrBefore(end)
    if (fi0 < 0 || bi0 < 0 || series.dates[fi1] !== end) continue
    const days = daysBetween(start, end)
    const f = annualize(series.px[fi1] / series.px[fi0] - 1, days)
    const b = annualize(bench.px[bi1] / bench.px[bi0] - 1, days)
    if (f === null || b === null) continue
    firstStart ??= start
    excess.push(f - b)
  }
  if (!excess.length) return null
  return {
    n: excess.length,
    winRate: round(excess.filter(x => x > 0).length / excess.length, 3),
    median: round(median(excess)),
    worst: round(Math.min(...excess)),
    best: round(Math.max(...excess)),
    firstStart,
  }
}

/** 起点敏感度：从这些日子开始持有到截至日，基金年化 vs QQQ 年化 */
export const START_DATES = [
  { date: '1999-03-10', label: 'QQQ 上市（1999-03）' },
  { date: '2000-03-10', label: '互联网泡沫顶（2000-03）' },
  { date: '2002-10-09', label: '泡沫破裂底（2002-10）' },
  { date: '2007-10-31', label: '金融危机前高（2007-10）' },
  { date: '2009-03-09', label: '金融危机底（2009-03）' },
  { date: '2011-12-30', label: '2012 年初' },
  { date: '2015-12-31', label: '2016 年初' },
  { date: '2018-12-31', label: '2019 年初' },
  { date: '2021-11-19', label: '2021 年 11 月高点' },
  { date: '2022-12-30', label: '2023 年初' },
]

export function startSensitivity(series, bench, asOf) {
  return START_DATES.map(({ date }) => {
    if (!series.first || series.first > date || bench.first > date) return null
    const fi0 = series.atOrBefore(date), bi0 = bench.atOrBefore(date)
    const fi1 = series.atOrBefore(asOf), bi1 = bench.atOrBefore(asOf)
    const days = daysBetween(bench.dates[bi0], bench.dates[bi1])
    const f = annualize(series.px[fi1] / series.px[fi0] - 1, days)
    const b = annualize(bench.px[bi1] / bench.px[bi0] - 1, days)
    return f === null || b === null ? null : { ann: round(f), benchAnn: round(b), excess: round(f - b) }
  })
}

/** 周线（每周最后一个交易日 + 截至日）公共日期轴；各基金从首个有值的周开始，值为复权价（6 位有效数字） */
export function weeklyPanel(seriesBySymbol, axisSeries, asOf) {
  const weekKey = date => {
    const t = Date.parse(`${date}T00:00:00Z`)
    const dow = (new Date(t).getUTCDay() + 6) % 7 // 周一 = 0
    return new Date(t - dow * MS_DAY).toISOString().slice(0, 10)
  }
  const dates = []
  const ax = axisSeries.dates.filter(d => d <= asOf)
  for (let i = 0; i < ax.length; i++) if (i === ax.length - 1 || weekKey(ax[i + 1]) !== weekKey(ax[i])) dates.push(ax[i])
  const funds = {}
  for (const [symbol, s] of Object.entries(seriesBySymbol)) {
    const start = dates.findIndex(d => d >= s.first)
    if (start < 0) continue
    const v = []
    for (let k = start; k < dates.length; k++) {
      const i = s.atOrBefore(dates[k])
      v.push(i < 0 ? null : sig(s.px[i]))
    }
    funds[symbol] = { start, v }
  }
  return { dates, funds }
}

// ---------------------------------------------------------------- 持仓

/** 持仓代码归一：大写，去交易所后缀（"NVDA UW" / "ASML NA" → NVDA / ASML），BRK.B / BRK/B → BRK-B */
export function normTicker(raw) {
  const t = String(raw ?? '').trim().toUpperCase().replace(/\s+(US|UW|UQ|UN|UA|UR|NA|LN|JP|JT|TT|KS|GY|FP|SW|CN|HK)$/, '').replace(/[./]/g, '-')
  return t
}

/** 两只基金的持仓重合度：共同代码的权重取小值求和（权重为小数，0–1） */
export function overlap(a, b) {
  const mb = new Map(b.map(h => [h.ticker, h.weight]))
  let sum = 0
  for (const h of a) if (mb.has(h.ticker)) sum += Math.min(h.weight, mb.get(h.ticker))
  return round(sum)
}

/** 同一代码的多行（如不同股份类别写成同一代码）合并；去掉现金、期货与权重非正的行；按权重降序 */
export function normalizeHoldings(rows) {
  const map = new Map()
  for (const r of rows ?? []) {
    const ticker = normTicker(r.ticker)
    const weight = Number(r.weight)
    if (!ticker || !Number.isFinite(weight) || weight <= 0 || /^(CASH|USD|-+|N\/A)$/.test(ticker)) continue
    const prev = map.get(ticker)
    map.set(ticker, prev ? { ...prev, weight: prev.weight + weight } : { ticker, name: String(r.name ?? '').trim(), weight, ...(r.sector ? { sector: String(r.sector).trim() } : {}) })
  }
  return [...map.values()].sort((x, y) => y.weight - x.weight)
}

/** 行业分布（有行业列时）：{ 行业: 权重 }，按权重降序 */
export function sectorSplit(holdings) {
  if (!holdings.some(h => h.sector)) return null
  const map = new Map()
  for (const h of holdings) map.set(h.sector || '其他', (map.get(h.sector || '其他') ?? 0) + h.weight)
  return Object.fromEntries([...map].sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, round(v)]))
}

/** 一只基金的持仓摘要：前 n 大、持仓数、前十集中度、行业分布 */
export function holdingsSummary(holdings, n = 15) {
  return {
    count: holdings.length,
    top10: round(holdings.slice(0, 10).reduce((a, h) => a + h.weight, 0)),
    top: holdings.slice(0, n).map(h => ({ ticker: h.ticker, name: h.name, weight: round(h.weight) })),
    sectors: sectorSplit(holdings),
  }
}

/** 大权重股 × 基金矩阵：取各基金前十里出现过、最大权重最高的 k 个代码 */
export function bigNamesMatrix(holdingsBySymbol, k = 12) {
  const maxW = new Map(), names = new Map()
  for (const holdings of Object.values(holdingsBySymbol)) {
    for (const h of holdings.slice(0, 10)) {
      maxW.set(h.ticker, Math.max(maxW.get(h.ticker) ?? 0, h.weight))
      if (!names.has(h.ticker)) names.set(h.ticker, h.name)
    }
  }
  const tickers = [...maxW].sort((a, b) => b[1] - a[1]).slice(0, k).map(([t]) => t)
  const weights = {}
  for (const [symbol, holdings] of Object.entries(holdingsBySymbol)) {
    const m = new Map(holdings.map(h => [h.ticker, h.weight]))
    weights[symbol] = tickers.map(t => round(m.get(t) ?? 0))
  }
  return { tickers, names: tickers.map(t => names.get(t) ?? t), weights }
}
