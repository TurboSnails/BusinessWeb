// 研究持仓的历史波动分档：只用仓库里已有的价格（public/data/portfolio-prices，复权收盘价），没有就「暂无」，不拿相似标的顶替。
// 波动 = 最近约一年（252 个交易日）日对数收益的样本标准差 × √252。分档描述的是过去的价格起伏，不预测未来，也不是买卖建议。
import { candidateVenue } from './exposure'
import { CRYPTO_PRICE_SYMBOL, nonSecurityOfText } from './researchImport'
import type { ResearchPosition } from './types'

export type VolTier = 'low' | 'mid' | 'high'
export const VOL_TIER_LABEL: Record<VolTier, string> = { low: '低', mid: '中', high: '超高' }

/** 分档线（年化）：<25% 低，25%–50% 中，≥50% 超高。参考：近一年标普500 ETF 约 15%。 */
export const VOL_TIER_BOUNDS = { mid: 0.25, high: 0.5 } as const
export const VOL_WINDOW = 252
/** 少于这么多个日收益就不算（新上市或数据太短） */
export const VOL_MIN_RETURNS = 120

export function volTier(vol: number): VolTier {
  if (vol >= VOL_TIER_BOUNDS.high) return 'high'
  if (vol >= VOL_TIER_BOUNDS.mid) return 'mid'
  return 'low'
}

/** 7×24 交易、按自然日出日线的价格文件（加密资产，如 BTC-USD）：一年约 365 个日收益 */
export function isCalendarDaySymbol(symbol: string): boolean {
  return /-USD$/.test(symbol)
}

/** 最近 window 个日收益的年化波动（× √periodsPerYear）；数据不够返回 null */
export function annualizedVolatility(
  prices: readonly number[],
  window = VOL_WINDOW,
  periodsPerYear = 252,
): { vol: number; returns: number } | null {
  const tail = prices.slice(-(window + 1))
  const rets: number[] = []
  for (let i = 1; i < tail.length; i++) {
    const a = tail[i - 1]
    const b = tail[i]
    if (!(a > 0) || !(b > 0)) continue
    rets.push(Math.log(b / a))
  }
  if (rets.length < VOL_MIN_RETURNS) return null
  const mean = rets.reduce((s, x) => s + x, 0) / rets.length
  const variance = rets.reduce((s, x) => s + (x - mean) ** 2, 0) / (rets.length - 1)
  return { vol: Math.sqrt(variance * periodsPerYear), returns: rets.length }
}

/**
 * 研究持仓 → 价格文件的代码（portfolio-prices 用 Yahoo 写法：BRK.B → BRK-B）。
 * 美股按代码；没有代码的加密资产行按标签认币种（比特币 / BTC → BTC-USD），其余没有价格文件。
 */
export function priceSymbolOf(row: Pick<ResearchPosition, 'instrument' | 'candidateRef'> & { label?: string }): string | null {
  const ref = row.instrument ?? (row.candidateRef ? { market: candidateVenue(row.candidateRef.market), code: row.candidateRef.code } : null)
  if (!ref) {
    const hit = row.label ? nonSecurityOfText(row.label) : null
    return hit?.kind === 'crypto' ? CRYPTO_PRICE_SYMBOL[hit.key.slice('crypto:'.length)] ?? null : null
  }
  if (ref.market !== 'us') return null
  return ref.code.trim().toUpperCase().replace(/\./g, '-')
}

export type VolReading =
  | { state: 'ok'; vol: number; tier: VolTier; asOf: string; returns: number }
  | { state: 'none' }

export function readingFromSeries(
  series: { dates: readonly string[]; adjClose: readonly number[] } | undefined,
  calendarDays = false,
): VolReading {
  if (!series || !series.dates.length) return { state: 'none' }
  // 自然日序列（加密资产）：最近 365 个日收益、按 √365 年化，和美股的「近一年」同一时长
  const v = calendarDays ? annualizedVolatility(series.adjClose, 365, 365) : annualizedVolatility(series.adjClose)
  if (!v) return { state: 'none' }
  // 分档按页面显示的一位小数百分比判断，免得显示 25.0% 却分在「低」
  return { state: 'ok', vol: v.vol, tier: volTier(Math.round(v.vol * 1000) / 1000), asOf: series.dates[series.dates.length - 1], returns: v.returns }
}
