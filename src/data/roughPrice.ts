// 电脑粗算的便宜价：还没按最新财报细看过的公司，用同一把尺子（它自己过去四个年底的市盈率 × 最近十二个月盈利）先量一量。
// 规则、系数怎么来的见 scripts/lib/rough-price.mjs；数据由 scripts/build-rough-price.mjs 每季财报出齐后手动更新。误差常有两成，只用来告诉人大概、挑出先看谁。
import type { Company } from './companies'
import rough from './roughPrice.json'
import splits from './companySplits.json'
import type { SplitTable } from './splitAdjust'

/** loss 最近一年没赚钱 / years 过去几年盈利不稳 / spike 利润突然太高 / slump 利润塌了 */
export type RoughMiss = 'loss' | 'years' | 'spike' | 'slump'
/** gate：到这个价才大概算便宜；period：用到哪一期财报 */
export type RoughPrice = { period: string } & ({ gate: number; why?: undefined } | { gate?: undefined; why: RoughMiss })

interface RoughItem { g?: number; why?: string; /** 最近十二个月每股盈利（报价币种）；亏损没有 */ e?: number; d: string }
interface RoughFile { basis: Partial<Record<'cn' | 'hk' | 'us' | 'adr', string>>; items: Record<string, RoughItem> }
type Quoted = Pick<Company, 'market' | 'code' | 'marketRefresh'>
const MAX_AGE_DAYS = 200

/** 找到这家的粗算；粗算以后又送股、拆股的给出折算比例；财报太旧（超过二百天）就不再用 */
function itemOf(c: Quoted, file: RoughFile, table: SplitTable): { item: RoughItem; factor: number } | undefined {
  const item = file.items[`${c.market}:${c.code}`], day = c.marketRefresh?.priceDate
  if (!item || !day || (Date.parse(day) - Date.parse(item.d)) / 86400e3 > MAX_AGE_DAYS) return undefined
  const venue = c.market === 'ndx' ? 'us' : c.market, since = file.basis[venue]
  const factor = since ? (table[`${venue}:${c.code}`] ?? []).filter(([d]) => d > since && d <= day).reduce((f, [, n]) => f * n, 1) : 1
  return { item, factor }
}

const FILE = rough as unknown as RoughFile, TABLE = splits as unknown as SplitTable

export function roughPriceOf(c: Quoted, file: RoughFile = FILE, table: SplitTable = TABLE): RoughPrice | undefined {
  const at = itemOf(c, file, table)
  if (at?.item.g) return { period: at.item.d, gate: Number((at.item.g / at.factor).toPrecision(4)) }
  return at?.item.why ? { period: at.item.d, why: at.item.why as RoughMiss } : undefined
}

/** 股价是过去一年利润的几倍：按财报自己算（去掉离谱的一季）；没有财报数的才用行情商的。最近一年没赚钱、或行情商的和财报对不上，不写 */
export function pastYearPeOf(c: Quoted, file: RoughFile = FILE, table: SplitTable = TABLE): number | undefined {
  const mr = c.marketRefresh, at = itemOf(c, file, table)
  if (!mr || !(mr.price > 0) || at?.item.why === 'loss') return undefined
  if (at?.item.e) return mr.price / (at.item.e / at.factor)
  return mr.trailingPE && mr.trailingPE > 0 ? mr.trailingPE : undefined
}
