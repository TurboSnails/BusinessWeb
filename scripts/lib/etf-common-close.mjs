import { isTradingDay, latestReadySession, marketDate, usCloseTime } from './trading-calendar.mjs'

// 月初还没有本月收益时，价格缓存仍然有观测日。只取全部成员都实际有有效收盘价的一天。
export function commonClose(prices, symbols, now, previous) {
  const cutoff = latestReadySession('us', now, usCloseTime(marketDate('us', now)))
  const days = symbols.map(symbol => {
    const valid = new Set()
    for (const [date, value] of prices[symbol] ?? []) {
      if (Number.isFinite(value) && value > 0 && typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)
        && date <= cutoff && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().startsWith(date)
        && isTradingDay('us', date)) valid.add(date)
    }
    if (!valid.size) throw new Error(`${symbol} 无有效收盘价，保留原记录`)
    return valid
  })
  const close = [...(days[0] ?? [])].filter(date => days.every(set => set.has(date))).sort().at(-1)
  if (!close || (previous && close < previous)) throw new Error('ETF 共同收盘日缺失或倒退，保留原记录')
  return close
}
