import { previousTradingDay } from '../../../scripts/lib/trading-calendar.mjs'
import type { PriceSeries } from './modelPortfolio'

export type Quotes = { asOf: string; prices: Record<string, number>; previousClose?: Record<string, number> }
export type OwnerMarks = ReturnType<typeof ownerMarks>

export function isCompleteQuote(value: unknown, codes: string[]): value is Quotes {
  const q = value as Quotes | null
  return typeof q?.asOf === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(q.asOf) &&
    codes.every(c => Number.isFinite(q.prices?.[c]) && q.prices[c] > 0)
}

// 公开组合按真实美元价格、固定整股数计价。日线只取所有证券和两项基准都齐全的交易日。
// 盘中报价只在内存中追加，不修改历史行情、风险模型或建仓成本。
export function ownerMarks(entry: Quotes, history: Record<string, PriceSeries>, latest: unknown) {
  const codes = Object.keys(entry.prices)
  const start = entry.asOf.slice(0, 10)
  const book: Record<string, { dates: string[]; adjClose: number[] }> = {}
  const byDay = new Map<string, Record<string, number>>()
  for (const code of codes) {
    book[code] = { dates: [], adjClose: [] }
    const series = history[code]
    if (!series?.close) continue
    for (let i = series.dates.length - 1; i >= 0 && series.dates[i] >= start; i--) {
      const day = series.dates[i]
      const row = byDay.get(day) ?? {}
      row[code] = series.close[i]
      byDay.set(day, row)
    }
  }
  const days = [...byDay.keys()].filter(d => codes.every(c => byDay.get(d)![c] > 0)).sort()
  const lastClose = days.at(-1)
  const quote = isCompleteQuote(latest, codes) && latest.asOf > entry.asOf &&
    (!lastClose || latest.asOf.slice(0, 10) > lastClose) ? latest : null
  const opening = days[0] === start || quote?.asOf.startsWith(start) ? entry.prices : undefined
  function append(day: string, prices: Record<string, number>) {
    for (const code of codes) {
      book[code].dates.push(day)
      book[code].adjClose.push(prices[code])
    }
  }
  if (!opening) append(start, entry.prices)
  for (const day of days) append(day, byDay.get(day)!)
  if (quote) append(quote.asOf.slice(0, 10), quote.prices)
  const prices = quote?.prices ?? (lastClose ? byDay.get(lastClose)! : entry.prices)
  const label = quote ? '腾讯行情 · 美东 ' + quote.asOf : lastClose ? '美股收盘 · ' + lastClose : '暂按建仓价 · 美东 ' + entry.asOf
  const asOf = quote?.asOf ?? lastClose ?? entry.asOf
  const hasMark = !!(quote || lastClose)
  const entryDay = asOf.startsWith(start)
  // 盘中用同批行情的昨收，不能拿可能已过期的日线冒充昨收。收盘后用相邻交易日，
  // 中间有缺项时仅返回上一交易日实际取得的价格，不把多日盈亏算成一天。
  const previousDay = lastClose && previousTradingDay('us', lastClose)
  const previous = quote ? quote.previousClose : previousDay ? byDay.get(previousDay) : null
  const dayBase = !hasMark ? null : entryDay ? entry.prices : previous ?? null
  return { book, opening, prices, label, asOf, hasMark, entryDay, dayBase, start }
}
