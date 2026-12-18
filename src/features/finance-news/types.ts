import type { MidTermTheme } from '../../data/midTermThemes'

export type CategoryId = 'macro' | 'policy' | 'company' | 'industry' | 'market' | 'geo' | 'other'
export type MarketId = 'cn' | 'hk' | 'us' | 'global'
export type AssetId = 'equity' | 'rates' | 'fx' | 'commodity'
export type SourceState = 'ok' | 'carried' | 'error'

export interface NewsItem {
  id: string
  kind: 'article' | 'live'
  title: string
  excerpt: string | null
  url: string
  publishedAt: string
  day: string
  category: CategoryId
  markets: MarketId[]
  assets: AssetId[]
  symbols: string[]
  important: boolean
  unverified: boolean
  /** 花边标题或日程栏目；首屏与题材页不放。旧文件没有该字段时视为 false */
  soft: boolean
  pageviews: number | null
  eventId: string
}

export interface NewsEvent {
  id: string
  itemIds: string[]
  category: CategoryId
  markets: MarketId[]
  latestAt: string
  day: string
}

export interface Headline {
  eventId: string
  reason: 'week-hot' | 'day-hot' | 'important' | 'followups'
  rank: number | null
  count: number
}

export interface HotEntry {
  rank: number
  title: string
  url: string
  publishedAt: string
  pageviews: number
  itemId: string | null
}

export interface FinanceNewsWeek {
  schemaVersion: 1
  fetchedAt: string
  window: { from: string; to: string }
  sourceStatus: { articles: SourceState; hot: SourceState; lives: SourceState; errors: string[] }
  counts: { items: number; events: number }
  items: NewsItem[]
  events: NewsEvent[]
  headlines: Headline[]
  hot: { day: HotEntry[]; week: HotEntry[] }
}

export type FinanceNewsView = FinanceNewsWeek & {
  itemsById: Map<string, NewsItem>
  eventsById: Map<string, NewsEvent>
  relevanceById: Map<string, { themes: ThemeId[]; owner: string[] }>
}

export type ThemeId = MidTermTheme['id']
