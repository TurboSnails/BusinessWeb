import { isCalendarDate as validDate } from '../../utils/datasetEnvelope'
import type { Currency } from '../return-attribution/types'
import type { Portfolio } from './types'

/**
 * 同币种复权价；dates 与 values 等长、严格升序。
 * weekly=true：真实周线（约 7 日一点），连续缺口 >12 自然日拒绝。
 */
export type Series = { dates: string[]; values: number[]; weekly?: boolean }

export type ReplayRow = {
  symbol: string
  currency: string
  weight: number
  change: number | null
  impact: number | null
}

export type DrawdownDetail = {
  peak: string
  trough: string
  parts: { key: string; contribution: number }[]
}

export type ReplayResult = {
  covered: number
  unknown: number
  cash: number
  /** 已覆盖持仓对总资产的有符号贡献（权重×涨跌，不按覆盖率放大） */
  impact: number | null
  /** 未知按不变、现金不动的组合峰谷回撤（≤0） */
  drawdown: number | null
  /**
   * 最大回撤峰谷日上各已覆盖持仓贡献：w_i*(P_谷-P_峰)/P_起点/组合峰值净值。
   * 负为拖累、正为缓冲；不含现金/未知；部分覆盖不按覆盖率放大。
   * 无回撤、无覆盖、交集稀疏、无有效路径时省略。
   */
  drawdownDetail?: DrawdownDetail
  path: { day: string; change: number }[]
  rows: ReplayRow[]
}

/** 日线：容纳境内长假，拒绝过疏（约月频）。 */
const MAX_DAILY_GAP_DAYS = 21
/** 周线：允许约 7 日一点，连续缺口大于 12 自然日拒绝。 */
const MAX_WEEKLY_GAP_DAYS = 12

const dayMs = 86_400_000
const keyOf = (currency: string, symbol: string) => `${currency}:${symbol}`
const gapLimit = (s: Series) => (s.weekly ? MAX_WEEKLY_GAP_DAYS : MAX_DAILY_GAP_DAYS)

function calendarGapDays(a: string, b: string): number {
  return (Date.parse(`${b}T00:00:00.000Z`) - Date.parse(`${a}T00:00:00.000Z`)) / dayMs
}

/** 校验单条序列：等长、日期合法升序、价格有限且为正；返回 [start,end] 闭区间内的日期→价。 */
function sliceWindow(series: Series, start: string, end: string, label: string): Map<string, number> {
  const { dates, values } = series
  if (dates.length !== values.length) throw new Error(`价格序列长度不一致：${label}`)
  if (dates.length === 0) throw new Error(`价格序列为空：${label}`)
  const maxGap = gapLimit(series)

  const out = new Map<string, number>()
  let prev: string | null = null
  for (let i = 0; i < dates.length; i++) {
    const d = dates[i]
    const v = values[i]
    if (!validDate(d)) throw new Error(`价格日期非法：${label} ${d}`)
    if (prev !== null && d <= prev) throw new Error(`价格日期乱序：${label}`)
    if (!Number.isFinite(v) || v <= 0) throw new Error(`价格非正或非数：${label} ${d}`)
    if (prev !== null && d >= start && prev <= end && calendarGapDays(prev, d) > maxGap) {
      throw new Error(`价格中途缺口过长：${label} ${prev} → ${d}`)
    }
    if (d >= start && d <= end) out.set(d, v)
    prev = d
  }
  if (!out.has(start)) throw new Error(`缺少起点价格：${label} ${start}`)
  if (!out.has(end)) throw new Error(`缺少终点价格：${label} ${end}`)
  return out
}

/**
 * 历史压力回放：按初始权重买持、不换汇、不调仓；现金与无序列持仓不变。
 * 有序列但缺端点 / 乱序 / 非正 / 长缺口时抛错；无序列计为未知。
 */
export function replay(
  portfolio: Portfolio,
  series: Map<string, Series>,
  start: string,
  end: string,
): ReplayResult {
  const { total, cash, holdings, asOf } = portfolio
  if (!validDate(asOf)) throw new Error(`估值日期非法：${asOf}`)
  if (!validDate(start)) throw new Error(`起点日期非法：${start}`)
  if (!validDate(end)) throw new Error(`终点日期非法：${end}`)
  if (start > end) throw new Error(`起点晚于终点：${start} > ${end}`)
  if (end > asOf) throw new Error(`历史区间晚于估值日：${end} > ${asOf}`)
  if (start > asOf) throw new Error(`历史区间晚于估值日：${start} > ${asOf}`)
  if (total <= 0n) throw new Error('总资产必须大于 0')
  if (cash < 0n) throw new Error('现金不能为负')

  let sum = cash
  const merged = new Map<string, { symbol: string; currency: Currency; value: bigint }>()
  for (const h of holdings) {
    if (h.value < 0n) throw new Error(`持仓金额为负：${h.symbol}`)
    sum += h.value
    if (h.value === 0n) continue
    const k = keyOf(h.currency, h.symbol)
    const prev = merged.get(k)
    if (prev) prev.value += h.value
    else merged.set(k, { symbol: h.symbol, currency: h.currency, value: h.value })
  }
  if (sum !== total) throw new Error(`持仓加现金 ${sum} 与总额 ${total} 不一致`)

  const w = (v: bigint) => Number(v) / Number(total)
  const cashW = w(cash)

  type Covered = {
    symbol: string
    currency: Currency
    weight: number
    p0: number
    byDay: Map<string, number>
    maxGap: number
  }
  const coveredList: Covered[] = []
  const unknownRows: ReplayRow[] = []
  let covered = 0
  let unknown = 0

  for (const h of merged.values()) {
    const weight = w(h.value)
    const k = keyOf(h.currency, h.symbol)
    const ser = series.get(k)
    if (!ser) {
      unknown += weight
      unknownRows.push({ symbol: h.symbol, currency: h.currency, weight, change: null, impact: null })
      continue
    }
    const byDay = sliceWindow(ser, start, end, k)
    const p0 = byDay.get(start)!
    coveredList.push({ symbol: h.symbol, currency: h.currency, weight, p0, byDay, maxGap: gapLimit(ser) })
    covered += weight
  }

  const rows: ReplayRow[] = [
    ...coveredList.map(c => {
      const p1 = c.byDay.get(end)!
      const change = p1 / c.p0 - 1
      if (!Number.isFinite(change)) throw new Error(`涨跌非数：${keyOf(c.currency, c.symbol)}`)
      return {
        symbol: c.symbol,
        currency: c.currency,
        weight: c.weight,
        change,
        impact: c.weight * change,
      }
    }),
    ...unknownRows,
  ].sort((a, b) => b.weight - a.weight || a.symbol.localeCompare(b.symbol) || a.currency.localeCompare(b.currency))

  if (coveredList.length === 0) {
    return { covered, unknown, cash: cashW, impact: null, drawdown: null, path: [], rows }
  }

  // 共同观测日 = 各已覆盖序列在 [start,end] 的交集（日/周混合取交集；已保证含端点）
  let common = [...coveredList[0].byDay.keys()]
  for (let i = 1; i < coveredList.length; i++) {
    const set = coveredList[i].byDay
    common = common.filter(d => set.has(d))
  }
  common.sort()
  if (common[0] !== start || common[common.length - 1] !== end) {
    throw new Error(`共同交易日缺少端点：需要 ${start}…${end}`)
  }
  // 混合时取最严缺口上限（有周线则 ≤12）
  const commonMaxGap = Math.min(...coveredList.map(c => c.maxGap))
  for (let i = 1; i < common.length; i++) {
    if (calendarGapDays(common[i - 1], common[i]) > commonMaxGap) {
      // 两地休市错开时端点仍可比，不能用稀疏交集估计最大回撤。
      const impact = rows.reduce((sum,row)=>sum+(row.impact??0),0)
      if (!Number.isFinite(impact)) throw new Error('端点结果含非数')
      return {covered,unknown,cash:cashW,impact,drawdown:null,path:[],rows}
    }
  }

  const path: { day: string; change: number }[] = []
  let peak = 1
  let peakDay = common[0]!
  let drawdown = 0
  let troughDay = common[0]!
  let ddPeakDay = peakDay
  let ddPeakNav = peak
  for (const day of common) {
    let level = cashW + unknown // 现金与未知按不变
    for (const c of coveredList) {
      const px = c.byDay.get(day)
      if (px === undefined) throw new Error(`共同日缺价：${keyOf(c.currency, c.symbol)} ${day}`)
      const rel = px / c.p0
      if (!Number.isFinite(rel)) throw new Error(`相对价格非数：${keyOf(c.currency, c.symbol)} ${day}`)
      level += c.weight * rel
    }
    if (!Number.isFinite(level)) throw new Error(`组合净值非数：${day}`)
    const change = level - 1
    path.push({ day, change })
    if (level > peak) {
      peak = level
      peakDay = day
    }
    const dd = peak > 0 ? level / peak - 1 : 0
    // ≤1e-12 的更深幅度视为浮点噪声，不挪谷底日
    if (dd < drawdown - 1e-12) {
      drawdown = dd
      troughDay = day
      ddPeakDay = peakDay
      ddPeakNav = peak
    } else if (dd < drawdown) {
      // 仍收紧标量回撤，但不改峰谷日（避免虚假谷底）
      drawdown = dd
    }
  }

  const impact = path[path.length - 1]!.change
  if (![covered, unknown, cashW, impact, drawdown].every(Number.isFinite)) {
    throw new Error('回放结果含非数')
  }

  // 无实质回撤（含纯噪声 ≤1e-12）不返回 detail
  let drawdownDetail: DrawdownDetail | undefined
  if (drawdown < -1e-12) {
    const parts = coveredList
      .map(c => {
        const pPeak = c.byDay.get(ddPeakDay)
        const pTrough = c.byDay.get(troughDay)
        if (pPeak === undefined || pTrough === undefined) {
          throw new Error(`峰谷缺价：${keyOf(c.currency, c.symbol)} ${ddPeakDay}/${troughDay}`)
        }
        const contribution = (c.weight * (pTrough - pPeak)) / c.p0 / ddPeakNav
        if (!Number.isFinite(contribution)) {
          throw new Error(`回撤贡献非数：${keyOf(c.currency, c.symbol)}`)
        }
        return { key: keyOf(c.currency, c.symbol), contribution }
      })
      .sort(
        (a, b) =>
          a.contribution - b.contribution || a.key.localeCompare(b.key),
      )
    if (Math.abs(parts.reduce((sum,p)=>sum+p.contribution,0)-drawdown)>1e-8) throw Error('回撤贡献无法核对')
    drawdownDetail = { peak: ddPeakDay, trough: troughDay, parts }
  }

  return {
    covered,
    unknown,
    cash: cashW,
    impact,
    drawdown,
    path,
    rows,
    ...(drawdownDetail ? { drawdownDetail } : {}),
  }
}
