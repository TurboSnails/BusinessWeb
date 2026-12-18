import { describe, expect, it } from 'vitest'
import { MONITOR_RECORDS } from '../strategy-lab/monitor/records'
import { assess, behind, buildHealth, findings } from './health'
import { measure } from './metrics'

const record = MONITOR_RECORDS.find(r => r.id === 'lv-timing-l110')!
const now = new Date('2026-12-04T12:00Z')
const dates = ['2026-11-30','2026-12-01','2026-12-02','2026-12-03','2026-12-04']
const snapshot = {
  study:'L-110', since:dates[1], asOf:dates[4], basePoint:dates[0], status:'complete',
  days:dates.map(d=>[d]), nav:{ dates, LVF2:[1,1.1,1,0.98,0.99], HOLD300:dates.map(()=>1) },
}
const check=(data:unknown, time=now)=>assess(record,{lvTiming:{data}},time)

describe('前推读数与复核分开判断',()=>{
  it('最后一次追平重置落后天数，未收复按净值高点计算',()=>{
    const r=check(snapshot)
    expect(r).toMatchObject({trailing:true,problem:false,failed:false,review:false,
      under:{days:2,start:dates[2],observations:2}})
    expect(r.metrics?.drawdown.days).toBe(3)
    expect(r.warnings).toMatchObject([{kind:'drawdown',triggered:dates[2],ended:null}])
    expect(r.metrics?.lag.days).toBe(3)
  })
  it('相对净值回吐时累计仍可领先',()=>{
    const m=measure([1,1.2,1.1].map((nav,i)=>({date:dates[i],nav,benchmark:1})))!
    expect(behind(m).days).toBe(0)
    expect(m.lag.days).toBe(1)
  })
  it('过期路径只可回看，不计入当前落后。复核到期不自行判失效',()=>{
    const r=check(snapshot,new Date('2029-12-04T12:00Z'))
    expect(r).toMatchObject({problem:true,trailing:false,failed:false,review:true})
    expect(r.metrics?.strategy).toBeCloseTo(-0.01)
    expect(r.warnings).toEqual([])
    expect(r.history).toHaveLength(1)
    expect(r.history[0].ended).toBeNull()
    expect(r.due?.date).toBe('2029-12-03')
  })
  it.each([
    {...snapshot,status:'partial'}, {...snapshot,asOf:'2026-12-05'},
    {...snapshot,study:'L-140'}, {...snapshot,days:snapshot.days.slice(1)},
    {...snapshot,nav:{...snapshot.nav,LVF2:[0.7,1,1,1,1]}},
  ])('不采信不完整、未来或错位的净值及状态',data=>{
    expect(check(data)).toMatchObject({problem:true,trailing:false,metrics:null,evaluation:{gauges:[]}})
  })
  it('V3 第一条冻结收盘先等待，坏行即使只有一条也要报错',()=>{
    const v3={rule:'v3-20261218',since:'2026-12-18'}
    const row={date:v3.since,close:100,weights:null,gap:false}
    const status=(rows:unknown[])=>buildHealth({stress:{v3:{...v3,rows}}},new Date('2026-12-19T12:00Z'))
      .find(x=>x.record.id==='stress-v3')
    expect(status([])).toMatchObject({problem:false,metrics:null})
    expect(status([row])).toMatchObject({problem:false,metrics:null})
    expect(status([{...row,gap:true}])).toMatchObject({problem:true,metrics:null})
  })
  it('只接受到期且身份对应的正式判定，不读实时试算',()=>{
    const today='2029-12-07'
    const decision={kind:'first',date:today,verdict:'前推不成立'}
    const raw={study:'L-140',since:'2026-12-07',asOf:today,status:'complete',current:decision}
    expect(findings('erpRsrs',raw,today)).toEqual([])
    expect(findings('erpRsrs',{...raw,decision},today)[0]?.failed).toBe(true)
    expect(findings('erpRsrs',{...raw,decision,study:'L-110'},today)).toEqual([])
    expect(findings('erpRsrs',{...raw,decision:{...decision,date:'2029-12-06'}},today)).toEqual([])
    expect(findings('erpRsrs',{...raw,decision},'2029-12-06')).toEqual([])
  })
  it('未揭盲的记录不输出收益',()=>{
    const r=buildHealth({crypto:{text:JSON.stringify({date:'2026-12-03',nav:10,benchmark:1})}},now)
      .find(x=>x.record.id==='crypto-l039')
    expect(r).toMatchObject({metrics:null,results:[],trailing:false})
  })
})
