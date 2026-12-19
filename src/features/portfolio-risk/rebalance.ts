import { validPercent } from './healthModel'
import { cnCode } from './cnCode'
import type { Holding, Portfolio } from './types'
import { seriesFor } from './priceSeries'
import { volatility } from './volatility'
import { replay, type Series } from './replay'

export type Trade = Pick<Holding,'currency'|'symbol'> & {target:string}
export const idOf = ({symbol,currency}:Pick<Holding,'currency'|'symbol'>) => currency+':'+symbol
export function normalizeSymbol(raw:string,currency:Holding['currency']) {
  const text=raw.trim().normalize('NFKC').toUpperCase()
  if (currency==='CNY') return cnCode(text)
  if (currency==='HKD') return /^\d{1,5}(\.HK)?$/.test(text)?text.split('.')[0].padStart(5,'0'):null
  return /^[A-Z][A-Z0-9.-]{0,14}$/.test(text)?text:null
}

// 未调整的持仓保持原始分值，避免把展示百分比的舍入误差算成一笔交易。
export function simulate(base:Portfolio,edits:Trade[]):Portfolio {
  const holdings=new Map(base.holdings.map(h=>[idOf(h),h]))
  const seen=new Set<string>()
  for (const trade of edits) {
    const id=idOf(trade)
    if (!trade.symbol || seen.has(id)) throw Error('证券代码为空或重复。')
    seen.add(id)
    if (!validPercent(trade.target)) throw Error('目标占比应在 0 到 100 之间，最多两位小数。')
    const bps=BigInt(Math.round(Number(trade.target)*100))
    const value=(base.total*bps+5000n)/10000n
    if (bps>0n && !value) throw Error('目标金额不足一分，请提高目标占比。')
    if (!value) holdings.delete(id)
    else holdings.set(id,{currency:trade.currency,symbol:trade.symbol,value})
  }
  const next=[...holdings.values()]
  const cash=base.total-next.reduce((sum,h)=>sum+h.value,0n)
  if (cash<0n) throw Error('目标持仓超过总资产，请降低占比或先调低其他持仓。')
  return {holdings:next,cash,total:base.total,asOf:base.asOf}
}

// 取前后两组证券的共同交易日，防止卖掉缺行情的证券后，比较窗口或覆盖率发生变化。
export function compareHistory(a:Portfolio,b:Portfolio,raw:unknown) {
  const prices=(raw as {prices?:Record<string,Series>})?.prices
  if (!prices || a.asOf!==b.asOf) return null
  const both={asOf:a.asOf,holdings:[...a.holdings,...b.holdings],cash:a.cash+b.cash,total:a.total+b.total}
  const series=seriesFor(both,prices)
  const start=new Date(Date.parse(a.asOf)-365*86400000).toISOString().slice(0,10)
  const {unknown,annual,common}=volatility(both,series,start,a.asOf)
  const first=common[0],last=common[common.length-1]
  if (unknown>0 || annual===null || !last || Date.parse(a.asOf)-Date.parse(last)>7*86400000) return null
  const aligned=new Map<string,Series>()
  for (const [key,s] of series) {
    const map=new Map(s.dates.map((day,i)=>[day,s.values[i]]))
    aligned.set(key,{dates:common,values:common.map(day=>map.get(day)!)})
  }
  function drawdown(p:Portfolio) {
    if (!p.holdings.length) return 0
    const result=replay(p,aligned,first,last)
    return result.unknown>0?null:result.drawdown
  }
  const before=drawdown(a),after=drawdown(b)
  return before===null || after===null?null:{before,after,first,last}
}
