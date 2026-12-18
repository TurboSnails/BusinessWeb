import { matchOwner, matchThemes } from './relevance'
import type { AssetId, CategoryId, FinanceNewsView, Headline, HotEntry, MarketId, NewsEvent, NewsItem, SourceState } from './types'

const CATEGORIES = new Set<CategoryId>(['macro', 'policy', 'company', 'industry', 'market', 'geo', 'other'])
const MARKETS = new Set<MarketId>(['cn', 'hk', 'us', 'global'])
const ASSETS = new Set<AssetId>(['equity', 'rates', 'fx', 'commodity'])
const SOURCE_STATES = new Set<SourceState>(['ok', 'carried', 'error'])
const DAY = /^\d{4}-\d{2}-\d{2}$/

function record(value: unknown, path: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`财经热点数据结构异常：${path}`)
  return value as Record<string, unknown>
}

function text(value: unknown, path: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`财经热点数据结构异常：${path}`)
  return value
}

function nullableText(value: unknown, path: string): string | null {
  if (value === null) return null
  return text(value, path)
}

function finiteNumber(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`财经热点数据结构异常：${path}`)
  return value
}

function isoTime(value: unknown, path: string): string {
  const parsed = text(value, path)
  if (!Number.isFinite(Date.parse(parsed))) throw new Error(`财经热点数据结构异常：${path}`)
  return parsed
}

function day(value: unknown, path: string): string {
  const parsed = text(value, path)
  if (!DAY.test(parsed) || !Number.isFinite(Date.parse(`${parsed}T00:00:00Z`))) throw new Error(`财经热点数据结构异常：${path}`)
  return parsed
}

function url(value: unknown, path: string): string {
  const parsed = text(value, path)
  try {
    const target = new URL(parsed)
    if (target.protocol !== 'https:' && target.protocol !== 'http:') throw new Error()
  } catch {
    throw new Error(`财经热点数据结构异常：${path}`)
  }
  return parsed
}

function stringList(value: unknown, path: string): string[] {
  if (!Array.isArray(value)) throw new Error(`财经热点数据结构异常：${path}`)
  return value.map((entry, index) => text(entry, `${path}[${index}]`))
}

function listOf<T extends string>(value: unknown, path: string, allowed: ReadonlySet<T>): T[] {
  const entries = stringList(value, path)
  for (const entry of entries) if (!allowed.has(entry as T)) throw new Error(`财经热点数据结构异常：${path}`)
  return entries as T[]
}

function oneOf<T extends string>(value: unknown, path: string, allowed: ReadonlySet<T>): T {
  const parsed = text(value, path) as T
  if (!allowed.has(parsed)) throw new Error(`财经热点数据结构异常：${path}`)
  return parsed
}

function parseItem(value: unknown, index: number): NewsItem {
  const path = `items[${index}]`
  const row = record(value, path)
  return {
    id: text(row.id, `${path}.id`),
    kind: oneOf(row.kind, `${path}.kind`, new Set(['article', 'live'])),
    title: text(row.title, `${path}.title`),
    excerpt: nullableText(row.excerpt, `${path}.excerpt`),
    url: url(row.url, `${path}.url`),
    publishedAt: isoTime(row.publishedAt, `${path}.publishedAt`),
    day: day(row.day, `${path}.day`),
    category: oneOf(row.category, `${path}.category`, CATEGORIES),
    markets: listOf(row.markets, `${path}.markets`, MARKETS),
    assets: listOf(row.assets, `${path}.assets`, ASSETS),
    symbols: stringList(row.symbols, `${path}.symbols`),
    important: typeof row.important === 'boolean' ? row.important : (() => { throw new Error(`财经热点数据结构异常：${path}.important`) })(),
    unverified: typeof row.unverified === 'boolean' ? row.unverified : (() => { throw new Error(`财经热点数据结构异常：${path}.unverified`) })(),
    soft: row.soft === true,
    pageviews: row.pageviews === null ? null : finiteNumber(row.pageviews, `${path}.pageviews`),
    eventId: text(row.eventId, `${path}.eventId`),
  }
}

function parseEvent(value: unknown, index: number): NewsEvent {
  const path = `events[${index}]`
  const row = record(value, path)
  const itemIds = stringList(row.itemIds, `${path}.itemIds`)
  if (!itemIds.length) throw new Error(`财经热点数据结构异常：${path}.itemIds`)
  return {
    id: text(row.id, `${path}.id`),
    itemIds,
    category: oneOf(row.category, `${path}.category`, CATEGORIES),
    markets: listOf(row.markets, `${path}.markets`, MARKETS),
    latestAt: isoTime(row.latestAt, `${path}.latestAt`),
    day: day(row.day, `${path}.day`),
  }
}

function parseHeadline(value: unknown, index: number): Headline {
  const path = `headlines[${index}]`
  const row = record(value, path)
  return {
    eventId: text(row.eventId, `${path}.eventId`),
    reason: oneOf(row.reason, `${path}.reason`, new Set(['week-hot', 'day-hot', 'important', 'followups'])),
    rank: row.rank === null ? null : finiteNumber(row.rank, `${path}.rank`),
    count: finiteNumber(row.count, `${path}.count`),
  }
}

function parseHot(value: unknown, index: number, period: string): HotEntry {
  const path = `hot.${period}[${index}]`
  const row = record(value, path)
  return {
    rank: finiteNumber(row.rank, `${path}.rank`),
    title: text(row.title, `${path}.title`),
    url: url(row.url, `${path}.url`),
    publishedAt: isoTime(row.publishedAt, `${path}.publishedAt`),
    pageviews: finiteNumber(row.pageviews, `${path}.pageviews`),
    itemId: row.itemId === null ? null : text(row.itemId, `${path}.itemId`),
  }
}

export function parseFinanceNews(value: unknown): FinanceNewsView {
  const data = record(value, 'root')
  if (data.schemaVersion !== 1) throw new Error('财经热点数据版本不受支持')
  if (!Array.isArray(data.items) || !Array.isArray(data.events) || !Array.isArray(data.headlines)) {
    throw new Error('财经热点数据结构异常：缺少条目或事件列表')
  }
  const windowRow = record(data.window, 'window')
  const status = record(data.sourceStatus, 'sourceStatus')
  const counts = record(data.counts, 'counts')
  const hot = record(data.hot, 'hot')
  if (!Array.isArray(hot.day) || !Array.isArray(hot.week) || !Array.isArray(status.errors)) {
    throw new Error('财经热点数据结构异常：热榜或来源状态')
  }
  const items = data.items.map(parseItem)
  const events = data.events.map(parseEvent)
  const itemsById = new Map(items.map(item => [item.id, item]))
  const eventsById = new Map(events.map(event => [event.id, event]))
  const relevanceById = new Map(items.map(item => [item.id, { themes: matchThemes(item), owner: matchOwner(item) }]))
  if (itemsById.size !== items.length || eventsById.size !== events.length) throw new Error('财经热点数据存在重复标识')
  for (const item of items) if (!eventsById.has(item.eventId)) throw new Error(`财经热点条目缺少对应事件：${item.id}`)
  for (const event of events) for (const id of event.itemIds) if (!itemsById.has(id)) throw new Error(`财经热点事件缺少对应条目：${id}`)
  const headlines = data.headlines.map(parseHeadline)
  for (const headline of headlines) if (!eventsById.has(headline.eventId)) throw new Error(`财经热点要闻缺少对应事件：${headline.eventId}`)
  return {
    schemaVersion: 1,
    fetchedAt: isoTime(data.fetchedAt, 'fetchedAt'),
    window: { from: day(windowRow.from, 'window.from'), to: day(windowRow.to, 'window.to') },
    sourceStatus: {
      articles: oneOf(status.articles, 'sourceStatus.articles', SOURCE_STATES),
      hot: oneOf(status.hot, 'sourceStatus.hot', SOURCE_STATES),
      lives: oneOf(status.lives, 'sourceStatus.lives', SOURCE_STATES),
      errors: status.errors.map((entry, index) => text(entry, `sourceStatus.errors[${index}]`)),
    },
    counts: { items: finiteNumber(counts.items, 'counts.items'), events: finiteNumber(counts.events, 'counts.events') },
    items,
    events,
    headlines,
    hot: {
      day: hot.day.map((entry, index) => parseHot(entry, index, 'day')),
      week: hot.week.map((entry, index) => parseHot(entry, index, 'week')),
    },
    itemsById,
    eventsById,
    relevanceById,
  }
}
