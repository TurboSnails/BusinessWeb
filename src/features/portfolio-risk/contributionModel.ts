import { seriesFor } from './priceSeries'
import { replay, type Series } from './replay'
import { convertedInputs } from './replayFx'
import type { Portfolio } from './types'
import { volatility, type VolatilityResult } from './volatility'

type Bundle = { prices: Record<string, Series>; fx?: Parameters<typeof convertedInputs>[4]; fallback?: string[] }
const DAY = 86400000

// 波动率为零仍可能发生回撤，如每日等比例缓跌。按可用行情选行，不依赖贡献占比。
function buyHold(portfolio: Portfolio, series: Map<string, Series>, vol: VolatilityResult) {
  const {common, annual} = vol
  if (annual === null || common.some((d,i)=>i && Date.parse(d)-Date.parse(common[i-1])>21*DAY)) return null
  const aligned = new Map<string, Series>()
  for (const {key,own} of vol.rows) {
    if (own === null) continue
    const s = series.get(key)!
    const index = new Map(s.dates.map((d,i)=>[d,s.values[i]]))
    aligned.set(key,{dates:common,values:common.map(day=>index.get(day)!)})
  }
  return replay(portfolio,aligned,common[0],common[common.length-1])
}

export function contributionModel(portfolio: Portfolio, raw: unknown, days: number, withFx: boolean) {
  const data = raw as Bundle
  if (!data?.prices || typeof data.prices !== 'object' || Array.isArray(data.prices)) throw Error('行情文件无效')
  const end = portfolio.asOf
  const start = new Date(Date.parse(end)-days*DAY).toISOString().slice(0,10)
  const local = seriesFor(portfolio,data.prices)
  const inputs = withFx ? convertedInputs(portfolio,local,start,end,data.fx ?? {},'recent') : {portfolio,series:local}
  const vol = volatility(inputs.portfolio,inputs.series,start,end)
  for (const row of vol.rows) {
    if (withFx && !inputs.series.has(row.key) && (local.has(row.key) || row.key.endsWith(':现金')))
      row.reason = '区间汇率缺失，未纳入计算'
  }
  if (vol.annual !== null) {
    const sum = vol.rows.reduce((s,r)=>s+(r.contribution??0),0)
    const shares = vol.rows.reduce((s,r)=>s+(r.share??0),0)
    if (!Number.isFinite(vol.annual) || !Number.isFinite(sum) || Math.abs(sum-vol.annual)>1e-8 ||
        (vol.annual>=1e-12 && Math.abs(shares-1)>1e-8)) throw Error('波动贡献无法核对')
  }
  const fallback = Array.isArray(data.fallback) ? new Set(data.fallback.map(key=>data.prices[key]).filter(Boolean)) : new Set()
  return {
    vol, history: buyHold(inputs.portfolio,inputs.series,vol),
    fallback:[...local].filter(([,s])=>fallback.has(s)).map(([k])=>k),
    stale: !!vol.to && Date.parse(end)-Date.parse(vol.to)>7*DAY,
  }
}
