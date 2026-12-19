// 叠加比较的对齐、基准与坐标（design 第 4.3 节）。纯函数；开关默认关（sources.ts），代码与测试先做好。
// - 对齐键：日线按各自交易所当地日期，周线按 ISO 年周，月线按 YYYY-MM；分钟周期只允许同一市场，按时间戳对齐。
// - 时间轴以主标的为准：比较标的在主标的没有 K 线的日期上的点丢弃；比较标的休市处不前向填充。
// - 基准：主标的为可见区间第一根收盘；比较标的为「≤ 主标的可见区间第一天」的最近一个交易日收盘，
//   在那之前没有数据时从它第一根开始并标「上市晚于区间起点」。

import type { KBar } from './indicators/types'
import type { ChartMarket } from './sources'

export type AlignUnit = 'intraday' | 'day' | 'week' | 'month'

export const CROSS_MARKET_INTRADAY_NOTE = '分时不能跨市场比较'
export const LOG_DISABLED_NOTE = '叠加比较时用百分比坐标，对数不可用'
export const LATE_LISTING_NOTE = '上市晚于区间起点'
export const COMPARE_FAILED_NOTE = '暂不可用'

const fmtCache = new Map<string, Intl.DateTimeFormat>()
function localDate(tSec: number, timezone: string): string {
  let f = fmtCache.get(timezone)
  if (!f) {
    try {
      f = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' })
    } catch {
      f = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' })
    }
    fmtCache.set(timezone, f)
  }
  return f.format(new Date(tSec * 1000))
}

function isoWeek(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  const day = dt.getUTCDay() || 7
  dt.setUTCDate(dt.getUTCDate() + 4 - day) // 本周四所在年份即 ISO 年
  const year = dt.getUTCFullYear()
  const week = Math.ceil(((dt.getTime() - Date.UTC(year, 0, 1)) / 86400000 + 1) / 7)
  return `${year}-W${String(week).padStart(2, '0')}`
}

/** 对齐键；同一单位内按字符串比较即时间先后（分钟周期补零到 12 位） */
export function alignKey(tSec: number, timezone: string, unit: AlignUnit): string {
  if (unit === 'intraday') return String(Math.floor(tSec)).padStart(12, '0')
  const date = localDate(tSec, timezone)
  if (unit === 'day') return date
  if (unit === 'week') return isoWeek(date)
  return date.slice(0, 7)
}

export interface AlignedCompare {
  /** 与主标的 K 线等长：该处比较标的的收盘；休市（该键没有 K 线）为 null，不前向填充 */
  closes: (number | null)[]
  /** 每个主标的下标上，比较标的最近一个有值的收盘与时间（休市时读数栏显示它） */
  lastSeen: ({ close: number; t: number } | null)[]
  /** 比较标的自己的对齐键（升序），求基准用 */
  keys: string[]
  raw: readonly KBar[]
}

export function alignCompare(
  main: readonly KBar[],
  mainTz: string,
  cmp: readonly KBar[],
  cmpTz: string,
  unit: AlignUnit,
): AlignedCompare {
  const keys = cmp.map(b => alignKey(b.t, cmpTz, unit))
  const byKey = new Map<string, number>()
  keys.forEach((k, i) => byKey.set(k, i)) // 同一键多根（周、月）取最后一根
  const closes: (number | null)[] = []
  const lastSeen: ({ close: number; t: number } | null)[] = []
  let j = -1
  for (const b of main) {
    const key = alignKey(b.t, mainTz, unit)
    const hit = byKey.get(key)
    closes.push(hit == null ? null : cmp[hit].c)
    while (j + 1 < keys.length && keys[j + 1] <= key) j++
    lastSeen.push(j >= 0 ? { close: cmp[j].c, t: cmp[j].t } : null)
  }
  return { closes, lastSeen, keys, raw: cmp }
}

/**
 * 比较标的的基准：对齐键 ≤ 主标的可见区间第一天的最近一个交易日收盘；
 * 在那之前没有数据时用它的第一根，并标 late（上市晚于区间起点）。
 */
export function compareBase(aligned: AlignedCompare, firstVisibleKey: string): { base: number; late: boolean } | null {
  if (!aligned.raw.length) return null
  let ans = -1
  let lo = 0, hi = aligned.keys.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (aligned.keys[mid] <= firstVisibleKey) { ans = mid; lo = mid + 1 } else hi = mid - 1
  }
  if (ans < 0) return { base: aligned.raw[0].c, late: true }
  return { base: aligned.raw[ans].c, late: false }
}

/** 相对基准的涨跌幅 close / base − 1 */
export function toPercent(values: readonly (number | null)[], base: number): (number | null)[] {
  if (!(base > 0)) return values.map(() => null)
  return values.map(v => (v == null ? null : v / base - 1))
}

/** 比较是否可用：分钟周期只允许同一市场 */
export function compareGuard(
  intraday: boolean,
  mainMarket: ChartMarket,
  cmpMarkets: readonly ChartMarket[],
): { ok: true } | { ok: false; reason: string } {
  if (intraday && cmpMarkets.some(m => m !== mainMarket)) return { ok: false, reason: CROSS_MARKET_INTRADAY_NOTE }
  return { ok: true }
}

/** 主标的周期 → 对齐单位 */
export function alignUnitOf(tf: string): AlignUnit {
  if (tf === '1d') return 'day'
  if (tf === '1w') return 'week'
  if (tf === '1mo') return 'month'
  return 'intraday'
}
