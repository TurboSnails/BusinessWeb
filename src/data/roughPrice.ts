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

interface RoughFile { basis: Partial<Record<'cn' | 'us', string>>; items: Record<string, { g?: number; why?: string; d: string }> }
const MAX_AGE_DAYS = 200

/** 粗算以后又送股、拆股的，按除权日折算；财报太旧（超过二百天）就不再用 */
export function roughPriceOf(c: Pick<Company, 'market' | 'code' | 'marketRefresh'>, file: RoughFile = rough as unknown as RoughFile, table: SplitTable = splits as unknown as SplitTable): RoughPrice | undefined {
  const item = file.items[`${c.market}:${c.code}`], day = c.marketRefresh?.priceDate
  if (!item || !day || (Date.parse(day) - Date.parse(item.d)) / 86400e3 > MAX_AGE_DAYS) return undefined
  if (!item.g) return item.why ? { period: item.d, why: item.why as RoughMiss } : undefined
  const venue = c.market === 'cn' ? 'cn' : 'us', since = file.basis[venue]
  const factor = since ? (table[`${venue}:${c.code}`] ?? []).filter(([d]) => d > since && d <= day).reduce((f, [, n]) => f * n, 1) : 1
  return { period: item.d, gate: Number((item.g / factor).toPrecision(4)) }
}
