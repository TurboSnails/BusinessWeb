// 「全市场看跌 / 看涨比」页的数据：静态长历史 public/data/cboe-putcall-daily.json（scripts/cboe-putcall-daily.mjs 生成）
// 与页面接口 usdc-putcall 的最近几周合并，外加区间切片、10 日均线、历史分位、坐标刻度与 CSV 导出。
import type { PricePoint, PutCallRow } from './types'

export type PcSeries = 'total' | 'equity' | 'index'
export const PC_SERIES: PcSeries[] = ['total', 'equity', 'index']
export const PC_SERIES_LABEL: Record<PcSeries, string> = { total: '总量', equity: '股票期权', index: '指数期权' }

/** 一天的读数来自哪里：静态文件里的哪一段来源，或页面接口现取（live） */
export type PcSource = 'pcratioarchive' | 'pcarchive-2003' | 'pc-2006' | 'daily-page' | 'live'
export const PC_SOURCE_LABEL: Record<PcSource, string> = {
  pcratioarchive: 'Cboe 早期存档',
  'pcarchive-2003': 'Cboe 2003–2012 存档',
  'pc-2006': 'Cboe 旧下载表',
  'daily-page': 'Cboe 每日统计页（已存档）',
  live: 'Cboe 每日统计页（本次现取）',
}

export interface PcVolume { put: number; call: number }
export interface PcPoint {
  date: string
  total: number | null
  equity: number | null
  index: number | null
  vol: Partial<Record<PcSeries, PcVolume>>
  source: PcSource
}

export interface PcSegment { source: PcSource; from: string; to: string; label: string; url: string | null }
export interface PcHistory {
  asOf: string | null
  points: PcPoint[]
  missing: string[]
  segments: PcSegment[]
  sourceNote: string
}

const SOURCES = new Set<PcSource>(['pcratioarchive', 'pcarchive-2003', 'pc-2006', 'daily-page'])
const ISO = /^\d{4}-\d{2}-\d{2}$/
const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null)
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** 解析静态长历史；结构不对时抛错（面板会退回只用接口数据） */
export function parsePcHistory(value: unknown): PcHistory {
  if (!isRecord(value) || !Array.isArray(value.rows)) throw new Error('看跌看涨比历史文件格式异常')
  const segments: PcSegment[] = (Array.isArray(value.segments) ? value.segments : []).flatMap(item => {
    if (!isRecord(item) || !SOURCES.has(item.source as PcSource) || typeof item.from !== 'string' || typeof item.to !== 'string') return []
    return [{ source: item.source as PcSource, from: item.from, to: item.to, label: typeof item.label === 'string' ? item.label : PC_SOURCE_LABEL[item.source as PcSource], url: typeof item.url === 'string' ? item.url : null }]
  })
  // 段按日期先后排列且互不重叠，逐行顺序扫描即可定来源
  let seg = 0
  const points: PcPoint[] = []
  for (const raw of value.rows) {
    if (!Array.isArray(raw) || typeof raw[0] !== 'string' || !ISO.test(raw[0])) continue
    const date = raw[0]
    while (seg < segments.length - 1 && date > segments[seg]!.to) seg++
    const vol: PcPoint['vol'] = {}
    PC_SERIES.forEach((key, k) => {
      const put = num(raw[4 + 2 * k]), call = num(raw[5 + 2 * k])
      if (put !== null && call !== null) vol[key] = { put, call }
    })
    points.push({
      date, total: num(raw[1]), equity: num(raw[2]), index: num(raw[3]), vol,
      source: segments[seg] && date >= segments[seg]!.from && date <= segments[seg]!.to ? segments[seg]!.source : 'daily-page',
    })
  }
  if (!points.length) throw new Error('看跌看涨比历史文件没有数据')
  const missing = (Array.isArray(value.missing) ? value.missing : []).filter((d): d is string => typeof d === 'string' && ISO.test(d))
  return {
    asOf: typeof value.asOf === 'string' ? value.asOf : points.at(-1)!.date,
    points, missing, segments,
    sourceNote: typeof value.sourceNote === 'string' ? value.sourceNote : '',
  }
}

export function pointFromLive(row: PutCallRow): PcPoint {
  return {
    date: row.date, total: row.total.ratio, equity: row.equity.ratio, index: row.index.ratio,
    vol: {
      total: { put: row.total.putVolume, call: row.total.callVolume },
      equity: { put: row.equity.putVolume, call: row.equity.callVolume },
      index: { put: row.index.putVolume, call: row.index.callVolume },
    },
    source: 'live',
  }
}

/** 合并：同一天以接口现取的为准（live 覆盖静态文件），按日期升序 */
export function mergePoints(history: PcPoint[], live: PcPoint[]): PcPoint[] {
  const byDate = new Map(history.map(point => [point.date, point]))
  for (const point of live) byDate.set(point.date, point)
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date))
}

// ---------------------------------------------------------------- 区间

export type PcRange = '1m' | '3m' | '1y' | '5y' | 'all'
export const PC_RANGES: { id: PcRange; label: string; months: number | null }[] = [
  { id: '1m', label: '1 个月', months: 1 },
  { id: '3m', label: '3 个月', months: 3 },
  { id: '1y', label: '1 年', months: 12 },
  { id: '5y', label: '5 年', months: 60 },
  { id: 'all', label: '全部', months: null },
]

export function shiftMonths(date: string, months: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  const day = d.getUTCDate()
  d.setUTCDate(1)
  d.setUTCMonth(d.getUTCMonth() + months)
  d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()))
  return d.toISOString().slice(0, 10)
}

/** 区间起点（不含）：最后一天往前推 N 个月；全部为 null */
export function rangeStart(points: { date: string }[], range: PcRange): string | null {
  const months = PC_RANGES.find(item => item.id === range)?.months ?? null
  const last = points.at(-1)?.date
  return months === null || !last ? null : shiftMonths(last, -months)
}

export function sliceRange<T extends { date: string }>(points: T[], range: PcRange): T[] {
  const start = rangeStart(points, range)
  return start === null ? points : points.filter(point => point.date > start)
}

// ---------------------------------------------------------------- 均线 / 分位 / 日变化

/** n 日均线（按交易日）：窗口内 n 个值都在才给数，否则 null */
export function movingAverage(points: PcPoint[], key: PcSeries, n = 10): (number | null)[] {
  const out: (number | null)[] = []
  let sum = 0
  let valid = 0
  for (let i = 0; i < points.length; i++) {
    const v = points[i]![key]
    if (v !== null) { sum += v; valid++ }
    if (i >= n) {
      const old = points[i - n]![key]
      if (old !== null) { sum -= old; valid-- }
    }
    out.push(i >= n - 1 && valid === n ? Math.round((sum / n) * 1000) / 1000 : null)
  }
  return out
}

/**
 * 历史分位：最后一天的值在「最后一天往前 years 年」内处在第几百分位（0–100）。
 * 用中位秩：(比它低的天数 + 一半的同值天数) ÷ 有效天数；比值只有两位小数，同值很常见。
 * 有效天数少于 minDays 时返回 null（区间太短，分位没意义）。
 */
export function percentileRank(points: PcPoint[], key: PcSeries, years: number, minDays = 120): { pct: number; value: number; days: number; from: string } | null {
  const last = points.at(-1)
  const value = last?.[key]
  if (!last || value === null || value === undefined) return null
  const from = shiftMonths(last.date, -12 * years)
  const values = points.filter(point => point.date > from && point[key] !== null).map(point => point[key] as number)
  if (values.length < minDays) return null
  let lower = 0, equal = 0
  for (const v of values) { if (v < value) lower++; else if (v === value) equal++ }
  return { pct: Math.round(((lower + equal / 2) / values.length) * 100), value, days: values.length, from }
}

/** 一句白话：只描述相对位置，不给买卖建议；80 / 20 分位以外才说「偏多」 */
export function percentileSentence(label: string, rank: { pct: number } | null, windowLabel = '近一年'): string {
  if (!rank) return `${label}比值的${windowLabel}历史不足，暂不计算分位。`
  const where = rank.pct >= 80 ? '看跌成交相对偏多' : rank.pct <= 20 ? '看涨成交相对偏多' : '处在这段时间的中间区间'
  return `${label}比值处在${windowLabel} ${rank.pct}% 分位，${where}。`
}

/** 与上一个交易日（序列里的前一行）相比的变化；任一缺值为 null */
export function dayChange(points: PcPoint[], index: number, key: PcSeries): number | null {
  if (index <= 0) return null
  const now = points[index]![key], prev = points[index - 1]![key]
  return now === null || prev === null ? null : Math.round((now - prev) * 100) / 100
}

// ---------------------------------------------------------------- SPY

/** public/data/portfolio-prices/SPY.json → 收盘价（拆股调整后、不含分红，与接口的 SPY 收盘同口径） */
export function parseSpyFile(value: unknown): PricePoint[] {
  if (!isRecord(value) || !Array.isArray(value.dates) || !Array.isArray(value.close)) throw new Error('SPY 价格文件格式异常')
  const closes = value.close as unknown[]
  return (value.dates as unknown[]).flatMap((date, i) => {
    const close = num(closes[i])
    return typeof date === 'string' && ISO.test(date) && close !== null && close > 0 ? [{ date, close }] : []
  })
}

/** 静态 SPY 与接口近 3 个月 SPY 合并（同一天接口为准） */
export function spyMap(staticSpy: PricePoint[], liveSpy: PricePoint[]): Map<string, number> {
  const map = new Map(staticSpy.map(point => [point.date, point.close]))
  for (const point of liveSpy) map.set(point.date, point.close)
  return map
}

// ---------------------------------------------------------------- 横轴刻度

/**
 * 横轴刻度（按序号定位）：跨度 ≥ 2 年用整年（每 1 / 2 / 5 年一格），否则用月初（每 1 / 2 / 3 个月一格），
 * 一个月以内用每周第一个交易日。maxTicks 控制最多几个。
 */
export function timeTicks(dates: string[], maxTicks = 6): { index: number; label: string }[] {
  if (dates.length < 2) return []
  const span = (Date.parse(dates.at(-1)!) - Date.parse(dates[0]!)) / 86_400_000
  const out: { index: number; label: string }[] = []
  if (span >= 730) {
    const years = span / 365.25
    const step = [1, 2, 5, 10].find(k => years / k <= maxTicks) ?? 10
    for (let i = 1; i < dates.length; i++) {
      const y = Number(dates[i]!.slice(0, 4))
      if (dates[i]!.slice(0, 4) !== dates[i - 1]!.slice(0, 4) && y % step === 0) out.push({ index: i, label: String(y) })
    }
    return out
  }
  if (span >= 45) {
    const months = span / 30.4
    const step = [1, 2, 3, 6].find(k => months / k <= maxTicks) ?? 6
    for (let i = 1; i < dates.length; i++) {
      if (dates[i]!.slice(0, 7) === dates[i - 1]!.slice(0, 7)) continue
      const m = Number(dates[i]!.slice(5, 7))
      if ((m - 1) % step !== 0) continue
      out.push({ index: i, label: m === 1 ? dates[i]!.slice(0, 4) : `${m} 月` })
    }
    return out
  }
  // 一个月以内：每周第一个交易日（与上一行隔了周末或假日）
  for (let i = 1; i < dates.length; i++) {
    const gap = (Date.parse(dates[i]!) - Date.parse(dates[i - 1]!)) / 86_400_000
    const wd = new Date(`${dates[i]}T00:00:00Z`).getUTCDay()
    if (gap > 1 && wd <= 2) out.push({ index: i, label: `${Number(dates[i]!.slice(5, 7))}-${dates[i]!.slice(8, 10)}` })
  }
  while (out.length > maxTicks) out.splice(1, 1)
  return out
}

/** 左轴刻度：0.05 / 0.1 / 0.2 / 0.25 / 0.5 步长里选 3–6 个 */
export function ratioTicks(lo: number, hi: number): number[] {
  for (const step of [0.05, 0.1, 0.2, 0.25, 0.5, 1]) {
    const first = Math.ceil(lo / step - 1e-9) * step
    const ticks: number[] = []
    for (let v = first; v <= hi + 1e-9; v += step) ticks.push(Math.round(v * 100) / 100)
    if (ticks.length <= 6) return ticks.length >= 2 ? ticks : [Math.round(lo * 100) / 100, Math.round(hi * 100) / 100]
  }
  return [lo, hi]
}

// ---------------------------------------------------------------- CSV

const csvCell = (value: number | string | null | undefined): string => (value === null || value === undefined ? '' : String(value))

/** 所选区间的逐日数值 CSV（带 UTF-8 BOM，Excel 直接打开不乱码） */
export function toCsv(points: PcPoint[], spy: Map<string, number>): string {
  const head = ['日期', '总量比', '股票期权比', '指数期权比', '总量看跌张数', '总量看涨张数', '股票看跌张数', '股票看涨张数', '指数看跌张数', '指数看涨张数', 'SPY收盘', '来源']
  const lines = points.map(p => [
    p.date, p.total, p.equity, p.index,
    p.vol.total?.put, p.vol.total?.call, p.vol.equity?.put, p.vol.equity?.call, p.vol.index?.put, p.vol.index?.call,
    spy.has(p.date) ? Math.round(spy.get(p.date)! * 100) / 100 : null, PC_SOURCE_LABEL[p.source],
  ].map(csvCell).join(','))
  return `﻿${[head.join(','), ...lines].join('\r\n')}\r\n`
}
