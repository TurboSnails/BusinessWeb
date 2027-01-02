import { describe, expect, it } from 'vitest'
import { MONITOR_RECORDS } from '../strategy-lab/monitor/records'
import { assess, behind, type Health } from './health'
import { measure, type Point } from './metrics'
import { episodes } from './episodes'
import { groups, summarizeHealth } from './deskSummary'

const now = new Date('2026-12-04T12:00Z')
const pts = (nav:number[], bench:number[], start=1):Point[] =>
  nav.map((n,i)=>({date:`2026-12-${String(start+i).padStart(2,'0')}`, nav:n, benchmark:bench[i]}))

type Over = Partial<{points:Point[]; reference:boolean; problem:boolean; failed:boolean; due:string;
  mode:string; results:{date:string;failed:boolean}[]}>
/** 按 assess 的派生规则手工构造一行，便于手算。 */
function row(id:string, o:Over={}):Health {
  const metrics = o.points ? measure(o.points) : null
  const under = metrics ? behind(metrics) : null
  const problem = !!o.problem
  const history = metrics && !o.reference ? episodes(metrics.trail) : []
  const failed = !!o.failed
  return {
    record:{id,name:'策略'+id}, path:{reference:o.reference, mode:o.mode ?? (metrics?'ready':'waiting')},
    history, warnings:problem ? [] : history.filter(e=>!e.ended), metrics, under, problem, failed, results:o.results ?? (failed?[{date:'2026-12-02',failed:true}]:[]),
    due:o.due ? {date:o.due,label:'复核'} : undefined,
    review:failed || !!o.due,
    trailing:!o.reference && !problem && !!under && under.observations>0,
  } as unknown as Health
}
const behindPts = pts([1,1.1,0.99],[1,1,1.1])          // 手算：差 -0.11、回撤 -0.1，自 12-02 起 1 天
const calmPts = pts([1,1.02,1.05],[1,1.01,1.02])        // 领先且在高点
const dd = (nav:number[]) => pts(nav,nav.map(()=>1))     // 基准不动：只测回撤

describe('groups 与页面等价',()=>{
  it('键、顺序与谓词',()=>{
    expect(groups.map(g=>g[0])).toEqual(['all','paired','reference','waiting','restricted','behind','recovery','review','data'])
    const ref=row('r',{points:calmPts,reference:true})
    const f=(k:string)=>groups.find(g=>g[0]===k)![2](ref)
    expect([f('paired'),f('reference'),f('behind'),f('recovery')]).toEqual([false,true,false,false])
  })
})

describe('summarizeHealth',()=>{
  it('手算：落后与回撤未恢复',()=>{
    const s=summarizeHealth([row('a',{points:behindPts}),row('b',{points:calmPts})],now)
    expect(s).toMatchObject({version:1,generatedAt:'2026-12-04T12:00:00.000Z',total:2,fresh:2,failed:0})
    expect(s.counts).toMatchObject({paired:2,behind:1,recovery:1,review:0,data:0})
    expect(s.focus).toHaveLength(1)
    expect(s.focus[0]).toMatchObject({id:'a',reason:'behind',date:'2026-12-03',days:1})
    expect(s.focus[0].value).toBeCloseTo(-0.11,10)
  })
  it('无净值：behind/recovery 为 null，不虚构提醒',()=>{
    const s=summarizeHealth([row('w',{mode:'waiting'}),row('x',{points:calmPts,reference:true})],now)
    expect(s.fresh).toBe(0)
    expect(s.counts).toMatchObject({behind:null,recovery:null,waiting:1,reference:1,paired:0})
    expect(s.focus).toEqual([])
    expect(summarizeHealth([],now)).toMatchObject({total:0,fresh:0,failed:0,focus:[]})
  })
  it('参考对照即使落后也不进提醒与计数',()=>{
    const s=summarizeHealth([row('a',{points:calmPts}),row('r',{points:behindPts,reference:true})],now)
    expect(s.counts).toMatchObject({behind:0,recovery:0,reference:1})
    expect(s.focus).toEqual([])
  })
  it('优先级 failed > due > data > behind > recovery，最多三条且唯一',()=>{
    const rows=[
      row('rec',{points:dd([1,1.2,1.08])}),
      row('beh',{points:behindPts}),
      row('dat',{problem:true}),
      row('due',{points:calmPts,due:'2026-12-03'}),
      row('fail',{points:behindPts,failed:true,due:'2026-12-03'}),
    ]
    const s=summarizeHealth(rows,now)
    expect(s.failed).toBe(1)
    expect(s.focus.map(f=>[f.id,f.reason])).toEqual([['fail','failed'],['due','due'],['dat','data']])
    expect(s.focus[0]).toMatchObject({date:'2026-12-02',days:null,value:null})
    expect(s.focus[1]).toMatchObject({date:'2026-12-03',days:null,value:null})
    expect(s.focus[2]).toMatchObject({date:null,days:null,value:null})
  })
  it('同类按天数降序：落后',()=>{
    const long=pts([1,1,0.95,0.95,0.95],[1,1,1,1,1])  // 最后追平 12-02，末日 12-05 → 3 天
    const s=summarizeHealth([row('short',{points:behindPts}),row('long',{points:long})],now)
    expect(s.focus.map(f=>f.id)).toEqual(['long','short'])
    expect(s.focus[0].days).toBe(3)
  })
  it('回撤未恢复取当前回撤小数与自然日',()=>{
    const s=summarizeHealth([row('d',{points:dd([1,1.2,1.08,1.08])})],now)
    expect(s.counts.recovery).toBe(1)
    expect(s.focus[0]).toMatchObject({reason:'recovery',date:'2026-12-04',days:2})
    expect(s.focus[0].value).toBeCloseTo(-0.1,10)
  })
  it('小幅回撤与详情页口径一致',()=>{
    const tiny=dd([1,1.2,1.1996])   // 回撤 -0.033%
    const s=summarizeHealth([row('t',{points:tiny})],now)
    expect(s.counts.recovery).toBe(1)
    expect(s.focus[0].reason).toBe('recovery')
  })
  it('已触发的两种风险按策略去重，参考和旧数据均不发当前预警',()=>{
    const rows=[row('a',{points:behindPts}),row('b',{points:behindPts,reference:true}),row('c',{points:behindPts,problem:true})]
    expect(rows[0].warnings).toHaveLength(2)
    expect(summarizeHealth(rows,now).alerts).toBe(1)
    expect(summarizeHealth(rows.slice(1),now).alerts).toBeNull()
  })
  it('月度到期日取月末',()=>{
    const s=summarizeHealth([row('m',{points:calmPts,due:'2026-11'})],now)
    expect(s.focus[0]).toMatchObject({reason:'due',date:'2026-11-30'})
  })
})

describe('真实 assess：缺失、未来、错配',()=>{
  const record=MONITOR_RECORDS.find(r=>r.id==='lv-timing-l110')!
  const dates=['2026-11-30','2026-12-01','2026-12-02','2026-12-03','2026-12-04']
  const ok={study:'L-110',since:dates[1],asOf:dates[4],basePoint:dates[0],status:'complete',state:{shadow:0},
    days:dates.map(d=>[d]),nav:{dates,LVF2:[1,1.1,1,0.98,0.99],HOLD300:dates.map(()=>1)}}
  const run=(data:unknown)=>summarizeHealth([assess(record,{lvTiming:{data}},now)],now)
  it('已触发的回撤优先于普通落后，累计落后计数仍保留',()=>{
    const s=run(ok)
    expect(s.fresh).toBe(1)
    expect(s.alerts).toBe(1)
    expect(s.counts.behind).toBe(1)
    expect(s.focus[0]).toMatchObject({reason:'recovery',date:'2026-12-04',days:3})
    expect(s.focus[0].value).toBeCloseTo(0.99/1.1-1,10)
  })
  it.each([
    ['缺失',undefined],['未来',{...ok,asOf:'2026-12-05'}],['错配',{...ok,study:'L-140'}],
    ['未完成',{...ok,status:'partial'}],
  ])('%s：只报数据待核，无收益与时长',(_n,data)=>{
    const s=run(data)
    expect(s).toMatchObject({fresh:0,counts:{data:1,behind:null,recovery:null,paired:0}})
    expect(s.focus).toEqual([{id:'lv-timing-l110',name:record.name,reason:'data',date:null,days:null,value:null}])
  })
})
