// L-117 C1 三地分仓位：A 股 / 港股各四张票（估值、趋势、资金面、全球）→ 仓位 = 有利票数 ÷ 4。
// 纯函数，与 docs/research/three-market-sizing-2026-12-01/run.py 的票规则一致；回放测试用研究冻结快照对 f_series 零差。
// 前推台账：每月末冻结一行，只追加、不改已写入行；未就绪月份 break（不跳过），过期写 missing。

import { addDays, isTradingDay } from './trading-calendar.mjs'

export const LEDGER = 'L-117'
export const SINCE = '2026-12'
/** 第一次判定需要的成功冻结信号月数（missing 不计入，凑满才判） */
export const DECISION_MONTHS = 36
/** 名义信号窗（零 missing）：2026-12～2029-11 → 收益到 2029-12 → 判定 2030-01 */
export const NOMINAL_DECISION_THROUGH = '2029-11'
export const NOMINAL_RETURN_THROUGH = '2029-12'
export const NOMINAL_FIRST_JUDGE = '2030-01'
/** 有 missing 则顺延直至凑满 36 个有效月；信号最多收到 2031-11，最晚第一次判定 2032-01 */
export const LATEST_SIGNAL_THROUGH = '2031-11'
export const LATEST_RETURN_THROUGH = '2031-12'
export const LATEST_FIRST_JUDGE = '2032-01'
/** 兼容旧字段：名义终点 */
export const DECISION_THROUGH = NOMINAL_DECISION_THROUGH
export const RETURN_THROUGH = NOMINAL_RETURN_THROUGH
export const FIRST_JUDGE = NOMINAL_FIRST_JUDGE
/** L-107 风格：第一次不确定则满 60 个有效月再终判 */
export const FINAL_MONTHS = 60
export const FINAL_JUDGE = '2031-12'
export const LATEST_FINAL_JUDGE = '2033-12'
/** 月末过后仍未就绪超过该日历天数 → 写入 missing 并以非零退出 */
export const LATE_DAYS = 10

/** HKMA 日度 1M HIBOR：单页足够覆盖 M−3～M（约 4 个月交易日）；API 日期过滤无效，勿分页拉多年 */
export const HKMA_HIBOR_DAILY_URL = 'https://api.hkma.gov.hk/public/market-data-and-statistics/daily-monetary-statistics/daily-figures-interbank-liquidity'
export const HIBOR_DAILY_PAGESIZE = 100

export function hiborDailyListUrl({ pagesize = HIBOR_DAILY_PAGESIZE } = {}) {
  return `${HKMA_HIBOR_DAILY_URL}?pagesize=${pagesize}&offset=0&sortby=end_of_date&sortorder=desc`
}

export const RULE = [
  'L-117 C1：A 股、港股各数四张票（本地估值 / 趋势 / 资金面 + 美国 v2.2）；',
  '不利 = PE 近 10 年分位 ≥ 80%、月末价低于 10 个月均线、短端利率 3 个月升 ≥ 1 个百分点、v2.2 为 defense / lean-defense；',
  '仓位 = 有利票数 ÷ 4。美股 43% 不动。',
  'returns[] 只冻结收益月目标权重；组合损益在判定时按 SPEC 第 2 节人民币全收益与 L-106 引擎统一计算（不回写已冻 returns）。',
  '信号月 m 的 f 用于收益月 t = m+1；判定只数成功冻结的 rows（missing 不计入）。',
  '凑满 36 个有效冻结月才第一次判定：名义无 missing 时信号至 2029-11、收益到 2029-12、判定 2030-01；',
  '有 missing 则顺延窗口继续记，最晚信号 2031-11、最晚第一次判定 2032-01。',
  'missing 信号月的下一收益月：沿用上一成功冻结月的目标权重；尚无成功月则 f≡1（固定 43/36/21）。',
  '不确定则满 60 个有效月终判（名义 2031-12，顺延时最晚 2033-12）。',
].join('')

export const DEFENSE_TIERS = new Set(['defense', 'lean-defense'])
export const VALUATION_THR = 0.8
export const VALUATION_MIN = 24
export const VALUATION_WINDOW = 120
export const TREND_WINDOW = 10
export const LIQ_LOOKBACK = 3
export const LIQ_THRESHOLD = 1.0

export function addMonth(m, k) {
  const [y, mo] = m.split('-').map(Number)
  const index = y * 12 + (mo - 1) + k
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`
}

export const monthsBetween = (a, b) => {
  const [ya, ma] = a.split('-').map(Number)
  const [yb, mb] = b.split('-').map(Number)
  return (yb - ya) * 12 + (mb - ma)
}

const round = (v, d = 6) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10 ** d) / 10 ** d)

/** [[date, value], ...] → Map(YYYY-MM → 当月最后一个有值) */
export function lastByMonth(rows, valueIndex = 1) {
  const out = new Map()
  for (const row of rows ?? []) {
    const d = row?.[0]
    const v = Number(row?.[valueIndex])
    if (typeof d !== 'string' || !Number.isFinite(v)) continue
    out.set(d.slice(0, 7), { date: d.slice(0, 10), value: v })
  }
  return out
}

/** 月度序列缺值沿用最近一个已有值（与 run.py monthly_ffill 相同） */
export function monthlyFfill(byMonth, start, end) {
  const out = new Map()
  let last = null
  for (let m = start; m <= end; m = addMonth(m, 1)) {
    if (byMonth.has(m)) last = byMonth.get(m)
    if (last != null) out.set(m, typeof last === 'object' && last !== null && 'value' in last ? last : { date: `${m}-01`, value: last })
  }
  return out
}

/**
 * 只填到最后一个真实观测月（含），绝不把滞后月份填成「当月」。
 * 历史内部缺口可填；前沿未发布的月份保持缺失。
 */
export function monthlyFfillToLastObs(byMonth, start, end) {
  const months = [...byMonth.keys()].filter(m => m >= start && m <= end).sort()
  const lastObs = months.at(-1)
  if (!lastObs || lastObs < start) return new Map()
  return monthlyFfill(byMonth, start, lastObs)
}

/** 该月是否有真实观测（非向前填充） */
export function hasNativeMonth(byMonth, month) {
  return byMonth.has(month)
}

/** 资金面冻结就绪：M 与 M−3 都必须是当月真实值 */
export function liquidityNativeReady(rateRaw, month) {
  return hasNativeMonth(rateRaw, month) && hasNativeMonth(rateRaw, addMonth(month, -LIQ_LOOKBACK))
}

/** 日历月末日 YYYY-MM-DD */
export function monthEndDay(month) {
  const [y, mo] = month.split('-').map(Number)
  return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10)
}

/** 该月最后一个交易日（日历：cn / hk） */
export function lastTradingDayOfMonth(month, market = 'cn') {
  let d = monthEndDay(month)
  while (!isTradingDay(market, d)) d = addDays(d, -1)
  return d
}

/** today 距该月日历月末的日历天数（月末当天为 0） */
export function daysPastMonthEnd(month, today) {
  return Math.floor((Date.parse(today) - Date.parse(monthEndDay(month))) / 86400000)
}

/** 待冻结信号月（SINCE … currentMonth−1，排除已冻结与已记 missing） */
export function pendingMonths(previous, today) {
  const currentMonth = today.slice(0, 7)
  const have = new Set((previous?.rows ?? []).map(r => r.month))
  const miss = new Set((previous?.missing ?? []).map(r => r.month))
  const out = []
  for (let m = SINCE; m < currentMonth; m = addMonth(m, 1)) {
    if (!have.has(m) && !miss.has(m)) out.push(m)
  }
  return out
}

/**
 * 月度 Map 是否已结算（参照 refill settled / erp 月末交易日）：
 * 已有更晚月份的观测，或本月观测日等于该市场月末最后交易日。
 * 月中任意一日 ≠ 结算，不能冻结。
 */
export function monthSettled(byMonth, month, market = 'cn') {
  for (const m of byMonth.keys()) {
    if (m > month) return true
  }
  const row = byMonth.get(month)
  if (row == null) return false
  const date = typeof row === 'number' ? null : row?.date
  if (typeof date !== 'string' || date.slice(0, 7) !== month) return false
  return date === lastTradingDayOfMonth(month, market)
}

/**
 * 月末输入是否齐：各序列已结算、利率 M 与 M−3 为原生且已结算、v2.2 正式定档。
 * rate*Raw：未 ffill 的原生月度利率。
 */
export function monthReady(month, {
  peA, peH, pxA, pxH, rateA, rateH, rateARaw, rateHRaw, official, requireOfficialTier = true,
}) {
  const reasons = []
  if (requireOfficialTier && !official) reasons.push('缺 v2.2 正式定档')
  const checkObs = (label, map, market) => {
    const row = map?.get(month)
    const date = row == null ? null : (typeof row === 'number' ? null : row.date)
    if (row == null || (typeof row !== 'number' && (row.value == null || !Number.isFinite(row.value)))) {
      reasons.push(`${label} 缺 ${month} 读数`)
      return
    }
    if (date && date.slice(0, 7) !== month) {
      reasons.push(`${label} 日期 ${date} 不在 ${month}`)
      return
    }
    if (!monthSettled(map, month, market)) {
      reasons.push(`${label} ${month} 未结算（需有更晚月或观测日=月末交易日，当前 ${date ?? '无日期'}）`)
    }
  }
  checkObs('A股PE', peA, 'cn')
  checkObs('港股PE', peH, 'hk')
  checkObs('A股价', pxA, 'cn')
  checkObs('港股价', pxH, 'hk')

  const checkRate = (label, raw, market) => {
    if (!liquidityNativeReady(raw, month)) {
      reasons.push(`${label}缺 ${month} 或 ${addMonth(month, -LIQ_LOOKBACK)} 当月真实值（禁止用向前填充冻结）`)
      return
    }
    for (const m of [month, addMonth(month, -LIQ_LOOKBACK)]) {
      if (!monthSettled(raw, m, market)) {
        reasons.push(`${label}${m} 未结算（月中值不能冻结）`)
      }
    }
  }
  checkRate('A股利率', rateARaw ?? rateA, 'cn')
  checkRate('港股利率', rateHRaw ?? rateH, 'hk')
  return { ready: reasons.length === 0, reasons }
}

/** 与 run.py 完全一致的窗口：pe.index > m-120 且 ≤ m（Period 减法） */
export function valuationUnfavorableStrict(peByMonth, month, thr = VALUATION_THR) {
  const cur = peByMonth.get(month)
  const x = cur == null ? null : (typeof cur === 'number' ? cur : cur.value)
  if (x == null || !Number.isFinite(x)) return null
  const lo = addMonth(month, -VALUATION_WINDOW) // m - 120；只要 > lo
  const window = []
  for (const [m, row] of peByMonth) {
    if (m <= lo || m > month) continue
    const v = typeof row === 'number' ? row : row?.value
    if (v != null && Number.isFinite(v)) window.push(v)
  }
  if (window.length < VALUATION_MIN) return null
  const below = window.filter(v => v < x).length
  const equal = window.filter(v => v === x).length
  return (below + 0.5 * equal) / window.length >= thr
}

/** 趋势票：P_m < 最近 10 个月月末（含 m）均值 → 不利；不足 10 个有值月 → 无读数 */
export function trendUnfavorable(pxByMonth, month) {
  const cur = pxByMonth.get(month)
  const px = cur == null ? null : (typeof cur === 'number' ? cur : cur.value)
  if (px == null || !Number.isFinite(px)) return null
  const lo = addMonth(month, -TREND_WINDOW) // m - 10；只要 > lo
  const window = []
  for (const [m, row] of pxByMonth) {
    if (m <= lo || m > month) continue
    const v = typeof row === 'number' ? row : row?.value
    if (v != null && Number.isFinite(v)) window.push(v)
  }
  if (window.length !== TREND_WINDOW) return null
  const mean = window.reduce((s, v) => s + v, 0) / window.length
  return px < mean
}

/** 资金面：值_m − 值_{m−3} ≥ 1.00 个百分点 → 不利 */
export function liquidityUnfavorable(rateByMonth, month) {
  const cur = rateByMonth.get(month)
  const prev = rateByMonth.get(addMonth(month, -LIQ_LOOKBACK))
  const a = cur == null ? null : (typeof cur === 'number' ? cur : cur.value)
  const b = prev == null ? null : (typeof prev === 'number' ? prev : prev.value)
  if (a == null || b == null || !Number.isFinite(a) || !Number.isFinite(b)) return null
  return a - b >= LIQ_THRESHOLD
}

/** 全球票：v2.2 档位 ∈ {defense, lean-defense} → 不利 */
export function globalUnfavorable(tier) {
  if (tier == null || tier === '') return null
  return DEFENSE_TIERS.has(tier)
}

/**
 * 单市场四张票。返回 { votes, unfavorable, favorable, share, available }；缺票时 share 为 null。
 * votes.* = true 表示不利。
 */
export function marketReading({ pe, px, rate, tier }, month, { valuationThr = VALUATION_THR } = {}) {
  const votes = {
    valuation: valuationUnfavorableStrict(pe, month, valuationThr),
    trend: trendUnfavorable(px, month),
    liquidity: liquidityUnfavorable(rate, month),
    global: globalUnfavorable(tier),
  }
  const keys = ['valuation', 'trend', 'liquidity', 'global']
  const available = keys.filter(k => votes[k] != null).length
  if (available !== keys.length) {
    return { month, votes, unfavorable: null, favorable: null, share: null, available }
  }
  const unfavorable = keys.reduce((n, k) => n + (votes[k] ? 1 : 0), 0)
  const favorable = keys.length - unfavorable
  return { month, votes, unfavorable, favorable, share: favorable / keys.length, available }
}

/** C1 比例：f = favorable / 4；C2 多数票：favorable ≥ 2 → 1 否则 0 */
export function shareFromVotes(votes, rule = 'C1') {
  const keys = ['valuation', 'trend', 'liquidity', 'global']
  if (keys.some(k => votes[k] == null)) return null
  const unfavorable = keys.reduce((n, k) => n + (votes[k] ? 1 : 0), 0)
  const favorable = keys.length - unfavorable
  if (rule === 'C2') return favorable >= 2 ? 1 : 0
  return favorable / keys.length
}

/**
 * 用完整序列算每个信号月的 C1 / C2 仓位。
 * inputs: { A: { pe, px, rate }, H: { pe, px, rate }, tiers: Map(月 → tier) }
 */
export function fSeries(inputs, { from, to, rules = ['C1', 'C2'] } = {}) {
  const out = Object.fromEntries(rules.map(r => [r, { A: {}, H: {} }]))
  for (let m = from; m <= to; m = addMonth(m, 1)) {
    const tier = inputs.tiers.get(m) ?? null
    for (const market of ['A', 'H']) {
      const src = inputs[market]
      const reading = marketReading({ pe: src.pe, px: src.px, rate: src.rate, tier }, m)
      for (const rule of rules) {
        const share = reading.share == null ? null : (rule === 'C2' ? shareFromVotes(reading.votes, 'C2') : reading.share)
        if (share != null) out[rule][market][m] = share
      }
    }
  }
  return out
}

/**
 * 与 results.json f_series 同形：键是收益月 t，值是信号月 t−1 的仓位（run.py：F[c][m][t - 1]）。
 */
export function fSeriesForReturns(inputs, { from, to, rules = ['C1', 'C2'], lag = 1 } = {}) {
  const signals = fSeries(inputs, { from: addMonth(from, -lag), to: addMonth(to, -lag), rules })
  const out = Object.fromEntries(rules.map(r => [r, { A: {}, H: {} }]))
  for (const rule of rules) {
    for (const market of ['A', 'H']) {
      for (let t = from; t <= to; t = addMonth(t, 1)) {
        const v = signals[rule][market][addMonth(t, -lag)]
        if (v != null) out[rule][market][t] = v
      }
    }
  }
  return out
}

function inputSnapshot(label, row, source) {
  if (row == null) return { value: null, date: null, source }
  if (typeof row === 'number') return { value: row, date: null, source }
  return { value: row.value ?? null, date: row.date ?? null, source }
}

/**
 * 冻结一行（一个信号月）：A / H 各自的票、有利数、仓位，以及输入值与来源。
 * sources: { A: { pe, px, rate }, H: { pe, px, rate }, tier }
 */
export function freezeMonth(month, series, sources, { tierStatus = null, frozenAt } = {}) {
  const tier = series.tiers.get(month) ?? null
  const markets = {}
  for (const id of ['A', 'H']) {
    const src = series[id]
    const reading = marketReading({ pe: src.pe, px: src.px, rate: src.rate, tier }, month)
    const peRow = src.pe.get(month)
    const pxRow = src.px.get(month)
    const rateRow = src.rate.get(month)
    const peHist = []
    const lo = addMonth(month, -VALUATION_WINDOW)
    for (const [m, row] of src.pe) {
      if (m <= lo || m > month) continue
      const v = typeof row === 'number' ? row : row?.value
      if (v != null && Number.isFinite(v)) peHist.push(v)
    }
    const x = peRow == null ? null : (typeof peRow === 'number' ? peRow : peRow.value)
    let pePercentile = null
    if (x != null && peHist.length >= VALUATION_MIN) {
      const below = peHist.filter(v => v < x).length
      const equal = peHist.filter(v => v === x).length
      pePercentile = round((below + 0.5 * equal) / peHist.length, 6)
    }
    markets[id] = {
      votes: reading.votes,
      favorable: reading.favorable,
      share: reading.share,
      inputs: {
        pe: { ...inputSnapshot('pe', peRow, sources[id].pe), percentile: pePercentile },
        price: inputSnapshot('price', pxRow, sources[id].px),
        rate: inputSnapshot('rate', rateRow, sources[id].rate),
        ratePrev3: inputSnapshot('ratePrev3', src.rate.get(addMonth(month, -LIQ_LOOKBACK)), sources[id].rate),
        tier: { value: tier, status: tierStatus, source: sources.tier },
      },
    }
  }
  return { month, markets, frozenAt }
}

function weightsFromShares(fA, fH) {
  const wUs = 0.43
  const wA = round(0.36 * fA, 6)
  const wH = round(0.21 * fH, 6)
  const cash = round(1 - wUs - wA - wH, 6)
  return { us: wUs, a: wA, h: wH, cash }
}

/** 信号月冻结后，记下对应收益月的目标权重（损益在判定时按 SPEC §2 统一算，不回写本行） */
export function returnTargetFromSignal(row) {
  const fA = row.markets.A.share
  const fH = row.markets.H.share
  if (fA == null || fH == null) return null
  return {
    month: addMonth(row.month, 1),
    signalMonth: row.month,
    signalStatus: 'frozen',
    fA,
    fH,
    weights: weightsFromShares(fA, fH),
    algorithm: '只冻目标权重；判定时按 SPEC §2 人民币全收益 + L-106 引擎（年费、现金利率、κ=0.15%）统一计算损益，不回写本行',
    frozenAt: row.frozenAt,
  }
}

/**
 * missing 信号月 → 下一收益月权重：沿用上一成功冻结月的 f；尚无则 f≡1（固定 43/36/21）。
 * 回撤 / 年化判定必须用这条，不能跳过收益月。
 */
export function returnTargetForMissingSignal(signalMonth, previousRows, frozenAt) {
  const prior = [...(previousRows ?? [])].filter(r => r.month < signalMonth).sort((a, b) => a.month.localeCompare(b.month)).at(-1)
  const fA = prior?.markets?.A?.share ?? 1
  const fH = prior?.markets?.H?.share ?? 1
  return {
    month: addMonth(signalMonth, 1),
    signalMonth,
    signalStatus: 'missing',
    carryFrom: prior?.month ?? null,
    fA,
    fH,
    weights: weightsFromShares(fA, fH),
    algorithm: prior
      ? `missing 信号月：沿用 ${prior.month} 冻结仓位；判定时按 SPEC §2 / L-106 引擎算损益`
      : 'missing 信号月且尚无成功冻结：f≡1（固定 43/36/21）；判定时按 SPEC §2 / L-106 引擎算损益',
    frozenAt,
  }
}

/**
 * 在已有记录上按月顺序追加已结束月份（≥ SINCE、< currentMonth）。
 * 遇到未就绪月份 break（不 continue 跳过）；超过 LATE_DAYS 写入 missing。
 * rateARaw / rateHRaw：未 ffill 的原生月度利率，用于就绪检查。
 */
export function buildRecord({
  previous, series, sources, today, generatedAt,
  requireOfficialTier = true, liveRows = [],
  rateARaw = null, rateHRaw = null, lateDays = LATE_DAYS,
}) {
  const currentMonth = today.slice(0, 7)
  const rows = [...(previous?.rows ?? [])]
  const missing = [...(previous?.missing ?? [])]
  const returns = [...(previous?.returns ?? [])]
  const have = new Set(rows.map(r => r.month))
  const missSet = new Set(missing.map(r => r.month))
  const returnHave = new Set(returns.map(r => r.month))
  const officialOf = m => (liveRows ?? []).find(r => r?.d === m && r.status === 'official')
  const newlyMissing = []
  let blocked = null

  const markMissing = (month, reasons) => {
    const entry = { month, reasons, markedAt: today }
    missing.push(entry)
    missSet.add(month)
    newlyMissing.push(entry)
    const target = returnTargetForMissingSignal(month, rows, today)
    if (target && !returnHave.has(target.month)) {
      returns.push(target)
      returnHave.add(target.month)
    }
  }

  for (let month = SINCE; month < currentMonth; month = addMonth(month, 1)) {
    if (have.has(month) || missSet.has(month)) continue
    // 名义窗之后仍可顺延，但不超过最晚信号月
    if (month > LATEST_SIGNAL_THROUGH) {
      blocked = { month, reasons: [`已过最晚信号月 ${LATEST_SIGNAL_THROUGH}，仍不足 ${DECISION_MONTHS} 个有效月`] }
      break
    }
    const official = officialOf(month)
    const check = monthReady(month, {
      peA: series.A.pe,
      peH: series.H.pe,
      pxA: series.A.px,
      pxH: series.H.px,
      rateA: series.A.rate,
      rateH: series.H.rate,
      rateARaw: rateARaw ?? series.A.rate,
      rateHRaw: rateHRaw ?? series.H.rate,
      official,
      requireOfficialTier,
    })
    if (!check.ready) {
      const late = daysPastMonthEnd(month, today) > lateDays
      if (late) markMissing(month, check.reasons)
      else blocked = { month, reasons: check.reasons }
      break
    }
    const tier = official?.final ?? series.tiers.get(month)
    if (tier == null) {
      const late = daysPastMonthEnd(month, today) > lateDays
      if (late) markMissing(month, ['缺档位'])
      else blocked = { month, reasons: ['缺档位'] }
      break
    }
    const tagged = {
      A: series.A,
      H: series.H,
      tiers: new Map([...series.tiers, [month, tier]]),
    }
    const row = freezeMonth(month, tagged, sources, {
      tierStatus: official ? 'official' : 'estimate',
      frozenAt: today,
    })
    if (row.markets.A.share == null || row.markets.H.share == null) {
      const late = daysPastMonthEnd(month, today) > lateDays
      if (late) markMissing(month, ['四张票未齐（估值窗 / 趋势窗不足）'])
      else blocked = { month, reasons: ['四张票未齐（估值窗 / 趋势窗不足）'] }
      break
    }
    rows.push(row)
    have.add(month)
    const target = returnTargetFromSignal(row)
    if (target && !returnHave.has(target.month)) {
      returns.push(target)
      returnHave.add(target.month)
    }
  }

  // 当月预估（不冻结）
  let current = null
  if (series.tiers.has(currentMonth) || liveRows.some(r => r?.d === currentMonth)) {
    const live = liveRows.find(r => r?.d === currentMonth)
    const tier = live?.final ?? series.tiers.get(currentMonth) ?? null
    if (tier != null) {
      const tagged = {
        A: series.A,
        H: series.H,
        tiers: new Map([...series.tiers]),
      }
      tagged.tiers.set(currentMonth, tier)
      const est = freezeMonth(currentMonth, tagged, sources, { tierStatus: live?.status ?? 'estimate', frozenAt: null })
      current = { month: currentMonth, markets: est.markets, tierStatus: live?.status ?? 'estimate' }
    }
  }

  return {
    generatedAt,
    ledger: LEDGER,
    rule: RULE,
    since: SINCE,
    decisionMonths: DECISION_MONTHS,
    decisionThrough: DECISION_THROUGH,
    returnThrough: RETURN_THROUGH,
    firstJudge: FIRST_JUDGE,
    latestSignalThrough: LATEST_SIGNAL_THROUGH,
    latestReturnThrough: LATEST_RETURN_THROUGH,
    latestFirstJudge: LATEST_FIRST_JUDGE,
    finalMonths: FINAL_MONTHS,
    finalJudge: FINAL_JUDGE,
    latestFinalJudge: LATEST_FINAL_JUDGE,
    note: [
      '前推读数：只记录、不操作。完整月份按月末四张票冻结后不再改动；missing 与 returns 同样只追加。',
      `returns[] 只冻收益月目标权重；missing 信号月的下一收益月沿用上一冻结权重（无则 43/36/21）。`,
      `凑满 ${DECISION_MONTHS} 个有效冻结月才第一次判定（missing 不计）；名义 ${FIRST_JUDGE}，有 missing 顺延至最晚 ${LATEST_FIRST_JUDGE}；`,
      `不确定则满 ${FINAL_MONTHS} 个有效月终判（名义 ${FINAL_JUDGE}，顺延最晚 ${LATEST_FINAL_JUDGE}）。`,
    ].join(''),
    current,
    rows,
    returns,
    missing,
    blocked,
    newlyMissing,
  }
}

/** 已冻结的 rows / missing / returns 不能改、不能删 */
export function frozenViolations(previous, next) {
  const issues = []
  const afterRows = new Map((next?.rows ?? []).map(r => [r.month, JSON.stringify(r)]))
  for (const r of previous?.rows ?? []) {
    if (afterRows.get(r.month) !== JSON.stringify(r)) issues.push(r.month)
  }
  const afterMiss = new Map((next?.missing ?? []).map(r => [r.month, JSON.stringify(r)]))
  for (const r of previous?.missing ?? []) {
    if (afterMiss.get(r.month) !== JSON.stringify(r)) issues.push(`missing ${r.month}`)
  }
  const afterRet = new Map((next?.returns ?? []).map(r => [r.month, JSON.stringify(r)]))
  for (const r of previous?.returns ?? []) {
    if (afterRet.get(r.month) !== JSON.stringify(r)) issues.push(`returns ${r.month}`)
  }
  return issues
}

/** L-117 信号月、缺失月和下月目标必须一一对应。三个入口共用，核对过程不涉及收益。 */
export function threeMarketIssue(data, today) {
  if (data?.ledger !== LEDGER || data.since !== SINCE) return 'L-117 账本身份或起点不符'
  const month = today.slice(0, 7)
  const isMonth = m => typeof m === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(m)
  const isDate = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(d))
    && new Date(d).toISOString().slice(0, 10) === d
  for (const key of ['rows', 'missing', 'returns']) {
    if (!Array.isArray(data[key])) return `缺 ${key} 数组`
    let last = ''
    for (const row of data[key]) {
      const t = row?.month
      if (!isMonth(t)) return `${key} 含非法月份`
      if (t <= last) return `${key} 月份重复或倒序（${t}）`
      last = t
      if (key === 'returns') {
        if (!row.weights) return `returns ${t} 缺目标权重`
        if (t > month) return `returns 含未来月份（${t}）`
        continue
      }
      if (t >= month) return `${key} 含未结束或未来的月份（${t}）`
      if (t < SINCE || t > LATEST_SIGNAL_THROUGH) return `${t} 超出前推期`
      const stamp = key === 'rows' ? row.frozenAt : row.markedAt
      if (!isDate(stamp) || stamp > today || stamp <= monthEndDay(t)) return `${t} 的留档日期无效`
    }
  }
  const { rows, missing, returns } = data
  const frozen = new Map(rows.map(r => [r.month, r]))
  const missed = new Map(missing.map(r => [r.month, r]))
  if (rows.length + missing.length !== returns.length) return '信号月和次月目标权重没有一一对应'
  for (const [i, target] of returns.entries()) {
    const t = addMonth(SINCE, i)
    const row = frozen.get(t)
    const gap = missed.get(t)
    if (!!row === !!gap) return `${t} 缺少记录或同时标为冻结和缺失`
    if (row) {
      for (const market of ['A', 'H']) {
        const reading = row.markets?.[market]
        const tier = reading?.inputs?.tier
        if (tier?.status !== 'official' || tier.value !== row.markets?.A?.inputs?.tier?.value
          || !['offense', 'lean-offense', 'neutral', 'lean-defense', 'defense'].includes(tier.value))
          return `${t} 缺少一致的正式宏观档位`
        const votes = reading.votes
        if (!['valuation', 'trend', 'liquidity', 'global'].every(k => typeof votes?.[k] === 'boolean')
          || votes.global !== globalUnfavorable(tier.value)) return `${t} ${market} 的四张票不完整或与档位冲突`
        const share = shareFromVotes(votes)
        if (reading.favorable !== 4 * share || reading.share !== share) return `${t} ${market} 的票数或比例不符`
      }
    }
    const expected = row ? returnTargetFromSignal(row) : returnTargetForMissingSignal(t, rows, gap.markedAt)
    if (['signalMonth', 'month', 'signalStatus', 'carryFrom', 'fA', 'fH', 'frozenAt'].some(k => expected[k] !== target[k])
      || Object.keys(expected.weights).some(k => target.weights[k] !== expected.weights[k]))
      return `${t} 的次月目标权重或沿用来源不符`
  }
  return null
}
