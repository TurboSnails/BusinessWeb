import { isCalendarDate } from '../../utils/datasetEnvelope'
import { object } from './structure'
import type { Metric, Point } from './types'

// The monthly leaderboard uses an exact calendar month. Weekly history is a
// separate series of four-week spreads, never a backfill of that leaderboard.
export function techRotation(raw:unknown, day:string):Metric[] {
  const file = object(raw)
  const { dates, funds } = object(file.weekly)
  if (file.benchmark !== 'QQQ' || !Array.isArray(dates) ||
      dates.some((d,i)=>!isCalendarDate(d) || (i && d<=dates[i-1]))) return []
  const quote = (symbol:string) => {
    const {start,v} = object(object(funds)[symbol])
    if (typeof start!=='number' || !Number.isInteger(start) || start<0 ||
        !Array.isArray(v) || v.length+start!==dates.length) return
    return (i:number) => {
      const x:unknown = v[i-start]
      return typeof x==='number' && Number.isFinite(x) && x>0 ? x : undefined
    }
  }
  const base = quote('QQQ')
  if (!base) return []
  const result:Metric[] = []
  for (const symbol of ['SMH','IGV','FDN','XLK']) {
    const value = quote(symbol)
    if (!value) continue
    const points:Point[] = []
    for (let i=4; i<dates.length && dates[i]<=day; i++) {
      const days = (Date.parse(dates[i])-Date.parse(dates[i-4]))/86400000
      const a = value(i-4), b = value(i), c = base(i-4), d = base(i)
      if (days<22 || days>34 || !a || !b || !c || !d) continue
      const spread = (b/a-d/c)*100
      if (Number.isFinite(spread)) points.push([dates[i],spread])
    }
    if (points.length) result.push({label:symbol+' 相对 QQQ · 滚动四周',points:points.slice(-120),
      source:'美股科技 ETF 对比 · Yahoo Finance',unit:'个百分点',frequency:'周',
      note:'按 QQQ 周末交易日对照复权回报，缺价可能沿用上次收盘，正值表示跑赢 QQQ。本周可能尚未结束，与榜单的近一个月区间有别。'})
  }
  return result
}
