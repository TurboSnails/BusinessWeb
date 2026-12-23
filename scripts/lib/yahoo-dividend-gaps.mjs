// 雅虎漏记的分红。2026-12-22 雅虎美股整天空值，当天除息的 BIL、KMLM 分红事件也一起丢了，
// 复权价没有下调，KMLM 会凭空「跌」4.5%。月末结算写进前推记录后不能改，所以读价时就补。
// 只在来源还没调整时补；雅虎以后补上分红，这里自动不再起作用。确认来源修好后可以删掉对应行。
export const MISSING_DIVIDENDS = Object.freeze([
  { symbol: 'KMLM', exDate: '2026-12-22', amount: 1.4495, source: 'https://stockanalysis.com/etf/kmlm/dividend/' },
  { symbol: 'BIL', exDate: '2026-12-22', amount: 0.31876, source: 'https://stockanalysis.com/etf/bil/dividend/' },
])

/** points：按日期升序的 [{ day, close, adjusted }]；返回同序的复权价。前后两天的「复权价 ÷ 原价」相同，说明这笔分红没算进去。 */
export function repairAdjusted(symbol, points, missing = MISSING_DIVIDENDS) {
  const out = points.map(p => p.adjusted)
  for (const { exDate, amount } of missing.filter(m => m.symbol === symbol)) {
    const next = points.findIndex(p => p.day >= exDate)
    const prev = points[next - 1]
    if (next < 1 || !(prev.close > amount) || !(points[next].close > 0)) continue
    const factor = 1 - amount / prev.close
    const applied = (prev.adjusted / prev.close) / (points[next].adjusted / points[next].close)
    if (applied < (1 + factor) / 2) continue
    for (let i = 0; i < next; i += 1) out[i] *= factor
  }
  return out
}
