import { isCalendarDate as validDate } from '../../utils/datasetEnvelope'
import { replay, type ReplayResult, type Series } from './replay'
import type { Holding, Portfolio } from './types'

const FX_LOOKBACK_DAYS = 5
const CASH_SYMBOL = '现金'
const dayMs = 86_400_000
const keyOf = (currency: string, symbol: string) => `${currency}:${symbol}`

function shiftCalendarDays(day: string, delta: number): string {
  const t = Date.parse(`${day}T00:00:00.000Z`) + delta * dayMs
  return new Date(t).toISOString().slice(0, 10)
}

/** 校验汇率序列：等长、合法升序、正有限；禁止乱序/非法。返回 date→rate。 */
function indexFx(series: Series, label: string): Map<string, number> {
  const { dates, values } = series
  if (dates.length !== values.length) throw new Error(`汇率序列长度不一致：${label}`)
  if (dates.length === 0) throw new Error(`汇率序列为空：${label}`)
  const out = new Map<string, number>()
  let prev: string | null = null
  for (let i = 0; i < dates.length; i++) {
    const d = dates[i]
    const v = values[i]
    if (!validDate(d)) throw new Error(`汇率日期非法：${label} ${d}`)
    if (prev !== null && d <= prev) throw new Error(`汇率日期乱序：${label}`)
    if (!Number.isFinite(v) || v <= 0) throw new Error(`汇率非正或非数：${label} ${d}`)
    out.set(d, v)
    prev = d
  }
  return out
}

/**
 * 当日或之前不超过 5 个自然日的汇率；禁止未来值。
 * 找不到返回 undefined（由调用方将该证券记为未知）。
 */
function fxOnOrBefore(byDay: Map<string, number>, day: string): number | undefined {
  for (let back = 0; back <= FX_LOOKBACK_DAYS; back++) {
    const d = shiftCalendarDays(day, -back)
    const v = byDay.get(d)
    if (v !== undefined) return v
  }
  return undefined
}

/**
 * 原币价 × 汇率 → 人民币计价序列。
 * 窗口内任一日缺「当日或之前 ≤5 自然日」汇率（含跨起止缺口、禁止未来值）→ 整段放弃（→未知）。
 */
function toCnySeries(
  ser: Series,
  fxByDay: Map<string, number>,
  start: string,
  end: string,
): Series | null {
  const dates: string[] = []
  const values: number[] = []
  for (let i = 0; i < ser.dates.length; i++) {
    const d = ser.dates[i]!
    const px = ser.values[i]!
    if (d >= start && d <= end) {
      const rate = fxOnOrBefore(fxByDay, d)
      if (rate === undefined) return null
      dates.push(d)
      values.push(px * rate)
    } else {
      // 窗外：有汇率则换算保留（利于缺口判定）；无则跳过，禁止用未来值凑
      const rate = fxOnOrBefore(fxByDay, d)
      if (rate !== undefined) {
        dates.push(d)
        values.push(px * rate)
      }
    }
  }
  // 端点/乱序/非正留给 replay 抛错；此处仅因缺汇率返回 null
  return { dates, values, weekly: ser.weekly }
}

/** 外币现金：固定原币单价 1，观察日 = 能覆盖起止的汇率日（含回看落到的点）。 */
function cashUnitSeries(fxByDay: Map<string, number>, start: string, end: string): Series | null {
  if (fxOnOrBefore(fxByDay, start) === undefined) return null
  if (fxOnOrBefore(fxByDay, end) === undefined) return null
  const dates = new Set<string>([start, end])
  for (const d of fxByDay.keys()) {
    if (d > start && d < end) dates.add(d)
  }
  // 若起止本身无观测、靠回看：仍要有 start/end 键，单价 1
  const sorted = [...dates].sort()
  return { dates: sorted, values: sorted.map(() => 1) }
}

function splitCash(portfolio: Portfolio): {
  cashCny: bigint
  fxCash: Holding[]
} {
  const by = portfolio.cashByCurrency
  if (!by) return { cashCny: portfolio.cash, fxCash: [] }

  const cny = by.CNY ?? 0n
  const usd = by.USD ?? 0n
  const hkd = by.HKD ?? 0n
  if (cny < 0n || usd < 0n || hkd < 0n) throw new Error('分项现金不能为负')
  if (cny + usd + hkd !== portfolio.cash) {
    throw new Error(`分项现金 ${cny + usd + hkd} 与现金合计 ${portfolio.cash} 不一致`)
  }
  const fxCash: Holding[] = []
  if (usd > 0n) fxCash.push({ symbol: CASH_SYMBOL, currency: 'USD', value: usd })
  if (hkd > 0n) fxCash.push({ symbol: CASH_SYMBOL, currency: 'HKD', value: hkd })
  return { cashCny: cny, fxCash }
}

/**
 * 带汇率的历史压力回放：原币复权价 × 每单位外币兑人民币汇率后，复用 replay。
 * CNY 不换汇；外币缺可用汇率（当日或之前 ≤5 自然日）→ 该证券未知；不近似、不用未来值。
 * 可选 cashByCurrency：外币现金作符号「现金」、单价 1 参与汇率重估；未给分项则现金按人民币不变。
 */
export function convertedInputs(
  portfolio: Portfolio,
  series: Map<string, Series>,
  start: string,
  end: string,
  fx: Partial<Record<'USD' | 'HKD', Series>>,
  mode: 'event' | 'recent' = 'event',
) {
  const { cashCny, fxCash } = splitCash(portfolio)

  const fxIndex = new Map<'USD' | 'HKD', Map<string, number>>()
  for (const ccy of ['USD', 'HKD'] as const) {
    const ser = fx[ccy]
    if (!ser) continue
    fxIndex.set(ccy, indexFx(ser, ccy))
  }

  const adjusted: Portfolio = {
    asOf: portfolio.asOf,
    total: portfolio.total,
    cash: cashCny,
    holdings: [...portfolio.holdings, ...fxCash],
  }

  const cnySeries = new Map<string, Series>()

  // 先为外币现金建单价 1 序列（若有汇率）
  for (const h of fxCash) {
    const ccy = h.currency as 'USD' | 'HKD'
    const indexed = fxIndex.get(ccy)
    const k = keyOf(ccy, CASH_SYMBOL)
    if (!indexed) continue // 无汇率 → 不进 map → replay 计未知
    if (mode === 'recent') {
      // 近期分析的端点由共同观测日决定。外币现金只使用实际汇率日。
      cnySeries.set(k, { dates: [...indexed.keys()], values: [...indexed.values()] })
      continue
    }
    const unit = cashUnitSeries(indexed, start, end)
    if (!unit) continue
    const converted = toCnySeries(unit, indexed, start, end)
    if (converted) cnySeries.set(k, converted)
  }

  // 持仓：CNY 原样；外币 × 汇率；缺汇率则省略 → 未知
  const seen = new Set<string>()
  for (const h of portfolio.holdings) {
    if (h.value <= 0n) continue
    const k = keyOf(h.currency, h.symbol)
    if (seen.has(k)) continue
    seen.add(k)
    const ser = series.get(k)
    if (!ser) continue
    if (h.currency === 'CNY') {
      cnySeries.set(k, ser)
      continue
    }
    if (h.currency !== 'USD' && h.currency !== 'HKD') {
      // 非预期外币：无汇率通道 → 当作未知（不放入）
      continue
    }
    const indexed = fxIndex.get(h.currency)
    if (!indexed) continue
    const converted = toCnySeries(ser, indexed, start, end)
    if (converted) cnySeries.set(k, converted)
  }

  return { portfolio: adjusted, series: cnySeries }
}

export function replayFx(
  portfolio: Portfolio, series: Map<string, Series>, start: string, end: string,
  fx: Partial<Record<'USD' | 'HKD', Series>>,
): ReplayResult {
  const converted = convertedInputs(portfolio, series, start, end, fx)
  return replay(converted.portfolio, converted.series, start, end)
}
