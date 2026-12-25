// 最近按最新财报重看过的公司：复核日期、「往上是往下两倍」的便宜价、最新报价。读 public/data/company-refs.json 的 w 字段
// （scripts/build-company-index.mjs 生成，和公司页同一套情景），用来列「离便宜最近的几家」，以及提醒旧页面已经有新结论。
import { useEffect, useState } from 'react'
import { loadDataJson } from '../../utils/dataJson'
import { OUTSIDE_REVIEWS } from './outsideReviews'

export interface ReviewedGate {
  key: string
  market: string
  code: string
  name: string
  rating: string
  /** 复核日期 */
  date: string
  /** 到这个价，往上的空间才是往下的两倍 */
  gate: number
  price?: number
  priceDate?: string
  currency?: string
  /** 还要跌多少才到便宜价；已经到了就是 0 或负数 */
  gap?: number
  /** 没有公司页的，指到研究报告 */
  report?: string
}

type RefItem = { n?: unknown; r?: unknown; w?: { d?: unknown; g?: unknown }; q?: { price?: unknown; priceDate?: unknown; currency?: unknown; tradability?: unknown } }

export function parseReviewedGates(body: unknown): ReviewedGate[] {
  const items = (body as { items?: unknown } | null)?.items
  if (!items || typeof items !== 'object' || Array.isArray(items)) return []
  return Object.entries(items as Record<string, RefItem>).flatMap(([key, v]) => {
    const [market, code] = key.split(':')
    const { d, g } = v?.w ?? {}
    if (typeof d !== 'string' || typeof g !== 'number' || !(g > 0) || !code) return []
    const q = v.q
    const price = typeof q?.price === 'number' && q.price > 0 && q.tradability !== 'unverified' ? q.price : undefined
    return [{
      key, market, code, name: String(v.n ?? code), rating: String(v.r ?? ''), date: d, gate: g,
      ...(price ? { price, priceDate: String(q?.priceDate ?? ''), currency: String(q?.currency ?? ''), gap: 1 - g / price } : {}),
    }]
  })
}

const MAX_AGE_DAYS = 100
/** 结论太旧（超过一百天，多半又出过财报）就不再拿便宜价说话 */
const isFresh = (r: ReviewedGate, maxAgeDays = MAX_AGE_DAYS): boolean => !r.priceDate || (Date.parse(r.priceDate) - Date.parse(r.date)) / 86400e3 <= maxAgeDays

/** 值得等的好公司：同一家公司的两种股票只留差得少的那个；结论超过 maxAgeDays 天就不列 */
export function nearCheap(list: ReviewedGate[], { within = 0.1, limit = 6, maxAgeDays = MAX_AGE_DAYS } = {}): ReviewedGate[] {
  const good = list
    .filter(r => r.gap !== undefined && r.gap <= within && /^(优先关注|条件关注|高质量观察)/.test(r.rating))
    .filter(r => isFresh(r, maxAgeDays))
    .sort((a, b) => a.gap! - b.gap!)
  const base = (name: string) => name.replace(/[-－].*$/, '')
  return good.filter((r, i) => good.findIndex(x => base(x.name) === base(r.name)) === i).slice(0, limit)
}

const UNIT: Record<string, string> = { CNY: '元', HKD: '港元', USD: '美元' }
export const gateText = (r: ReviewedGate): string => `${r.gate} ${UNIT[r.currency ?? ''] ?? r.currency ?? ''}`.trim()

/** 主题研究的代码写法（300750 / 3750.HK、0700.HK、NVDA）对应的公司库键 */
export function refKeysOf(code: string): string[] {
  return code.split(/\s*[/（(]\s*/).flatMap(raw => {
    const c = raw.replace(/[)）]$/, '').trim()
    const hk = /^(\d{1,5})\.HK$/i.exec(c)
    if (hk) return [`hk:${hk[1].padStart(5, '0')}`]
    if (/^\d{6}$/.test(c)) return [`cn:${c}`]
    return /^[A-Z.]+$/.test(c) ? ['us', 'ndx', 'adr'].map(m => `${m}:${c}`) : []
  })
}

export function findReviewed(list: readonly ReviewedGate[] | null, code: string): ReviewedGate | undefined {
  if (!list) return undefined
  const keys = refKeysOf(code)
  return keys.map(k => list.find(r => r.key === k)).find(Boolean)
}

/** 公司库的新结论，加上不在公司库里的几家。会话内共享缓存；读不到时是 null，页面其余部分照常 */
export function useReviewedGates(enabled = true): ReviewedGate[] | null {
  const [list, setList] = useState<ReviewedGate[] | null>(null)
  useEffect(() => {
    if (!enabled) return
    let alive = true
    loadDataJson('company-refs.json').then(
      body => { if (alive) setList([...parseReviewedGates(body), ...OUTSIDE_REVIEWS]) },
      () => { /* 读不到就不提示 */ },
    )
    return () => { alive = false }
  }, [enabled])
  return list
}

/** 「再跌 7% 才便宜」；已经到了写「到便宜价了」。没有报价时没有这句 */
export const gapText = (r: ReviewedGate): string | undefined =>
  r.gap === undefined ? undefined : r.gap <= 0 ? '到便宜价了' : `再跌 ${Math.max(1, Math.round(r.gap * 100))}% 才便宜`

/** 搜索结果里公司名下面那句：「再跌 7% 才便宜（60.11 美元）」；没重看过、结论太旧、没有报价的不写 */
export function searchLine(list: readonly ReviewedGate[] | null, key: string | undefined): string | undefined {
  const r = key ? list?.find(x => x.key === key) : undefined
  if (!r || !isFresh(r)) return undefined
  if (/^(回避|等待证据)/.test(r.rating)) return '先不碰'
  const gap = gapText(r)
  return gap && `${gap}（${gateText(r)}）`
}

/** 离便宜价近的排前面；没有便宜价的跟在后面，保持原来的先后 */
export function byGap<T>(items: readonly T[], gateOf: (item: T) => ReviewedGate | undefined): T[] {
  const gap = (item: T): number => gateOf(item)?.gap ?? Infinity
  return items.map((item, i) => ({ item, i, g: gap(item) })).sort((a, b) => (a.g === b.g ? a.i - b.i : a.g - b.g)).map(x => x.item)
}

/** 新结论还没说「便宜」：没到便宜价，或者先不碰 */
export const notCheap = (r: ReviewedGate): boolean => !(r.gap !== undefined && r.gap <= 0) || /^(回避|等待证据)/.test(r.rating)

/** 旧研究之后又按新财报重看过、结论还不是「便宜」的：旧估价不再算数 */
export function supersededBy(list: readonly ReviewedGate[] | null, code: string, after: string): ReviewedGate | undefined {
  const r = findReviewed(list, code)
  return r && r.date > after && notCheap(r) ? r : undefined
}
