import type { Point } from './types'

/** Input is already date-sorted. A month gets one vote even when a source appends daily updates. */
export function valuationWindow(history: Point[]) {
  const months = new Map<string,Point>()
  for(const p of history) if(p[1] > 0 && Number.isFinite(p[1])) months.set(p[0].slice(0,7),p)
  const all = [...months.values()]
  const monthId = (date:string) => Number(date.slice(0,4))*12 + Number(date.slice(5,7))
  const end = all.at(-1)
  if(!end) return {points:[], note:''}
  const points = all.filter(([date])=>monthId(end[0])-monthId(date)<120)
  const rank = (xs:Point[]) => xs.filter(p=>p[1]<=end[1]).length/xs.length
  const band = (p:number)=>p>=.8?'偏高':p<=.2?'偏低':'中性'
  const extended = all.length > points.length && points.length >= 24
    ? '全部历史从 '+all[0][0]+' 起共 '+all.length+' 个月，分位约 '+Math.round(rank(all)*100)+'%。'+
      (band(rank(points))!==band(rank(all))?'换用全历史后判断变为'+band(rank(all))+'，结论对样本期敏感。':'')
    : ''
  return {points, note: '近十年每月只取最后一条有效观测，最新月可能未结束。分位为不高于当前值的样本占比。'+extended}
}

/** 最近 months 个自然月，每月只取最后一条有效观测（输入已按日期升序）。 */
export function lastMonths(history: Point[], months: number): Point[] {
  const byMonth = new Map<string, Point>()
  for (const p of history) if (p[1] > 0 && Number.isFinite(p[1])) byMonth.set(p[0].slice(0, 7), p)
  const all = [...byMonth.values()]
  const end = all.at(-1)
  if (!end) return []
  const monthId = (date: string) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7))
  return all.filter(([date]) => monthId(end[0]) - monthId(date) < months)
}
