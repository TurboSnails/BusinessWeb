// 美股新闻、全球快讯（7×24）、存储芯片价格三个面板的数据解析与读取。
// - 美股新闻、存储芯片价格读站内静态文件（public/data，由 GitHub 工作流刷新），GitHub Pages 与 Vercel 表现一致；
// - 全球快讯直接请求东方财富 7×24 快讯接口（返回 Access-Control-Allow-Origin: *），不经过本站 API，Pages 上同样可用。
import { useCallback, useEffect, useState } from 'react'
import { loadDataJson } from '../../utils/dataJson'
import type { QueryState } from './api'
import { errorText } from '../../utils/errorText'

const record = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('数据格式异常')
  return value as Record<string, unknown>
}
const array = (value: unknown): unknown[] => {
  if (!Array.isArray(value)) throw new Error('数据格式异常')
  return value
}
const text = (value: unknown): string => {
  if (typeof value !== 'string') throw new Error('数据格式异常')
  return value
}
const optionalText = (value: unknown): string | null => typeof value === 'string' && value ? value : null
const finite = (value: unknown): number | null => typeof value === 'number' && Number.isFinite(value) ? value : null
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

// ---------------------------------------------------------------- 美股新闻

export interface UsNewsItem {
  id: string
  title: string
  url: string
  publisher: string | null
  time: string
  tickers: string[]
}

export interface UsNewsData {
  fetchedAt: string
  source: string
  sourceUrl: string
  searchFailed: string[]
  items: UsNewsItem[]
}

const safeLink = (value: unknown): string | null => {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null
  } catch { return null }
}

export function parseUsNews(value: unknown): UsNewsData {
  const data = record(value)
  const items: UsNewsItem[] = []
  for (const raw of array(data.items)) {
    const row = record(raw)
    const url = safeLink(row.url)
    const time = text(row.time)
    if (!url || !Number.isFinite(Date.parse(time))) continue
    items.push({
      id: text(row.id), title: text(row.title), url, publisher: optionalText(row.publisher), time,
      tickers: Array.isArray(row.tickers) ? row.tickers.filter((item): item is string => typeof item === 'string') : [],
    })
  }
  // 抓取情况接入统一外壳后叫 fetchStatus（顶层 status 是外壳的 complete / partial）；来源说明叫 sourceNote
  const fetchStatus = data.fetchStatus ?? data.status
  const status = fetchStatus && typeof fetchStatus === 'object' ? fetchStatus as Record<string, unknown> : {}
  return {
    fetchedAt: text(data.fetchedAt), source: text(data.sourceNote ?? data.source), sourceUrl: safeLink(data.sourceUrl) ?? 'https://finance.yahoo.com/',
    searchFailed: Array.isArray(status.searchFailed) ? status.searchFailed.filter((item): item is string => typeof item === 'string') : [],
    items,
  }
}

/** 可以跳到站内个股查询的代码：排除指数（^）、外汇 / 期货（=）、未上市（.PVT） */
export const isLinkableTicker = (ticker: string): boolean => /^[A-Z][A-Z0-9.-]{0,9}$/.test(ticker) && !ticker.endsWith('.PVT')

/** 出现最多的代码，用作筛选按钮；指数与 ETF 也算 */
export function topTickers(items: UsNewsItem[], limit = 10): string[] {
  const counts = new Map<string, number>()
  for (const item of items) for (const ticker of item.tickers) counts.set(ticker, (counts.get(ticker) ?? 0) + 1)
  return [...counts.entries()].filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).slice(0, limit).map(([ticker]) => ticker)
}

/** 指数代码给中文名，便于筛选按钮阅读 */
export const TICKER_LABELS: Record<string, string> = { '^GSPC': '标普 500', '^IXIC': '纳斯达克', '^DJI': '道琼斯', '^RUT': '罗素 2000', '^VIX': 'VIX' }
export const tickerLabel = (ticker: string): string => TICKER_LABELS[ticker] ?? ticker

// ---------------------------------------------------------------- 全球快讯（东方财富 7×24）

export interface FlashItem {
  id: string
  title: string
  /** 正文（已去掉开头重复的【标题】）；与标题相同时为空 */
  body: string
  /** 北京时间 YYYY-MM-DD HH:mm:ss */
  time: string
  important: boolean
  url: string
}

export const FLASH_SOURCE_URL = 'https://kuaixun.eastmoney.com/'
/** fastColumn=102：7×24 全球直播（全部快讯）；titleColor 非 0 为源站标红的重要快讯 */
export function flashUrl(pageSize = 50, now = Date.now()): string {
  const query = new URLSearchParams({ client: 'web', biz: 'web_724', fastColumn: '102', sortEnd: '', pageSize: String(pageSize), req_trace: String(now) })
  return `https://np-listapi.eastmoney.com/comm/web/getFastNewsList?${query}`
}

export function parseFlash(value: unknown): FlashItem[] {
  const data = record(value)
  if (String(data.code) !== '1') throw new Error(`快讯接口返回错误：${typeof data.message === 'string' ? data.message : data.code}`)
  const list = array(record(data.data).fastNewsList)
  const out: FlashItem[] = []
  for (const raw of list) {
    const row = record(raw)
    const id = typeof row.code === 'string' ? row.code : null
    const time = typeof row.showTime === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(row.showTime) ? row.showTime : null
    const title = typeof row.title === 'string' ? row.title.trim() : ''
    if (!id || !time || !title) continue
    let body = typeof row.summary === 'string' ? row.summary.trim() : ''
    const bracket = body.match(/^【([^】]*)】/)
    if (bracket && (bracket[1] === title || title.includes(bracket[1]) || bracket[1].includes(title))) body = body.slice(bracket[0].length).trim()
    if (body === title) body = ''
    out.push({
      id, title, body, time,
      important: Number(row.titleColor) > 0,
      url: /^\d+$/.test(id) ? `https://finance.eastmoney.com/a/${id}.html` : FLASH_SOURCE_URL,
    })
  }
  return out
}

// ---------------------------------------------------------------- 存储芯片价格

export interface MemoryGroup {
  id: string
  label: string
  note: string
  cadence: 'daily' | 'weekly'
  date: string
  time: string | null
  rangeLabel: string
}

export interface MemoryItem {
  id: string
  group: string
  name: string
  latest: { date: string; avg: number; high: number | null; low: number | null; change: number | null }
  history: [string, number][]
}

export interface MemoryData {
  fetchedAt: string
  source: string
  sourceUrl: string
  unit: string
  groups: MemoryGroup[]
  items: MemoryItem[]
}

export function parseMemory(value: unknown): MemoryData {
  const data = record(value)
  const groups = array(data.groups).map(raw => {
    const row = record(raw)
    const date = text(row.date)
    if (!ISO_DATE.test(date)) throw new Error('数据格式异常')
    return {
      id: text(row.id), label: text(row.label), note: typeof row.note === 'string' ? row.note : '',
      cadence: row.cadence === 'daily' ? 'daily' as const : 'weekly' as const, date, time: optionalText(row.time),
      rangeLabel: typeof row.rangeLabel === 'string' ? row.rangeLabel : '高 / 低',
    }
  })
  const items: MemoryItem[] = []
  for (const raw of array(data.items)) {
    const row = record(raw)
    const latest = record(row.latest)
    const avg = finite(latest.avg)
    const history = array(row.history).flatMap(point => Array.isArray(point) && typeof point[0] === 'string' && ISO_DATE.test(point[0]) && finite(point[1]) !== null
      ? [[point[0], point[1] as number] as [string, number]] : [])
    if (avg === null || !history.length) continue
    items.push({
      id: text(row.id), group: text(row.group), name: text(row.name),
      latest: { date: text(latest.date), avg, high: finite(latest.high), low: finite(latest.low), change: finite(latest.change) },
      history,
    })
  }
  return { fetchedAt: text(data.fetchedAt), source: text(data.sourceNote ?? data.source), sourceUrl: safeLink(data.sourceUrl) ?? 'https://www.dramexchange.com/', unit: typeof data.unit === 'string' ? data.unit : 'USD', groups, items }
}

export type ChangeWindow = 'd1' | 'w1' | 'm1'
/**
 * 区间涨跌的基准点：最新观测日往前至少 min 天的最近一个观测，且不能早于 max 天（太旧就不算，显示「—」）。
 * 1 日允许跨周末 / 短假期（最多 4 天）；按周更新的品项通常没有 1 日涨跌。
 */
export const CHANGE_WINDOWS: Record<ChangeWindow, { label: string; min: number; max: number }> = {
  d1: { label: '1 日', min: 1, max: 4 },
  w1: { label: '1 周', min: 7, max: 14 },
  m1: { label: '1 月', min: 28, max: 45 },
}

const dayNumber = (date: string): number => Date.parse(`${date}T00:00:00Z`) / 86_400_000

export function periodChange(history: [string, number][], window: ChangeWindow): { pct: number | null; base: string | null } {
  const last = history.at(-1)
  if (!last) return { pct: null, base: null }
  const { min, max } = CHANGE_WINDOWS[window]
  const end = dayNumber(last[0])
  for (let i = history.length - 2; i >= 0; i--) {
    const gap = end - dayNumber(history[i][0])
    if (gap < min) continue
    if (gap > max || history[i][1] <= 0) return { pct: null, base: null }
    return { pct: (last[1] / history[i][1] - 1) * 100, base: history[i][0] }
  }
  return { pct: null, base: null }
}

// ---------------------------------------------------------------- 时间与读取

/** 距今多少小时；无效时间返回 null */
export function hoursSince(iso: string | null | undefined, now = Date.now()): number | null {
  if (!iso) return null
  const time = Date.parse(iso)
  return Number.isFinite(time) ? (now - time) / 3_600_000 : null
}

export function relativeTime(iso: string, now = Date.now()): string {
  const hours = hoursSince(iso, now)
  if (hours === null) return '时间待核对'
  const minutes = Math.round(hours * 60)
  if (minutes < 1) return '刚刚'
  if (minutes < 60) return `${minutes} 分钟前`
  if (hours < 24) return `${Math.floor(hours)} 小时前`
  return `${Math.floor(hours / 24)} 天前`
}

/** 两个 YYYY-MM-DD 之间的自然日数 */
export const daysBetween = (from: string, to: string): number => Math.round(dayNumber(to) - dayNumber(from))

/** 读 public/data 下的静态文件；重试 / 刷新按钮跳过会话缓存 */
export function useStaticData<T>(name: string, parse: (value: unknown) => T): { state: QueryState<T>; retry: () => void } {
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<QueryState<T>>({ status: 'loading' })
  useEffect(() => {
    const controller = new AbortController()
    setState({ status: 'loading' })
    loadDataJson(name, { signal: controller.signal, fresh: attempt > 0 })
      .then(value => parse(value))
      .then(data => { if (!controller.signal.aborted) setState({ status: 'ready', data }) })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setState({ status: 'error', error: errorText(error, '数据暂时不可用') })
      })
    return () => controller.abort()
  }, [name, parse, attempt])
  const retry = useCallback(() => setAttempt(value => value + 1), [])
  return { state, retry }
}
