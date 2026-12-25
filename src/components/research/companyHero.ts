// 公司页重点块的取舍：哪些数可以当结论突出，哪些只能淡化或只写文字。
// 只决定「怎么显示」：情景、价格、新旧判断都来自现有函数，盈亏比与 2:1 门槛沿用全站同一算式。
import type { ScenarioPrice } from '../../data/scenarioPrice'
import { outdatedReason, type ReportFreshness } from '../../features/signals/reportFreshness'
import { formatMoneyAmount, type HeaderScenarioBundle, type ScenarioEntry } from './scenarioPrices'

const pointOf = (e: ScenarioEntry | undefined): number | undefined => (e?.parsed.kind === 'point' ? e.parsed.value : undefined)

export interface HeroOdds {
  /** 基准价 ÷ 现价 − 1 */
  toBase: number
  /** 悲观价 ÷ 现价 − 1 */
  toBear: number
  /** （基准 − 现价）÷（现价 − 悲观）；现价不在两者之间时没有意义，为 null */
  ratio: number | null
  /** （基准 + 2 × 悲观）÷ 3 */
  threshold: number
  /** 还要跌多少才到便宜价；已经到了就是 0 或负数 */
  drop: number
  /** 没有盈亏比时的原因 */
  note?: string
}

/**
 * full：区间条照常，赔率可以突出；muted：区间条淡化，不给赔率；
 * text：三档只写数字，不画条也不给赔率；none：没有情景价。
 */
export interface HeroScenario {
  mode: 'full' | 'muted' | 'text' | 'none'
  reason?: string
  odds?: HeroOdds
}

export interface HeroScenarioInput {
  bundle: HeaderScenarioBundle
  /** 页首现价；交易状态待核或缺价时为空 */
  price?: number
  priceStale?: boolean
  /** 现价币种 */
  quoteCurrency?: string
  /** 原研究情景：情景价自带的币种以它为准 */
  scenarios?: { price: ScenarioPrice }[] | null
  freshness?: ReportFreshness
  freshnessStatus?: 'loading' | 'ready' | 'failed'
  noteDate?: string
  /** 综合估值的时点类型；undated：没有兑现日 */
  timing?: 'present' | 'future' | 'undated'
}

const CURRENCY_NAME: Record<string, string> = { USD: '美元', HKD: '港元', CNY: '人民币', GBP: '英镑', GBp: '便士', GBX: '便士', EUR: '欧元', JPY: '日元', TWD: '新台币' }
export const currencyName = (c: string): string => CURRENCY_NAME[c] ?? c

/** 这套情景早于最近财报的原因：笔记情景按笔记日判断，其余按原研究日（与「几套估值怎么看」同一规则） */
export function heroOutdated(source: HeaderScenarioBundle['source'], freshness: ReportFreshness | undefined, noteDate?: string): string | undefined {
  return freshness && outdatedReason(freshness, source === 'note' ? noteDate : undefined)
}

/** 财报数据没读到，且这家公司因此判断不出研究新旧 */
export function reportUnread(freshness: ReportFreshness | undefined, status: HeroScenarioInput['freshnessStatus']): boolean {
  return status === 'failed' && (freshness === undefined || freshness.kind === 'unknown')
}

export function heroScenario(input: HeroScenarioInput): HeroScenario {
  const { bundle, price, priceStale, quoteCurrency, scenarios, freshness, freshnessStatus, noteDate, timing } = input
  const { bear, base, bull } = bundle.triple
  const drawable = [bear, base, bull].map(e => !!e && e.parsed.kind !== 'none')
  if (!drawable.some(Boolean)) return { mode: 'none' }
  if (bundle.source === 'valuation-unreliable') {
    return { mode: 'text', reason: (bundle.unreliableReasons ?? []).map(r => r.short).join('；') || '估值输入待核' }
  }
  const scenarioCurrency = bundle.source === 'research'
    ? scenarios?.find(s => s.price.status === 'ok' && s.price.currency)?.price.currency ?? undefined
    : bundle.currency
  if (quoteCurrency && scenarioCurrency && scenarioCurrency !== quoteCurrency) {
    return { mode: 'text', reason: `情景价按${currencyName(scenarioCurrency)}计，现价按${currencyName(quoteCurrency)}计，没有换算，不算赔率` }
  }
  if (!drawable.every(Boolean)) return { mode: 'text', reason: '三档情景不全，不画区间，不算赔率' }
  if (!price) return { mode: 'text', reason: '没有可用的现价，不算赔率' }
  const basePoint = pointOf(base)
  const bearPoint = pointOf(bear)
  // 与决策信号同一条口径检查：差 10 倍以上多半是单位不同
  if (basePoint !== undefined && (basePoint < price * 0.1 || basePoint > price * 10)) {
    return { mode: 'text', reason: '情景价与现价相差 10 倍以上，单位可能不同，不算赔率' }
  }
  const outdated = !!heroOutdated(bundle.source, freshness, noteDate)
  // 没有兑现日就不能和今天的价格比：只列三个价，不画现价位置
  if (timing === 'undated' && bundle.source === 'valuation') {
    return { mode: 'text', reason: `没有兑现日，不和现价比较，不算涨跌幅与盈亏比${outdated ? '；情景也早于最近财报，只作参考' : ''}` }
  }
  if (outdated) return { mode: 'muted', reason: '财报前的情景，只作参考，不算赔率' }
  if (freshnessStatus === 'loading') return { mode: 'muted', reason: '正在核对最近财报日，核对后再显示赔率' }
  if (reportUnread(freshness, freshnessStatus)) return { mode: 'muted', reason: '财报日期没读到，无法确认研究是否过期，情景只作参考' }
  if (priceStale) return { mode: 'muted', reason: '现价已过期，重新取价后再看赔率' }
  if (bundle.price !== undefined && Math.abs(bundle.price / price - 1) > 0.005) {
    return { mode: 'muted', reason: `估值记录用的价格是 ${formatMoneyAmount(bundle.price, bundle.currency)}，与页首现价不同，先核对再看赔率` }
  }
  if (basePoint === undefined || bearPoint === undefined || basePoint <= bearPoint) return { mode: 'full', reason: '情景价是区间，不算盈亏比' }
  const between = price > bearPoint && price < basePoint
  return {
    mode: 'full',
    odds: {
      toBase: basePoint / price - 1,
      toBear: bearPoint / price - 1,
      ratio: between ? (basePoint - price) / (price - bearPoint) : null,
      threshold: (basePoint + 2 * bearPoint) / 3,
      drop: 1 - (basePoint + 2 * bearPoint) / 3 / price,
      ...(between ? {} : { note: price >= basePoint ? '现价已到或高于基准，没有盈亏比' : '现价已到或低于悲观，情景待重估' }),
    },
  }
}

export interface HeroStatus { text: string; tone: 'good' | 'warn' | 'none' }

export function heroStatus(freshness: ReportFreshness | undefined, status: 'loading' | 'ready' | 'failed' = 'ready'): HeroStatus {
  if (status === 'loading') return { text: '正在核对', tone: 'none' }
  switch (freshness?.kind) {
    case 'current': return { text: '已含最近财报', tone: 'good' }
    case 'note': return { text: '评级已按笔记更新', tone: 'warn' }
    case 'stale': return { text: '财报后未更新', tone: 'warn' }
    default: return status === 'failed' ? { text: '财报日期没读到，无法确认', tone: 'warn' } : { text: '没查到财报日，未核对', tone: 'none' }
  }
}

/** 「条件关注（好公司，当前价赔率不足）」→ 档位与说明（「赔率不足」换成大白话）；拆不开就整句当档位 */
export function splitRating(rating: string): { label: string; note?: string } {
  const m = rating.trim().match(/^([^（(；;：:]{1,14})[（(](.+)[）)]$/)
  return m ? { label: m[1].trim(), note: m[2].trim().replace('当前价赔率不足', '现在还不够便宜') } : { label: rating.trim() || '未评级' }
}

/** 大数字：整数部分与小数部分分开，币种符号在前或在后 */
export function splitPrice(price: number, currency?: string): { prefix: string; whole: string; fraction: string; suffix: string } {
  const [whole, fraction] = price.toLocaleString('en-US', { maximumFractionDigits: 2 }).split('.')
  const prefix = currency === 'USD' ? '$' : currency === 'HKD' ? 'HK$' : ''
  return { prefix, whole, fraction: fraction ? `.${fraction}` : '', suffix: prefix || !currency ? '' : currency === 'CNY' ? '元' : currency }
}

/** +19.9% / −21.3%；四舍五入为 0 时不带符号 */
export function signedPct(v: number): string {
  const n = Math.abs(v * 100).toFixed(1)
  return n === '0.0' ? '0.0%' : `${v > 0 ? '+' : '−'}${n}%`
}
