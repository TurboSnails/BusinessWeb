import type { Market } from '../../data/companies'

const ALL_MARKETS: Market[] = ['us', 'ndx', 'adr', 'hk', 'cn']
// 海外公司归入标普、纳指，其余归入其他美股。
export const RESEARCH_US_MARKETS = ['us', 'ndx'] as const

const US_GROUPS: readonly Market[] = ['us', 'ndx', 'adr']

/**
 * 我的候选：池内出现的市场；有任一美股条目时三个美股分组都读——候选按证券身份去重（6.2），
 * 条目记的分组（us / ndx / adr）可能与研究池不同，要三组都在才能按同一证券找到公司资料。
 */
export function marketsForTab(tab: 'mine' | 'research', items: { market: Market }[]): readonly Market[] {
  if (tab === 'research') return RESEARCH_US_MARKETS
  const seen = new Set(items.map(item => item.market))
  if (US_GROUPS.some(m => seen.has(m))) for (const m of US_GROUPS) seen.add(m)
  return ALL_MARKETS.filter(market => seen.has(market))
}
