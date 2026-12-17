import { cnCode } from './cnCode'
import type { Portfolio } from './types'
import type { Series } from './replay'

export function seriesFor(portfolio:Portfolio, prices:Record<string,Series>) {
  const series = new Map<string,Series>()
  for (const h of portfolio.holdings) {
    const code = h.currency==='CNY' ? cnCode(h.symbol)
      : h.currency==='HKD' && /^\d{1,5}(\.HK)?$/i.test(h.symbol) ? h.symbol.split('.')[0].padStart(5,'0')
      : h.symbol.toUpperCase().replace(/[./]/g,'-')
    const row = code && prices[h.currency+':'+code]
    if (row) series.set(h.currency+':'+h.symbol,row)
  }
  return series
}
