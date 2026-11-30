// 美股数据页的两份收盘后静态扫描：public/data/us-volume-surge.json、public/data/us-options-activity.json。
// 由 scripts/us-volume-surge.mjs、scripts/us-options-activity.mjs 生成（.github/workflows/us-activity-scan.yml 每个交易日收盘后跑）。
// 与其余页签不同，这两份不走 /api/grid-market 实时接口，而是读站内静态文件。
import { useEffect, useState } from 'react'
import { latestReadySession, tradingDaysBetween } from '../../../scripts/lib/trading-calendar.mjs'
import { isAbortError, isMissingDataError, loadDataJson } from '../../utils/dataJson'
import type { QueryState } from './api'

export const VOLUME_SURGE_FILE = 'us-volume-surge.json'
export const OPTIONS_ACTIVITY_FILE = 'us-options-activity.json'
/** 与数据新鲜度巡检 THRESHOLDS.dailyQuote 一致：落后超过 3 个美股交易日算过期 */
export const STALE_TRADING_DAYS = 3

export interface SurgeRow {
  symbol: string
  name: string
  market: string | null
  code: string | null
  close: number
  change1d: number | null
  change5d: number | null
  volume: number
  avgVolume20: number
  volumeRatio: number | null
  marketCap: number | null
}

export type SurgeList = 'volume' | 'move1d' | 'move5d'

export interface VolumeSurgeData {
  asOf: string
  generatedAt: string
  source: string
  thresholds: { volumeRatio: number; move1d: number; move5d: number; minPrice: number; minVolume: number; avgWindow: number; limit: number }
  universe: { spx: number; ndx: number; library: number; screener: number; total: number; scanned: number }
  lists: Record<SurgeList, SurgeRow[]>
  issues: string[]
}

export interface OptionContract {
  symbol: string
  contract: string
  type: 'call' | 'put'
  strike: number
  expiry: string
  volume: number
  openInterest: number
  volOi: number | null
  lastPrice: number | null
  premium: number
  iv: number | null
}

export interface OptionTicker {
  symbol: string
  name: string
  market: string | null
  code: string | null
  close: number | null
  changePct: number | null
  callVolume: number
  putVolume: number
  putCallRatio: number | null
  openInterest: number
  volOi: number | null
  premium: number
  unusualCount: number
  unusualVolume: number
  topContract: OptionContract | null
}

export interface OptionsActivityData {
  asOf: string
  generatedAt: string
  source: string
  thresholds: { volOiMultiple: number; minContractVolume: number; windowDays: number; maxExpirations: number }
  universe: { sp100: number; sp100AsOf: string; ndx: number; ndxAsOf: string; total: number; covered: number }
  byUnusual: OptionTicker[]
  byPremium: OptionTicker[]
  contracts: OptionContract[]
  totals: { callVolume: number; putVolume: number; putCallRatio: number | null; unusualContracts: number }
  issues: string[]
}

// ---------------------------------------------------------------- 解析（结构不符时抛错，面板显示「数据文件格式异常」）

const bad = (): never => { throw new Error('数据格式异常') }
const record = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : bad())
const array = (v: unknown): unknown[] => (Array.isArray(v) ? v : bad())
const text = (v: unknown): string => (typeof v === 'string' ? v : bad())
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : bad())
const numOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : num(v))
const textOrNull = (v: unknown): string | null => (v === null || v === undefined ? null : text(v))
const isoDate = (v: unknown): string => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : bad())
const issues = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
const numbers = <K extends string>(v: unknown, keys: readonly K[]): Record<K, number> => {
  const r = record(v)
  return Object.fromEntries(keys.map(k => [k, num(r[k])])) as Record<K, number>
}

function surgeRow(v: unknown): SurgeRow {
  const r = record(v)
  return {
    symbol: text(r.symbol), name: text(r.name), market: textOrNull(r.market), code: textOrNull(r.code),
    close: num(r.close), change1d: numOrNull(r.change1d), change5d: numOrNull(r.change5d),
    volume: num(r.volume), avgVolume20: num(r.avgVolume20), volumeRatio: numOrNull(r.volumeRatio), marketCap: numOrNull(r.marketCap),
  }
}

export function parseVolumeSurge(value: unknown): VolumeSurgeData {
  const d = record(value)
  const lists = record(d.lists)
  return {
    asOf: isoDate(d.asOf), generatedAt: text(d.generatedAt), source: text(d.sourceNote ?? d.source),
    thresholds: numbers(d.thresholds, ['volumeRatio', 'move1d', 'move5d', 'minPrice', 'minVolume', 'avgWindow', 'limit'] as const),
    universe: numbers(d.universe, ['spx', 'ndx', 'library', 'screener', 'total', 'scanned'] as const),
    lists: { volume: array(lists.volume).map(surgeRow), move1d: array(lists.move1d).map(surgeRow), move5d: array(lists.move5d).map(surgeRow) },
    issues: issues(d.issues),
  }
}

function contract(v: unknown): OptionContract {
  const r = record(v)
  const type = r.type === 'call' || r.type === 'put' ? r.type : bad()
  return {
    symbol: text(r.symbol), contract: text(r.contract), type, strike: num(r.strike), expiry: isoDate(r.expiry),
    volume: num(r.volume), openInterest: num(r.openInterest), volOi: numOrNull(r.volOi), lastPrice: numOrNull(r.lastPrice),
    premium: num(r.premium), iv: numOrNull(r.iv),
  }
}

function ticker(v: unknown): OptionTicker {
  const r = record(v)
  return {
    symbol: text(r.symbol), name: text(r.name), market: textOrNull(r.market), code: textOrNull(r.code),
    close: numOrNull(r.close), changePct: numOrNull(r.changePct),
    callVolume: num(r.callVolume), putVolume: num(r.putVolume), putCallRatio: numOrNull(r.putCallRatio),
    openInterest: num(r.openInterest), volOi: numOrNull(r.volOi), premium: num(r.premium),
    unusualCount: num(r.unusualCount), unusualVolume: num(r.unusualVolume),
    topContract: r.topContract === null || r.topContract === undefined ? null : contract(r.topContract),
  }
}

export function parseOptionsActivity(value: unknown): OptionsActivityData {
  const d = record(value)
  const u = record(d.universe)
  const t = record(d.totals)
  return {
    asOf: isoDate(d.asOf), generatedAt: text(d.generatedAt), source: text(d.sourceNote ?? d.source),
    thresholds: numbers(d.thresholds, ['volOiMultiple', 'minContractVolume', 'windowDays', 'maxExpirations'] as const),
    universe: { sp100: num(u.sp100), sp100AsOf: text(u.sp100AsOf), ndx: num(u.ndx), ndxAsOf: text(u.ndxAsOf), total: num(u.total), covered: num(u.covered) },
    byUnusual: array(d.byUnusual).map(ticker), byPremium: array(d.byPremium).map(ticker), contracts: array(d.contracts).map(contract),
    totals: { callVolume: num(t.callVolume), putVolume: num(t.putVolume), putCallRatio: numOrNull(t.putCallRatio), unusualContracts: num(t.unusualContracts) },
    issues: issues(d.issues),
  }
}

// ---------------------------------------------------------------- 读取与过期判断

/** 读站内静态扫描文件；刷新按钮跳过会话缓存（仍按 ETag 确认） */
export function useScanFile<T>(name: string, parse: (value: unknown) => T): { state: QueryState<T>; retry: () => void } {
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<QueryState<T>>({ status: 'loading' })
  useEffect(() => {
    const controller = new AbortController()
    setState({ status: 'loading' })
    loadDataJson(name, { signal: controller.signal, fresh: attempt > 0 })
      .then(payload => { if (!controller.signal.aborted) setState({ status: 'ready', data: parse(payload) }) })
      .catch((error: unknown) => {
        if (controller.signal.aborted || isAbortError(error)) return
        const message = isMissingDataError(error) ? '数据文件尚未生成' : error instanceof Error ? error.message : '数据暂时不可用'
        setState({ status: 'error', error: message })
      })
    return () => controller.abort()
  }, [name, parse, attempt])
  return { state, retry: () => setAttempt(value => value + 1) }
}

export interface Staleness { expected: string; lag: number; stale: boolean }

/** asOf 与「截至现在应已收盘落地的最近美股交易日」相差几个交易日 */
export function scanStaleness(asOf: string, now = new Date()): Staleness {
  const expected = latestReadySession('us', now)
  const lag = asOf >= expected ? 0 : tradingDaysBetween('us', asOf, expected)
  return { expected, lag, stale: lag > STALE_TRADING_DAYS }
}

// ---------------------------------------------------------------- 展示小工具

/** 在公司库里 → 站内公司页；否则 → 个股查询 */
export function companyLink(row: { symbol: string; market: string | null; code: string | null }): { to: string; inLibrary: boolean } {
  if (row.market) return { to: `/research-notes/${row.market}/${encodeURIComponent(row.code ?? row.symbol)}`, inLibrary: true }
  return { to: `/research-notes?tab=lookup&s=${encodeURIComponent(row.symbol)}`, inLibrary: false }
}

const compact = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 })
export const formatUsd = (value: number): string => value >= 100_000_000
  ? `${compact.format(value / 100_000_000)} 亿美元`
  : value >= 10_000 ? `${compact.format(value / 10_000)} 万美元` : `${compact.format(value)} 美元`
export const formatRatio = (value: number | null, digits = 2): string => (value === null ? '—' : value.toFixed(digits))
export const changeTone = (value: number | null): 'up' | 'down' | 'flat' => (value === null || value === 0 ? 'flat' : value > 0 ? 'up' : 'down')
