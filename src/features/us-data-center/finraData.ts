// FINRA 做空比例 / 暗池周度两个页签的数据：静态文件 public/data/finra-*.json 的类型、校验、读取与过期判断。
// 生成脚本：scripts/finra-short-volume.mjs、scripts/finra-ats-weekly.mjs（各自的工作流定时刷新）。
import { useEffect, useState } from 'react'
import { isAbortError, isMissingDataError, loadDataJson } from '../../utils/dataJson'
import type { QueryState } from './api'

export const SHORT_VOLUME_FILE = 'finra-short-volume.json'
export const ATS_WEEKLY_FILE = 'finra-ats-weekly.json'

export interface UniverseInfo {
  description: string
  counts: { total: number; sp500: number; ndx: number; library: number }
  covered: number
  missingToday?: number
}

export interface ShortVolumeRow {
  symbol: string
  name?: string
  /** 当天做空比例（%） */
  ratio: number
  avg5: number | null
  avg20: number | null
  /** 当天 − 20 日均值（百分点） */
  change: number | null
  shortVolume: number
  totalVolume: number
  days: number
  /** 与 dates 对齐的逐日比例 */
  history: (number | null)[]
}

export interface ShortVolumeData {
  asOf: string
  dates: string[]
  source: string
  sourceUrl: string
  fileUrl: string
  fetchedAt: string
  method: string
  universe: UniverseInfo
  rows: ShortVolumeRow[]
}

export interface AtsRow {
  symbol: string
  name?: string
  tier: string | null
  /** 该股最新可得一周的周一 */
  week: string
  atsShares: number
  atsTrades: number
  avgTradeSize: number | null
  totalVolume: number | null
  /** 暗池占全市场成交（%） */
  share: number | null
  prevWeek: string | null
  prevShare: number | null
  change: number | null
  /** 与 weeks 对齐的逐周占比 */
  history: (number | null)[]
}

export interface AtsWeeklyData {
  latestWeek: string
  weeks: string[]
  source: string
  sourceUrl: string
  volumeSource: string
  fetchedAt: string
  method: string
  universe: UniverseInfo
  rows: AtsRow[]
}

const fail = (): never => { throw new Error('数据格式异常') }
const record = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : fail())
const array = (value: unknown): unknown[] => (Array.isArray(value) ? value : fail())
const text = (value: unknown): string => (typeof value === 'string' ? value : fail())
const date = (value: unknown): string => (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : fail())
const nullableDate = (value: unknown): string | null => (value === null || value === undefined ? null : date(value))
const number = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : fail())
const nullableNumber = (value: unknown): number | null => (value === null || value === undefined ? null : number(value))
const optionalText = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined)

function parseUniverse(value: unknown): UniverseInfo {
  const data = record(value)
  const counts = record(data.counts)
  return {
    description: text(data.description),
    counts: { total: number(counts.total), sp500: number(counts.sp500), ndx: number(counts.ndx), library: number(counts.library) },
    covered: number(data.covered),
    missingToday: nullableNumber(data.missingToday) ?? undefined,
  }
}

export function parseShortVolume(value: unknown): ShortVolumeData {
  const data = record(value)
  const dates = array(data.dates).map(date)
  return {
    asOf: date(data.asOf), dates, source: text(data.sourceNote ?? data.source), sourceUrl: text(data.sourceUrl), fileUrl: text(data.fileUrl),
    fetchedAt: text(data.fetchedAt), method: text(data.method), universe: parseUniverse(data.universe),
    rows: array(data.rows).map(item => {
      const row = record(item)
      return {
        symbol: text(row.symbol), name: optionalText(row.name), ratio: number(row.ratio),
        avg5: nullableNumber(row.avg5), avg20: nullableNumber(row.avg20), change: nullableNumber(row.change),
        shortVolume: number(row.shortVolume), totalVolume: number(row.totalVolume), days: number(row.days),
        history: array(row.history).map(nullableNumber),
      }
    }),
  }
}

export function parseAtsWeekly(value: unknown): AtsWeeklyData {
  const data = record(value)
  return {
    latestWeek: date(data.latestWeek), weeks: array(data.weeks).map(date), source: text(data.sourceNote ?? data.source), sourceUrl: text(data.sourceUrl),
    volumeSource: text(data.volumeSource), fetchedAt: text(data.fetchedAt), method: text(data.method), universe: parseUniverse(data.universe),
    rows: array(data.rows).map(item => {
      const row = record(item)
      return {
        symbol: text(row.symbol), name: optionalText(row.name), tier: typeof row.tier === 'string' ? row.tier : null, week: date(row.week),
        atsShares: number(row.atsShares), atsTrades: number(row.atsTrades), avgTradeSize: nullableNumber(row.avgTradeSize),
        totalVolume: nullableNumber(row.totalVolume), share: nullableNumber(row.share), prevWeek: nullableDate(row.prevWeek),
        prevShare: nullableNumber(row.prevShare), change: nullableNumber(row.change),
        history: array(row.history).map(nullableNumber),
      }
    }),
  }
}

/** 读 public/data 下的静态文件；刷新按钮跳过会话缓存。文件缺失给读者一句白话。 */
export function useStaticData<T>(name: string, parse: (value: unknown) => T): { state: QueryState<T>; retry: () => void } {
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<QueryState<T>>({ status: 'loading' })
  useEffect(() => {
    const controller = new AbortController()
    setState({ status: 'loading' })
    loadDataJson(name, { signal: controller.signal, fresh: attempt > 0 })
      .then(payload => { if (!controller.signal.aborted) setState({ status: 'ready', data: parse(payload) }) })
      .catch((error: unknown) => {
        if (controller.signal.aborted || isAbortError(error)) return
        setState({ status: 'error', error: isMissingDataError(error) ? '数据文件尚未生成' : error instanceof Error ? error.message : '数据暂时不可用' })
      })
    return () => controller.abort()
  }, [name, parse, attempt])
  return { state, retry: () => setAttempt(value => value + 1) }
}

/** 纽约当天日期 YYYY-MM-DD */
export function nyToday(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

const addDays = (day: string, n: number): string => {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** from 之后（不含）到 to（含）的工作日数 */
export function weekdaysBetween(from: string, to: string): number {
  let n = 0
  for (let d = addDays(from, 1); d <= to; d = addDays(d, 1)) {
    const day = new Date(`${d}T00:00:00Z`).getUTCDay()
    if (day !== 0 && day !== 6) n++
  }
  return n
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}

/**
 * 做空比例过期：最新交易日之后已过了 3 个以上工作日（当天文件晚上才发布、偶遇一个休市日都还算正常）。
 * 返回落后的工作日数，未过期返回 null。
 */
export function shortVolumeLag(asOf: string, now = new Date()): number | null {
  const lag = weekdaysBetween(asOf, nyToday(now))
  return lag > 2 ? lag : null
}

/** 暗池周度过期：最新一周的周一距今超过 38 天（T1 正常落后 2–4 周，再留一周余量）。返回天数或 null */
export const ATS_STALE_DAYS = 38
export function atsLag(latestWeek: string, now = new Date()): number | null {
  const lag = daysBetween(latestWeek, nyToday(now))
  return lag > ATS_STALE_DAYS ? lag : null
}

export type ShortMode = 'ratio' | 'rise'
/** 做空榜单只列当天向 FINRA 报告成交至少 30 万股的股票，避免成交稀少时比例跳动 */
export const SHORT_MIN_VOLUME = 300_000
export const SHORT_TOP = 30

export function topShortRows(rows: ShortVolumeRow[], mode: ShortMode, limit = SHORT_TOP): ShortVolumeRow[] {
  const liquid = rows.filter(row => row.totalVolume >= SHORT_MIN_VOLUME)
  if (mode === 'ratio') return [...liquid].sort((a, b) => b.ratio - a.ratio || b.totalVolume - a.totalVolume).slice(0, limit)
  return liquid.filter(row => row.change !== null).sort((a, b) => (b.change ?? 0) - (a.change ?? 0) || b.totalVolume - a.totalVolume).slice(0, limit)
}

export type AtsMode = 'volume' | 'share' | 'rise'
export const ATS_TOP = 30

/**
 * 暗池榜单只比较同一周：取全文件最新一周（T1 股票）。T2 股票发布更晚，只在查询里出现。
 * 占比 / 升幅榜要求有全市场成交量做分母。
 */
export function topAtsRows(data: Pick<AtsWeeklyData, 'rows' | 'latestWeek'>, mode: AtsMode, limit = ATS_TOP): AtsRow[] {
  const sameWeek = data.rows.filter(row => row.week === data.latestWeek)
  if (mode === 'volume') return [...sameWeek].sort((a, b) => b.atsShares - a.atsShares).slice(0, limit)
  if (mode === 'share') return sameWeek.filter(row => row.share !== null).sort((a, b) => (b.share ?? 0) - (a.share ?? 0) || b.atsShares - a.atsShares).slice(0, limit)
  return sameWeek.filter(row => row.change !== null).sort((a, b) => (b.change ?? 0) - (a.change ?? 0) || b.atsShares - a.atsShares).slice(0, limit)
}

/** 代码或中文名查找：代码精确匹配优先，其次代码前缀，再其次名称包含 */
export function searchRows<T extends { symbol: string; name?: string }>(rows: T[], query: string, limit = 6): T[] {
  const q = query.trim().toUpperCase().replace(/[/-]/g, '.')
  if (!q) return []
  const exact = rows.filter(row => row.symbol === q)
  const prefix = rows.filter(row => row.symbol !== q && row.symbol.startsWith(q))
  const named = rows.filter(row => !row.symbol.startsWith(q) && row.name?.toUpperCase().includes(q))
  return [...exact, ...prefix, ...named].slice(0, limit)
}

export const formatPct = (value: number | null): string => (value === null ? '—' : `${value.toFixed(1)}%`)
export const formatPoints = (value: number | null): string => (value === null ? '—' : `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toFixed(1)}`)
/** 周一 → 「11-02 至 11-06」 */
export const weekRange = (monday: string): string => `${monday.slice(5)} 至 ${addDays(monday, 4).slice(5)}`
