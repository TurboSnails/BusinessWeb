// 每日目标仅供并行模拟。收益段用上个收盘已成交的仓位，收盘再执行昨日目标。
export const POLICY_IDS = ['half', 'dynamic', 'trend', 'both']
export const COST_BP = 10

export function policyWeights(peak, trendOk) {
  if (!Number.isFinite(peak) || peak < 0 || peak > 1 || typeof trendOk !== 'boolean') return null
  const half = peak >= 0.4 ? 0.5 : 1
  const dynamic = peak >= 0.6 ? 0.25 : peak >= 0.5 ? 0.5 : peak >= 0.4 ? 0.75 : 1
  return { half, dynamic, trend: trendOk ? 1 : half, both: trendOk ? 1 : dynamic }
}

export function countVotes(base, extra) {
  const n = base.n + extra.replaceAll('-', '').length
  const hits = base.hits + extra.replace(/[^1]/g, '').length
  return { n, hits, share: hits / n }
}

export function simulatePath(rows, id, fee = COST_BP, fixed = null) {
  let nav = 1, high = 1, maxDD = 0, exposure = 0, turnover = 0, weight = fixed ?? 1
  let trades = 0, missedUp = 0, avoidedDown = 0
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i], prev = rows[i - 1]
    const target = fixed ?? (row.gap ? weight : prev.weights?.[id] ?? weight)
    const trade = Math.abs(target - weight)
    const ret = row.close / prev.close - 1
    exposure += weight
    if (trade) trades++
    if (ret > 0) missedUp += (1 - weight) * ret
    else avoidedDown -= (1 - weight) * ret
    nav *= (1 + weight * ret) * (1 - trade * fee / 10000)
    turnover += trade
    weight = target
    high = Math.max(nav, high)
    maxDD = Math.min(maxDD, nav / high - 1)
  }
  if (rows.length < 2) return null
  return { total: nav - 1, maxDD, exposure: exposure / (rows.length - 1), turnover, trades, weight, missedUp, avoidedDown }
}
