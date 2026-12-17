// 美股数据中心的三个每日快照面板（内部交易、评级变动、热门股）共用：类型、解析、读取 hook、过期判断、代码链接。
// 数据由 scripts/us-insider-trades.mjs、us-analyst-ratings.mjs、us-trending.mjs 在纽约收盘后生成到 public/data/，
// 前端只读静态文件，不走 /api。
import { useCallback, useEffect, useState } from 'react'
import { isAbortError, isMissingDataError, loadDataJson } from '../../utils/dataJson'
import { stockPath } from './format'

export type LibMarket = 'us' | 'ndx' | 'adr'

// ───────── 内部交易 ─────────
export interface InsiderTrade {
  filed: string | null
  tradeDate: string
  ticker: string
  company: string
  type: 'buy' | 'sell' | 'other'
  /** OpenInsider 原文，如「P - Purchase」「S - Sale+OE」；用来区分含行权卖出 */
  typeText: string | null
  price: number | null
  qty: number | null
  deltaOwn: string | null
  value: number | null
  lib: LibMarket | null
  insider: string
  title: string
  formUrl: string | null
  cluster?: boolean
}
export interface InsiderCluster {
  filed: string | null
  tradeDate: string
  ticker: string
  company: string
  industry: string
  issuerCik?: number
  insiders: number | null
  price: number | null
  deltaOwn: string | null
  value: number | null
  lib: LibMarket | null
}
export interface Section<T> { ok: boolean; fetchedAt: string | null; error?: string; rows: T[] }
export interface InsiderData {
  source: string
  sourceUrl: string
  fetchedAt: string
  asOf: string | null
  clusterWindowDays: number
  screens: { buys: { minValueK: number; filedWithinDays: number }; sells: { minValueK: number; filedWithinDays: number } }
  sections: { clusters: Section<InsiderCluster>; buys: Section<InsiderTrade>; sells: Section<InsiderTrade> }
}

// ───────── 评级变动 ─────────
export type RatingAction = 'up' | 'down' | 'init' | 'main' | 'reit' | 'other'
export interface RatingRow {
  date: string
  symbol: string
  firm: string
  action: RatingAction
  fromGrade: string | null
  toGrade: string | null
  priorTarget: number | null
  target: number | null
}
export interface RatingsData {
  source: string
  sourceUrl: string
  fetchedAt: string
  asOf: string | null
  windowDays: number
  universe: { label: string; count: number; failed: number; failedSymbols: string[] }
  truncated: boolean
  counts: { up: number; down: number; init: number; targetUp: number; targetDown: number }
  symbols: Record<string, { m: LibMarket; n: string }>
  rows: RatingRow[]
}

// ───────── 热门股 ─────────
export type TrendingSourceId = 'yahoo' | 'apewisdom' | 'stocktwits'
export interface TrendingRow {
  rank: number
  symbol: string
  name: string
  type: string
  price: number
  changePct: number | null
  marketCap: number | null
  lib: LibMarket | null
  mentions?: number | null
  mentions24hAgo?: number | null
}
export interface TrendingSource {
  label: string
  url: string
  ok: boolean
  blocked?: boolean
  fetchedAt: string | null
  error?: string
  rows: TrendingRow[]
}
export interface TrendingData {
  fetchedAt: string
  asOf: string | null
  quoteTime: string | null
  sources: Partial<Record<TrendingSourceId, TrendingSource>>
}

// ───────── 解析（只校验页面真正要用的字段） ─────────
const fail = (): never => { throw new Error('数据格式异常') }
const record = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : fail())
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : fail())
const str = (value: unknown): string => (typeof value === 'string' ? value : fail())
const optStr = (value: unknown): string | null => (typeof value === 'string' ? value : null)
const optNum = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null)
const num = (value: unknown): number => optNum(value) ?? fail()
/** 来源说明：接入统一外壳后写在 sourceNote（顶层 source 是外壳的来源数组）；旧文件仍是字符串 source */
const sourceNote = (data: Record<string, unknown>): string => str(data.sourceNote ?? data.source)
const lib = (value: unknown): LibMarket | null => (value === 'us' || value === 'ndx' || value === 'adr' ? value : null)

function section<T>(value: unknown, row: (item: Record<string, unknown>) => T): Section<T> {
  const data = record(value)
  return { ok: data.ok !== false, fetchedAt: optStr(data.fetchedAt), error: optStr(data.error) ?? undefined, rows: list(data.rows).map(item => row(record(item))) }
}

/** SEC / OpenInsider 常给 http://www.sec.gov；站在 https 页上会混内容，统一升成 https。 */
export function secureFormUrl(value: string | null): string | null {
  if (!value) return null
  try {
    const url = new URL(value)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    if (url.hostname === 'www.sec.gov' || url.hostname === 'sec.gov' || url.hostname.endsWith('.sec.gov')) url.protocol = 'https:'
    return url.href
  } catch { return null }
}

/** 成交额排序键：OpenInsider 卖出 value/qty 为负，展示用绝对值，排序也按绝对值，否则「从高到低」会把最小卖出排最前。 */
export function amountSortValue(value: number | null): number | null {
  return value === null ? null : Math.abs(value)
}

/** 方向文案：Sale+OE = 卖出且含期权行权，不能写成纯「公开市场卖出」。 */
export function insiderTradeLabel(row: Pick<InsiderTrade, 'type' | 'typeText'>): string {
  const text = (row.typeText ?? '').toUpperCase()
  if (row.type === 'buy') return '买入'
  if (row.type === 'sell') return /\+\s*OE\b/.test(text) ? '卖出（含行权）' : '卖出'
  if (row.typeText) return row.typeText
  return '其他'
}

function trade(item: Record<string, unknown>): InsiderTrade {
  const type = item.type === 'buy' || item.type === 'sell' ? item.type : 'other'
  return {
    filed: optStr(item.filed), tradeDate: str(item.tradeDate), ticker: str(item.ticker), company: optStr(item.company) ?? '',
    type, typeText: optStr(item.typeText), price: optNum(item.price), qty: optNum(item.qty), deltaOwn: optStr(item.deltaOwn), value: optNum(item.value),
    lib: lib(item.lib), insider: optStr(item.insider) ?? '', title: optStr(item.title) ?? '', formUrl: secureFormUrl(optStr(item.formUrl)),
    cluster: item.cluster === true,
  }
}

export function parseInsider(value: unknown): InsiderData {
  const data = record(value)
  const sections = record(data.sections)
  const screens = record(data.screens)
  const screen = (input: unknown) => { const s = record(input); return { minValueK: num(s.minValueK), filedWithinDays: num(s.filedWithinDays) } }
  return {
    source: sourceNote(data), sourceUrl: str(data.sourceUrl), fetchedAt: str(data.fetchedAt), asOf: optStr(data.asOf),
    clusterWindowDays: num(data.clusterWindowDays),
    screens: { buys: screen(screens.buys), sells: screen(screens.sells) },
    sections: {
      clusters: section(sections.clusters, item => ({
        filed: optStr(item.filed), tradeDate: str(item.tradeDate), ticker: str(item.ticker), company: optStr(item.company) ?? '',
        issuerCik: typeof item.issuerCik === 'number' && Number.isSafeInteger(item.issuerCik) && item.issuerCik > 0 && item.issuerCik < 1e10 ? item.issuerCik : undefined,
        industry: optStr(item.industry) ?? '', insiders: optNum(item.insiders), price: optNum(item.price),
        deltaOwn: optStr(item.deltaOwn), value: optNum(item.value), lib: lib(item.lib),
      })),
      buys: section(sections.buys, trade),
      sells: section(sections.sells, trade),
    },
  }
}

const ACTIONS = new Set<RatingAction>(['up', 'down', 'init', 'main', 'reit', 'other'])
export function parseRatings(value: unknown): RatingsData {
  const data = record(value)
  const universe = record(data.universe)
  const counts = record(data.counts)
  const symbols: RatingsData['symbols'] = {}
  for (const [code, entry] of Object.entries(record(data.symbols ?? {}))) {
    const item = record(entry)
    const market = lib(item.m)
    if (market) symbols[code] = { m: market, n: optStr(item.n) ?? '' }
  }
  return {
    source: sourceNote(data), sourceUrl: str(data.sourceUrl), fetchedAt: str(data.fetchedAt), asOf: optStr(data.asOf),
    windowDays: num(data.windowDays),
    universe: { label: str(universe.label), count: num(universe.count), failed: optNum(universe.failed) ?? 0, failedSymbols: list(universe.failedSymbols ?? []).map(str) },
    truncated: data.truncated === true,
    counts: { up: num(counts.up), down: num(counts.down), init: num(counts.init), targetUp: num(counts.targetUp), targetDown: num(counts.targetDown) },
    symbols,
    rows: list(data.rows).map(input => {
      const item = record(input)
      const action = ACTIONS.has(item.action as RatingAction) ? item.action as RatingAction : 'other'
      return {
        date: str(item.date), symbol: str(item.symbol), firm: optStr(item.firm) ?? '', action,
        fromGrade: optStr(item.fromGrade), toGrade: optStr(item.toGrade), priorTarget: optNum(item.priorTarget), target: optNum(item.target),
      }
    }),
  }
}

export const TRENDING_SOURCE_IDS: TrendingSourceId[] = ['yahoo', 'apewisdom', 'stocktwits']
export function parseTrending(value: unknown): TrendingData {
  const data = record(value)
  const sources = record(data.sources)
  const out: TrendingData['sources'] = {}
  for (const id of TRENDING_SOURCE_IDS) {
    if (!sources[id]) continue
    const source = record(sources[id])
    out[id] = {
      label: str(source.label), url: str(source.url), ok: source.ok !== false, blocked: source.blocked === true,
      fetchedAt: optStr(source.fetchedAt), error: optStr(source.error) ?? undefined,
      rows: list(source.rows).map(input => {
        const item = record(input)
        return {
          rank: num(item.rank), symbol: str(item.symbol), name: optStr(item.name) ?? str(item.symbol), type: optStr(item.type) ?? 'EQUITY',
          price: num(item.price), changePct: optNum(item.changePct), marketCap: optNum(item.marketCap), lib: lib(item.lib),
          mentions: optNum(item.mentions), mentions24hAgo: optNum(item.mentions24hAgo),
        }
      }),
    }
  }
  return { fetchedAt: str(data.fetchedAt), asOf: optStr(data.asOf), quoteTime: optStr(data.quoteTime), sources: out }
}

// ───────── 读取 ─────────
export type SnapshotState<T> =
  | { status: 'loading' }
  | { status: 'ready'; data: T }
  | { status: 'error'; error: string; missing: boolean }

/** 读 public/data/<file> 并解析；retry 时跳过会话缓存（仍按 ETag 确认）。 */
export function useDailySnapshot<T>(file: string, parse: (value: unknown) => T): { state: SnapshotState<T>; retry: () => void } {
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<SnapshotState<T>>({ status: 'loading' })
  useEffect(() => {
    const controller = new AbortController()
    setState({ status: 'loading' })
    loadDataJson(file, { signal: controller.signal, fresh: attempt > 0 })
      .then(value => { if (!controller.signal.aborted) setState({ status: 'ready', data: parse(value) }) })
      .catch((error: unknown) => {
        if (controller.signal.aborted || isAbortError(error)) return
        setState({ status: 'error', error: error instanceof Error ? error.message : '数据暂时不可用', missing: isMissingDataError(error) })
      })
    return () => controller.abort()
  }, [file, parse, attempt])
  const retry = useCallback(() => setAttempt(value => value + 1), [])
  return { state, retry }
}

// ───────── 过期判断 ─────────
const nyDateFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' })
export const nyToday = (now = new Date()): string => nyDateFormat.format(now)

export type ObservationZone = '纽约' | 'UTC'

/** 以来源使用的日历比较观测日期。 */
export function lagDays(asOf: string | null, now = new Date(), zone: ObservationZone = '纽约'): number | null {
  if (!asOf || !/^\d{4}-\d{2}-\d{2}$/.test(asOf)) return null
  const today = zone === 'UTC' ? now.toISOString().slice(0, 10) : nyToday(now)
  const diff = Date.parse(`${today}T00:00:00Z`) - Date.parse(`${asOf}T00:00:00Z`)
  return Number.isFinite(diff) ? Math.round(diff / 86_400_000) : null
}

/**
 * 每日快照是否可能已停更：观测日距今超过 maxDays 个自然日（默认 4 天，覆盖周末加一个假日）。
 * 没有观测日也当作停更。
 */
export function isStale(asOf: string | null, now = new Date(), maxDays = 4, zone: ObservationZone = '纽约'): boolean {
  const lag = lagDays(asOf, now, zone)
  return lag === null || lag > maxDays
}

// ───────── 链接 ─────────
/** 站内公司库有研究页 → 公司页；否则 → 个股查询。 */
export function symbolLink(symbol: string, market: LibMarket | null): { to: string; inLibrary: boolean } {
  return market ? { to: `/research-notes/${market}/${encodeURIComponent(symbol)}`, inLibrary: true } : { to: stockPath(symbol), inLibrary: false }
}

const usd = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
/** 成交额：≥1 亿美元写「x.xx 亿」，≥1 万写「x 万」，否则原数；不带正负号。 */
export function formatUsdAmount(value: number | null): string {
  if (value === null) return '—'
  const abs = Math.abs(value)
  if (abs >= 100_000_000) return `$${(abs / 100_000_000).toFixed(2)} 亿`
  if (abs >= 10_000) return `$${(abs / 10_000).toFixed(abs >= 1_000_000 ? 0 : 1)} 万`
  return `$${usd.format(abs)}`
}

const TITLE_ZH: Record<string, string> = {
  Dir: '董事', '10%': '持股 10% 以上', CEO: 'CEO', CFO: 'CFO', COO: 'COO', CTO: 'CTO', Pres: '总裁', COB: '董事长', Chairman: '董事长',
  GC: '法务总监', VP: '副总裁', SVP: '高级副总裁', EVP: '执行副总裁', CAO: '首席会计官', Treas: '财务主管', Sec: '公司秘书', Former: '前任',
  'Exec COB': '执行董事长', 'Exec. COB': '执行董事长', Chairperson: '董事长', 'Co-Founder': '联合创始人', 'See Remarks': '见申报备注', 'See remarks': '见申报备注',
}
/** OpenInsider 职务缩写 → 中文（不认识的保留原文） */
export function insiderTitleZh(title: string): string {
  return title.split(/,\s*/).filter(Boolean).map(part => TITLE_ZH[part] ?? part).join('、') || '—'
}

// ───────── 评级变动筛选 ─────────
export type RatingFilter = 'rating' | 'init' | 'target' | 'opposite' | 'all'
export const RATING_ACTION_LABEL: Record<RatingAction, string> = { up: '上调', down: '下调', init: '首次覆盖', main: '维持', reit: '重申', other: '其他' }

/** 目标价变化百分比；没有前值或前值为 0 时 null */
export function targetChangePct(row: Pick<RatingRow, 'priorTarget' | 'target'>): number | null {
  if (!row.priorTarget || row.target === null) return null
  return (row.target / row.priorTarget - 1) * 100
}

/** rating = 评级上调 / 下调；init = 首次覆盖；target = 目标价有前值且变化；opposite = 评级与目标价反向；all = 全部。query 匹配代码、公司名、机构。 */
export function filterRatings(data: Pick<RatingsData, 'rows' | 'symbols'>, filter: RatingFilter, query = ''): RatingRow[] {
  const q = query.trim().toLowerCase()
  return data.rows.filter(row => {
    if (filter === 'rating' && row.action !== 'up' && row.action !== 'down') return false
    if (filter === 'init' && row.action !== 'init') return false
    if (filter === 'target' && !targetChangePct(row)) return false
    if (filter === 'opposite') {
      const delta = targetChangePct(row)
      if (delta === null || !((row.action === 'up' && delta < 0) || (row.action === 'down' && delta > 0))) return false
    }
    if (!q) return true
    return row.symbol.toLowerCase().includes(q) || row.firm.toLowerCase().includes(q) || (data.symbols[row.symbol]?.n ?? '').toLowerCase().includes(q)
  })
}
