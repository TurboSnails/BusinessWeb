import type { AssetId, CategoryId, FinanceNewsView, MarketId, NewsEvent, NewsItem, ThemeId } from './types'
import { matchThemesStrict } from './relevance'

export type NewsFilter = {
  market: MarketId | 'all'
  category: CategoryId | 'all'
  theme: ThemeId | 'all'
  mine: boolean
  q: string
  asset: AssetId | 'all'
  signal: 'all' | 'important' | 'hot'
}

export const DEFAULT_FILTER: NewsFilter = {
  market: 'all', category: 'all', theme: 'all', mine: false, q: '', asset: 'all', signal: 'all',
}

const MARKETS = new Set(['cn', 'hk', 'us', 'global'])
const CATEGORIES = new Set(['macro', 'policy', 'company', 'industry', 'market', 'geo', 'other'])
const THEMES = new Set(['ai', 'oncology', 'adas', 'robotics', 'cn-semis', 'biotech-global'])
const ASSETS = new Set(['equity', 'rates', 'fx', 'commodity'])
const SIGNALS = new Set(['important', 'hot'])

function option<T extends string>(value: string | null, allowed: ReadonlySet<string>): T | 'all' {
  return value && allowed.has(value) ? value as T : 'all'
}

export function filterFromSearch(params: URLSearchParams): NewsFilter {
  return {
    market: option<MarketId>(params.get('market'), MARKETS),
    category: option<CategoryId>(params.get('category'), CATEGORIES),
    theme: option<ThemeId>(params.get('theme'), THEMES),
    mine: params.get('mine') === '1',
    q: params.get('q')?.trim() ?? '',
    asset: option<AssetId>(params.get('asset'), ASSETS),
    signal: params.get('signal') && SIGNALS.has(params.get('signal')!) ? params.get('signal') as 'important' | 'hot' : 'all',
  }
}

export function filterToSearch(filter: NewsFilter): URLSearchParams {
  const params = new URLSearchParams()
  if (filter.market !== 'all') params.set('market', filter.market)
  if (filter.category !== 'all') params.set('category', filter.category)
  if (filter.theme !== 'all') params.set('theme', filter.theme)
  if (filter.mine) params.set('mine', '1')
  if (filter.q.trim()) params.set('q', filter.q.trim())
  if (filter.asset !== 'all') params.set('asset', filter.asset)
  if (filter.signal !== 'all') params.set('signal', filter.signal)
  return params
}

function matches(item: NewsItem, relevance: { themes: ThemeId[]; owner: string[] }, filter: NewsFilter, hotIds: ReadonlySet<string>): boolean {
  if (filter.market !== 'all' && !item.markets.includes(filter.market)) return false
  if (filter.category !== 'all' && item.category !== filter.category) return false
  if (filter.theme !== 'all' && !relevance.themes.includes(filter.theme)) return false
  if (filter.mine && !relevance.owner.length) return false
  if (filter.asset !== 'all' && !item.assets.includes(filter.asset)) return false
  if (filter.signal === 'important' && !item.important) return false
  if (filter.signal === 'hot' && !hotIds.has(item.id)) return false
  if (filter.q) {
    const haystack = `${item.title} ${item.excerpt ?? ''} ${item.symbols.join(' ')}`.toLocaleLowerCase()
    if (!haystack.includes(filter.q.toLocaleLowerCase())) return false
  }
  return true
}

export function filterEvents(view: FinanceNewsView, filter: NewsFilter): NewsEvent[] {
  const hotIds = new Set([...view.hot.day, ...view.hot.week].flatMap(entry => entry.itemId ? [entry.itemId] : []))
  return view.events.filter(event => event.itemIds.some(id => {
    const item = view.itemsById.get(id)
    return item ? matches(item, view.relevanceById.get(id) ?? { themes: [], owner: [] }, filter, hotIds) : false
  }))
}

export function groupByDay(events: NewsEvent[]): Array<{ day: string; events: NewsEvent[] }> {
  const groups = new Map<string, NewsEvent[]>()
  for (const event of events) groups.set(event.day, [...(groups.get(event.day) ?? []), event])
  return [...groups.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([day, entries]) => ({ day, events: entries.sort((a, b) => b.latestAt.localeCompare(a.latestAt)) }))
}

/**
 * 题材页「本周相关新闻」的排序：本周要闻 → 见闻周榜（名次）→ 见闻日榜 → 含重要快讯 → 相关报道多 → 最新。
 * 只取标题命中该题材、且不是大盘综述的事件（matchThemesStrict）；其余由调用方链接到财经热点页查看。
 */
export function rankThemeEvents(view: FinanceNewsView, theme: ThemeId): NewsEvent[] {
  const events = view.events.filter(event => event.itemIds.some(id => {
    const item = view.itemsById.get(id)
    return item ? matchThemesStrict(item).includes(theme) : false
  }))
  const headline = new Map(view.headlines.map((h, i) => [h.eventId, i]))
  const week = new Map(view.hot.week.flatMap(h => h.itemId ? [[h.itemId, h.rank] as const] : []))
  const day = new Map(view.hot.day.flatMap(h => h.itemId ? [[h.itemId, h.rank] as const] : []))
  const best = (ranks: Map<string, number>, event: NewsEvent): number =>
    Math.min(...event.itemIds.map(id => ranks.get(id) ?? Infinity))
  const important = (event: NewsEvent): boolean => event.itemIds.some(id => view.itemsById.get(id)?.important)
  return [...events].sort((a, b) =>
    (headline.get(a.id) ?? Infinity) - (headline.get(b.id) ?? Infinity)
    || best(week, a) - best(week, b)
    || best(day, a) - best(day, b)
    || Number(important(b)) - Number(important(a))
    || b.itemIds.length - a.itemIds.length
    || b.latestAt.localeCompare(a.latestAt))
}
