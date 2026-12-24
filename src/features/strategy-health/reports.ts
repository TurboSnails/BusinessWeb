import type { Health } from './health'
import type { Episode } from './alertTypes'

export type Period = 'week' | 'month'
export const currentPair = (r:Health) => !!r.metrics && !r.problem && !r.path?.reference && r.path?.mode==='ready'
export const alertViews = [
  ['alerts','表现变差',(r:Health)=>r.warnings.length>0],
  ['resolved','变差后恢复',(r:Health)=>r.history.some(e=>e.ended)],
  ['recap','周报和月报',currentPair],
] as const

export function periodStart(date:string, period:Period) {
  if (period==='month') return date.slice(0,7)+'-01'
  const d=new Date(date)
  d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7)
  return d.toISOString().slice(0,10)
}

export function reportDates(rows:Health[], period:Period) {
  const starts=new Set<string>()
  for (const r of rows) {
    if (!currentPair(r) || (period==='week' && r.path?.cadence==='monthly')) continue
    for (const p of r.path!.points.slice(1)) starts.add(periodStart(p.date,period))
  }
  return [...starts].sort().reverse()
}

export type ReportEntry = {
  id:string; name:string; basis:string; from:string; to:string
  strategy:number; benchmark:number; gap:number; drawdown:number
  opened: Episode['kind'][]; closed: Episode['kind'][]
}

// 按收益结束日归期。只展示实际两端都有净值的区间，不把月收益拆成周收益。
export function periodReport(rows:Health[], period:Period, start:string) {
  const entries:ReportEntry[]=[]
  const within=(date:string)=>periodStart(date,period)===start
  for (const r of rows) {
    const path=r.path
    if (!currentPair(r) || !path || !r.metrics || (period==='week' && path.cadence==='monthly')) continue
    const points=path.points
    const first=points.findIndex((p,i)=>i>0 && within(p.date))
    if (first<1) continue
    let last=first
    while (last+1<points.length && within(points[last+1].date)) last++
    const a=points[first-1], b=points[last]
    const strategy=b.nav/a.nav-1, benchmark=b.benchmark/a.benchmark-1
    if (![strategy,benchmark,strategy-benchmark].every(Number.isFinite)) continue
    // 历史报告不可带出后来才知道的最差读数、解除日或当前状态。
    entries.push({id:r.record.id,name:r.record.name,basis:path.benchmark,from:a.date,to:b.date,
      strategy,benchmark,gap:strategy-benchmark,drawdown:r.metrics.trail[last].drawdown,
      opened:r.history.filter(e=>within(e.triggered)).map(e=>e.kind),
      closed:r.history.filter(e=>e.ended && within(e.ended)).map(e=>e.kind)})
  }
  return entries.sort((a,b)=>a.gap-b.gap || a.id.localeCompare(b.id))
}
