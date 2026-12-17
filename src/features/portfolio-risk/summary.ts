import type { Breakdown, Catalog, Portfolio } from './types'
import { analyze } from './analyze'

export const pct = (fraction: number) => fraction > 1e-10 && fraction < 0.00005
  ? '<0.01%' : (fraction * 100).toFixed(2) + '%'

export function summarizeRisk(portfolio: Portfolio, catalog: Catalog, mergeMarkets = true) {
  const result = analyze(portfolio, catalog, mergeMarkets)
  const { companies, sectors, unknown, cash, unclassified } = result
  const known = companies.reduce((sum,c)=>sum+c.weight,0)
  const classified = sectors.reduce((sum,s)=>sum+s.weight,0)
  if (![known,classified,unknown,cash,unclassified].every(v=>Number.isFinite(v) && v>=-1e-10) ||
      Math.abs(known+unknown+cash-1)>1e-8 || Math.abs(classified+unclassified-known)>1e-8) {
    throw new Error('持仓权重无法核对')
  }
  const repeated = companies.filter(c=>c.sources.length>1)
  const multiWeight = repeated.reduce((sum,c)=>sum+c.weight,0)
  const topFive = companies.slice(0,5).reduce((sum,c)=>sum+c.weight,0)
  return { ...result, known, classified, repeated, multiWeight, topFive }
}
export type RiskSummary = ReturnType<typeof summarizeRisk>

// 两条来源分别投向同一公司时，按较小的账户权重统计共同部分。
// 只比较两条来源，不将不同配对的结果相加。
export function overlap(result: Breakdown, first: string, second: string) {
  if (first===second) return []
  return result.companies.flatMap(c=>{
    const weights = [first,second].map(key=>c.sources.find(s=>s.currency+':'+s.symbol===key)?.weight??0)
    const weight = Math.min(...weights)
    return weight>0 ? [{ company:c, weight }] : []
  }).sort((a,b)=>b.weight-a.weight)
}
