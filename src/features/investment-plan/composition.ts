// 研究持仓构成（饼图用）：按主题 / 波动档位 / 资产类型三种分法，各切片占研究持仓合计的比例与美元金额。纯函数。
// 每行金额的口径依次：份额 × 最新收盘价（和组合跟踪同一份价格）→ 记录的原币美元金额 → 人民币市值按美元汇率折算；都没有就不计入。
import { candidateVenue } from './exposure'
import { nonSecurityOfText } from './researchImport'
import { isCashRow } from './tracking'
import type { ResearchPosition } from './types'
import { priceSymbolOf, VOL_TIER_LABEL, type VolReading } from './volatility'

export type CompositionView = 'theme' | 'vol' | 'asset'
export const COMPOSITION_VIEWS: readonly CompositionView[] = ['theme', 'vol', 'asset']
export const COMPOSITION_VIEW_LABEL: Record<CompositionView, string> = { theme: '按主题', vol: '按波动档位', asset: '按资产类型' }

export const CASH_SLICE = '现金'
export const OTHER_SLICE = '其他'
export const UNTAGGED_SLICE = '未标主题'
export const NO_VOL_SLICE = '暂无'
/** 低于这个比例的切片并进「其他」（至少两片时才并） */
export const SMALL_SLICE = 0.02

export type ValueBasis = 'market' | 'recorded'

export type ValuedRow = {
  id: string
  label: string
  usd: number
  basis: ValueBasis
  cash: boolean
  row: ResearchPosition
  symbol: string | null
}

export type Slice = {
  key: string
  label: string
  usd: number
  /** 占比（0–1） */
  share: number
  /** 展示用的一位小数百分比，各片相加正好 100.0 */
  pctText: string
  /** 并进「其他」的原切片名 */
  members: string[]
  /** 颜色类别：1–8 轮换；现金、其他、暂无用固定的中性色 */
  tone: string
}

export type PriceInfo = { last: number; name?: string }

/**
 * 研究持仓 → 每行美元金额。prices：代码 → 最新收盘价；usdCny：1 美元 = ? 元（只记了人民币市值的行用它折算）。
 */
export function valueRows(
  research: readonly ResearchPosition[],
  prices: Readonly<Record<string, PriceInfo | undefined>>,
  usdCny: number | null,
): { rows: ValuedRow[]; skipped: string[] } {
  const rows: ValuedRow[] = []
  const skipped: string[] = []
  for (const row of research) {
    const cash = isCashRow(row)
    const symbol = cash ? null : priceSymbolOf(row)
    const h = row.holding
    const shares = h?.shares ? Number(h.shares) : NaN
    const px = symbol ? prices[symbol]?.last : undefined
    let usd: number | null = null
    let basis: ValueBasis = 'recorded'
    if (!cash && px && shares > 0) {
      usd = shares * px
      basis = 'market'
    } else if (h?.currency === 'USD' && h.amount !== null) {
      usd = Number(h.amount)
    } else if (row.mark.value && usdCny && usdCny > 0) {
      usd = Number(row.mark.value.amount) / usdCny
    }
    if (usd === null || !(usd > 0)) {
      skipped.push(row.label)
      continue
    }
    rows.push({ id: row.id, label: row.label, usd, basis, cash, row, symbol })
  }
  return { rows, skipped }
}

/** 资产类型：美股个股 / 港股 / A股 / 商品或ETF / 加密 / 现金 / 其他 */
export function assetClassOf(v: Pick<ValuedRow, 'cash' | 'row' | 'symbol'>, prices: Readonly<Record<string, PriceInfo | undefined>>): string {
  if (v.cash) return CASH_SLICE
  const r = v.row
  const ref = r.instrument ?? (r.candidateRef ? { market: candidateVenue(r.candidateRef.market), code: r.candidateRef.code } : null)
  if (ref) {
    if (ref.market === 'hk') return '港股'
    if (ref.market === 'cn') return 'A股'
    // 本站价格清单里名称带 ETF 的（黄金、白银、指数基金等）算「商品或ETF」
    if (v.symbol && /ETF/i.test(prices[v.symbol]?.name ?? '')) return '商品或ETF'
    return '美股个股'
  }
  const ns = nonSecurityOfText(r.label)
  if (ns?.kind === 'crypto' || r.exposure.sector === '加密资产') return '加密'
  if (ns?.kind === 'gold' || ns?.kind === 'silver' || r.exposure.currency === 'XAU') return '商品或ETF'
  return OTHER_SLICE
}

function keyOf(view: CompositionView, v: ValuedRow, vol: Readonly<Record<string, VolReading | undefined>>, prices: Readonly<Record<string, PriceInfo | undefined>>): string {
  if (v.cash) return CASH_SLICE
  if (view === 'theme') return v.row.riskTags[0]?.trim() || UNTAGGED_SLICE
  if (view === 'vol') {
    const r = v.symbol ? vol[v.symbol] : undefined
    return r?.state === 'ok' ? VOL_TIER_LABEL[r.tier] : NO_VOL_SLICE
  }
  return assetClassOf(v, prices)
}

const FIXED_TONE: Record<string, string> = { [CASH_SLICE]: 'cash', [OTHER_SLICE]: 'other', [NO_VOL_SLICE]: 'none', [UNTAGGED_SLICE]: 'none' }
const VOL_TONE: Record<string, string> = { [VOL_TIER_LABEL.low]: '1', [VOL_TIER_LABEL.mid]: '3', [VOL_TIER_LABEL.high]: '6' }

/** 一位小数百分比，最大余数法让各片相加正好 100.0 */
export function roundedPercents(values: readonly number[]): string[] {
  const total = values.reduce((a, b) => a + b, 0)
  if (!(total > 0)) return values.map(() => '0.0')
  const raw = values.map(v => (v / total) * 1000)
  const floors = raw.map(Math.floor)
  let left = 1000 - floors.reduce((a, b) => a + b, 0)
  const order = raw.map((r, i) => ({ i, rem: r - floors[i] })).sort((a, b) => b.rem - a.rem)
  for (const o of order) {
    if (left <= 0) break
    floors[o.i]++
    left--
  }
  return floors.map(t => `${Math.floor(t / 10)}.${t % 10}`)
}

/**
 * 切片：按金额从大到小；暂无、现金、其他放最后。低于 2% 的切片（现金除外）至少有两片时并成「其他」。
 * 主题只取每行第一个主题，保证各片相加 100%。
 */
export function buildSlices(
  view: CompositionView,
  rows: readonly ValuedRow[],
  vol: Readonly<Record<string, VolReading | undefined>> = {},
  prices: Readonly<Record<string, PriceInfo | undefined>> = {},
): Slice[] {
  const sums = new Map<string, number>()
  for (const v of rows) {
    const k = keyOf(view, v, vol, prices)
    sums.set(k, (sums.get(k) ?? 0) + v.usd)
  }
  const total = [...sums.values()].reduce((a, b) => a + b, 0)
  if (!(total > 0)) return []
  let entries = [...sums.entries()].map(([key, usd]) => ({ key, usd, members: [key] }))
  // 现金单列，再小也不并
  const small = entries.filter(e => e.usd / total < SMALL_SLICE && e.key !== OTHER_SLICE && e.key !== CASH_SLICE)
  if (small.length >= 2) {
    const smallKeys = new Set(small.map(e => e.key))
    const existing = entries.find(e => e.key === OTHER_SLICE)
    const merged = {
      key: OTHER_SLICE,
      usd: small.reduce((a, e) => a + e.usd, 0) + (existing?.usd ?? 0),
      members: [...(existing ? [OTHER_SLICE] : []), ...small.map(e => e.key)],
    }
    entries = [...entries.filter(e => !smallKeys.has(e.key) && e.key !== OTHER_SLICE), merged]
  }
  const rank = (k: string): number => (k === CASH_SLICE ? 2 : k === OTHER_SLICE ? 3 : k === NO_VOL_SLICE ? 1 : 0)
  entries.sort((a, b) => rank(a.key) - rank(b.key) || b.usd - a.usd)
  const pcts = roundedPercents(entries.map(e => e.usd))
  let cat = 0
  return entries.map((e, i) => {
    const tone = FIXED_TONE[e.key] ?? (view === 'vol' ? VOL_TONE[e.key] : undefined) ?? String((cat++ % 8) + 1)
    return { key: e.key, label: e.key, usd: e.usd, share: e.usd / total, pctText: pcts[i], members: e.members, tone }
  })
}

/** 口径说明：几行按现价、几行按记录金额 */
export function basisCounts(rows: readonly ValuedRow[]): { market: number; recorded: number } {
  return {
    market: rows.filter(r => r.basis === 'market').length,
    recorded: rows.filter(r => r.basis === 'recorded').length,
  }
}
