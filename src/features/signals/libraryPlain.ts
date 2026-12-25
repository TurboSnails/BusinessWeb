// 公司库最上面那句大白话：值得先看的有几家、其中几家的结论还没算进最新财报。只数已有的评级和日期，不改评级。
import type { PlainRow } from '../../components/PlainCard'
import { scenarioPriceForCalc, type ScenarioPrice } from '../../data/scenarioPrice'

export interface LibraryItem { rating: string; kind: 'stale' | 'unknown' | 'ok'; cheap?: boolean }

/** 与公司页「2:1 研究门槛」同一条线：往上到基准的空间至少是往下到悲观的两倍 */
const CHEAP_ODDS = 2

/** 股价是不是跌到了便宜价：只用公司页已有的悲观、基准情景价和最新报价；缺价、币种不同、报价没核实都不算 */
export function isCheap(c: { scenarios?: { name: string; price: ScenarioPrice; change?: string | null }[]; marketRefresh?: { price?: number | null; currency?: string; tradability?: string } }): boolean {
  const q = c.marketRefresh
  if (!q?.price || q.tradability === 'unverified') return false
  const at = (name: string) => {
    const s = c.scenarios?.find(x => x.name.startsWith(name))
    const p = s && scenarioPriceForCalc(s) // 已暂停的旧情景不算
    return p?.status === 'ok' && p.value && p.currency === q.currency ? (p.value + (p.high ?? p.value)) / 2 : null
  }
  const [low, base] = [at('悲观'), at('基准')]
  if (!low || !base || base <= low || base <= q.price) return false
  return q.price <= low || (base - q.price) / (q.price - low) >= CHEAP_ODDS
}

const GROUPS = [
  { id: '优先关注', label: '值得先看（优先关注）' },
  { id: '条件关注', label: '等条件到了再看（条件关注）' },
] as const

/** 上面两组里股价已经跌到便宜价的 */
export const cheapOnes = <T extends LibraryItem>(items: T[]): T[] => items.filter(i => i.cheap && GROUPS.some(g => g.id === i.rating))

function word(items: LibraryItem[]): string {
  if (!items.length) return '没有'
  const stale = items.filter(i => i.kind === 'stale').length
  const unknown = items.filter(i => i.kind === 'unknown').length
  const parts = [stale && (stale === items.length ? '结论都旧了' : `${stale} 家结论旧了`), unknown && `${unknown} 家分不清新旧`].filter(Boolean)
  return `${items.length} 家${parts.length ? `，${parts.join('、')}` : '，结论都算进了最新财报'}`
}

export function libraryPlain(items: LibraryItem[], market: string): { title: string; action: string; rows: PlainRow[]; tone: 'mid' | 'bad' } {
  const top = items.filter(i => i.rating === GROUPS[0].id)
  const stale = top.filter(i => i.kind === 'stale').length
  const title = !top.length ? '目前没有优先关注的公司'
    : `值得先看的有 ${top.length} 家${stale === top.length ? '，但结论都是出新财报以前写的' : stale ? `，其中 ${stale} 家的结论是出新财报以前写的` : ''}`
  return {
    title: `${market}${/\d$/.test(market) ? ' ' : ''}公司库里，${title}`,
    action: '只当名单看，不要照着买。想买哪家，先点进去看最新财报。',
    rows: [...GROUPS.map(g => ({ ...g, list: items.filter(i => i.rating === g.id) })), { id: 'cheap', label: '其中股价跌到便宜价的', list: cheapOnes(items) }]
      .map(({ id, label, list }) => ({ id, label, word: word(list), tone: list.some(i => i.kind === 'stale') ? 'bad' : list.length ? 'mid' : 'missing' })),
    tone: stale ? 'bad' : 'mid',
  }
}
