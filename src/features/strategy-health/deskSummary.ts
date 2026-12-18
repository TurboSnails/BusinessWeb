import { monthEnd } from '../strategy-lab/monitor/freshness'
import { currentPair } from './reports'
import type { Health } from './health'
import type { HealthFocus, HealthSnapshot, HealthView } from './deskTypes'

/** 与 StrategyHealth 页面的 groups 逐条等价。页面与概览共用这一份谓词。 */
export const groups = [
  ['all','全部记录',()=>true],
  ['paired','可比净值',(r:Health)=>!!r.metrics && !r.path?.reference],
  ['reference','参考对照',(r:Health)=>!!r.metrics && !!r.path?.reference],
  ['waiting','等待结算',(r:Health)=>!r.problem && r.path?.mode==='waiting'],
  ['restricted','暂不展示',(r:Health)=>!r.problem && r.path?.mode==='restricted'],
  ['behind','累计落后',(r:Health)=>r.trailing],
  ['recovery','回撤未恢复',(r:Health)=>!r.problem && !r.path?.reference && !!r.metrics?.drawdown.days],
  ['review','需复核',(r:Health)=>r.review],
  ['data','数据待核',(r:Health)=>r.problem],
] as const

const test = (key:HealthView) => groups.find(g=>g[0]===key)![2]
const dateOf = (s:string) => s.length===7 ? monthEnd(s) : s
const newest = (xs:string[]) => xs.reduce((a,b)=>b>a?b:a)

export function summarizeHealth(rows:Health[], now:Date):HealthSnapshot {
  const fresh = rows.filter(currentPair)
  const count = (key:HealthView) => rows.filter(test(key)).length
  const counts:Record<HealthView, number|null> = {
    review:count('review'), behind:fresh.length ? count('behind') : null,
    recovery:fresh.length ? count('recovery') : null, data:count('data'),
    paired:count('paired'), reference:count('reference'), waiting:count('waiting'),
    restricted:count('restricted'),
  }
  const lastDate = (r:Health) => r.metrics?.trail.at(-1)?.date ?? null
  const picks:{rank:number; span:number; focus:HealthFocus}[] = []
  const add = (rank:number, span:number, focus:HealthFocus) => picks.push({rank, span, focus})
  rows.forEach(r=>{
    const {id,name} = r.record
    const base = {id, name}
    if (r.failed) {
      const dates = r.results.filter(x=>x.failed).map(x=>x.date)
      add(0, 0, {...base, reason:'failed', date:dates.length ? newest(dates) : null, days:null, value:null})
    } else if (r.due) {
      add(1, 0, {...base, reason:'due', date:dateOf(r.due.date), days:null, value:null})
    } else if (test('data')(r)) {
      add(2, 0, {...base, reason:'data', date:null, days:null, value:null})
    } else if (r.warnings.length && r.metrics && r.under) {
      const e=r.warnings[0]
      const behind=e.kind==='behind'
      const days=behind?r.under.days:r.metrics.drawdown.days
      add(3,days,{...base,reason:behind?'behind':'recovery',date:lastDate(r),days,value:e.current})
    } else if (test('behind')(r) && r.metrics && r.under) {
      const value = r.metrics.excess
      if (r.under.days>0 && value<0)
        add(4, r.under.days, {...base, reason:'behind', date:lastDate(r), days:r.under.days, value})
    } else if (test('recovery')(r) && r.metrics) {
      const {days,current} = r.metrics.drawdown
      if (days>0 && current<0)
        add(5, days, {...base, reason:'recovery', date:lastDate(r), days, value:current})
    }
  })
  const focus = picks
    .map((p,i)=>({...p,i}))
    .sort((a,b)=>a.rank-b.rank || b.span-a.span || a.i-b.i)
    .slice(0,3).map(p=>p.focus)
  return {version:1, generatedAt:now.toISOString(), total:rows.length, fresh:fresh.length,
    alerts:fresh.length ? fresh.filter(r=>r.warnings.length).length : null,
    failed:rows.filter(r=>r.failed).length, counts, focus}
}
