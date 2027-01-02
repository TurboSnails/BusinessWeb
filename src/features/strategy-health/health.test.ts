import { describe, expect, it } from 'vitest'
import { MONITOR_RECORDS } from '../strategy-lab/monitor/records'
import { assess, behind, buildHealth, findings } from './health'
import { monthly, refill, session } from './managedDecisions.fixtures'
import { measure } from './metrics'
import { buildStrategyFeed } from './pushFeed'

const record = MONITOR_RECORDS.find(r => r.id === 'lv-timing-l110')!
const now = new Date('2026-12-04T12:00Z')
const dates = ['2026-11-30','2026-12-01','2026-12-02','2026-12-03','2026-12-04']
const snapshot = {
  study:'L-110', since:dates[1], asOf:dates[4], basePoint:dates[0], status:'complete', state:{shadow:0},
  days:dates.map(d=>[d]), nav:{ dates, LVF2:[1,1.1,1,0.98,0.99], HOLD300:dates.map(()=>1) },
}
const check=(data:unknown, time=now)=>assess(record,{lvTiming:{data}},time)

describe('日频前推只接受生成时已经收盘的日线', () => {
  const loss = {...snapshot, nav:{...snapshot.nav, LVF2:[1,1.1,1,0.98,0.80]}}
  function blocked(data: unknown, at: string) {
    const time = new Date(at)
    const row = check(data, time)
    expect(buildStrategyFeed([row], time)).toMatchObject({unavailable:1, events:[]})
    expect(row).toMatchObject({problem:true, trailing:false, metrics:null, under:null, warnings:[], history:[],
      evaluation:{status:'broken', gauges:[]}, path:{mode:'invalid', points:[]}})
  }

  it('盘中不读当日日线，收盘后仍须等到实际生成时刻', () => {
    const data = {...loss, generatedAt:'2026-12-04T10:00:00Z'}
    blocked(data, '2026-12-04T06:30:00Z')
    blocked(loss, '2026-12-04T06:59:59.999Z')
    blocked(data, '2026-12-04T09:59:59.999Z')
    const time = new Date(data.generatedAt)
    const feed = buildStrategyFeed([check(data,time)],time)
    expect(feed.unavailable).toBe(0)
    expect(feed.events.map(e => e.kind).sort()).toEqual(['behind','drawdown'])
  })

  it.each([null, 0, '', '2026-12-04', '2026-12-04T15:00:00', '2026-12-04T14:59:59.999+08:00',
    '2026-12-03T20:00:00Z', '2026-12-04T24:00:00+14:00'])('拒绝无效或早于收盘的生成时间 %s', generatedAt => {
    blocked({...loss, generatedAt}, now.toISOString())
  })

  it('收盘即接受等价的不同时区时间戳，不等到数据巡检时刻', () => {
    const time = new Date('2026-12-04T07:00:00Z')
    for (const generatedAt of ['2026-12-04T15:00:00+08:00', '2026-12-03T23:00:00-08:00']) {
      expect(check({...loss, generatedAt},time)).toMatchObject({problem:false, trailing:true})
    }
    expect(check(loss,time).problem).toBe(false)
  })

  it.each(['2026-12-05','2027-01-01'])('之后查看也不采信休市日 %s 的净值', day => {
    const dates = [...loss.nav.dates.slice(0,-1),day]
    blocked({...loss, asOf:day, days:dates.map(d=>[d]), nav:{...loss.nav,dates}}, '2027-01-04T08:00Z')
  })

  it('拒绝中间混入休市日的路径或缺少生成时间的外壳', () => {
    const dates = [...loss.nav.dates.slice(0,-2),'2026-12-05','2026-12-07']
    blocked({...loss, asOf:dates.at(-1), days:dates.map(d=>[d]), nav:{...loss.nav,dates}}, '2026-12-07T08:00Z')
    blocked({...loss, source:[], frequency:'daily', expectedLagDays:3}, now.toISOString())
  })
})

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
    expect(findings('erpRsrs',{...raw,decision},today)).toEqual([])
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

describe('复查跟随已核验的判定阶段', () => {
  it.each(['turbMf','l077k2'] as const)('%s 年末结算，次月不重复催首判，不确定仍等终判', key => {
    const item = MONITOR_RECORDS.find(r => r.sources[0] === key)!
    const time = new Date('2030-02-01T10:00Z')
    const read = (edge: number) => {
      const data = {...monthly(key, 36, () => edge), generatedAt:'2030-01-05T18:00:00.000Z'}
      return assess(item, {[key]:{data}}, time)
    }
    const waiting = read(0)
    expect(waiting.results).toMatchObject([{date:session('2029-12'), label:'不确定'}])
    expect(waiting.due).toBeUndefined()
    expect(waiting.next?.date).toBe('2032-01')
    const failed = read(-0.01)
    expect(failed.failed).toBe(true)
    expect(failed.next).toBeUndefined()
    expect(failed.due).toBeUndefined()
  })

  it('管理期货首判不注销回补复查，回补不成立也不能代替管理期货的判定', () => {
    const item = MONITOR_RECORDS.find(r => r.sources[0] === 'refill')!
    const assessAt = (snapshot: ReturnType<typeof refill>, now: string) => {
      const data = {...snapshot, generatedAt:now}
      return assess(item, {refill:{data}}, new Date(now))
    }
    const mf = assessAt(refill([], [], 36), '2030-01-03T12:00:00.000Z')
    expect(mf.results).toMatchObject([{date:session('2029-11'), label:'管理期货 · 前推确认'}])
    expect(mf.due).toBeUndefined()
    expect(mf.next?.date).toBe('2036-11-30')
    const early = assessAt(refill([0], [0]), '2027-07-06T12:00:00.000Z')
    expect(early.failed).toBe(true)
    expect(early.evaluation.decisions?.remaining.map(r => r.date)).toEqual(['2027-12','2028-12','2029-12'])
  })
})
