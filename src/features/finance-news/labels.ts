import type { AssetId, CategoryId, Headline, MarketId } from './types'

export const CATEGORY_LABEL: Record<CategoryId, string> = {
  macro: '宏观与央行',
  policy: '政策与监管',
  company: '公司与财报',
  industry: '产业与科技',
  market: '市场与资金',
  geo: '地缘与大宗',
  other: '其他',
}

export const MARKET_LABEL: Record<MarketId, string> = {
  cn: 'A 股',
  hk: '港股',
  us: '美股',
  global: '全球',
}

export const ASSET_LABEL: Record<AssetId, string> = {
  equity: '股票',
  rates: '债券与利率',
  fx: '外汇',
  commodity: '商品',
}

export function reasonLabel(headline: Pick<Headline, 'reason' | 'rank' | 'count'>): string {
  if (headline.reason === 'week-hot') return `见闻周榜 #${headline.rank ?? '—'}`
  if (headline.reason === 'day-hot') return `见闻日榜 #${headline.rank ?? '—'}`
  if (headline.reason === 'important') return '见闻重要快讯'
  return `${headline.count} 条跟进报道`
}

export const REASON_LABEL = reasonLabel
