import { expect, it } from 'vitest'
import { dailyUS, monthlyUS } from './usPaths'
import { etfPath, silverPath } from './observations'
import { rotationEstimate } from './rotations'
import { assess } from './health'
import { MONITOR_RECORDS } from '../strategy-lab/monitor/records'

const tier='lean-offense'
const month='2026-11', day='2026-12-01', ruleVersion='v2.2'
const official={d:month,ruleVersion,final:tier,equityShare:.85,status:'official',recordedAt:day}
const late={month,frozenAt:day,tier,trendCap:{below:true}}
const weights={R2:{eq:.85,mf:.15,cash:0},B:{eq:.85,mf:0,cash:.15}}
const data={ledger:'L-086',since:'2026-12',startReading:month,months:[],summary:{months:0},
  readings:[{m:month,tier,ruleVersion,tierStatus:'official',w:.85,next:{...weights,t:'2026-12'}}]}
const loaded={
  macro:{data:{backtest:{live:{ruleVersion,rows:[official]}}}},
  late:{data:{rows:[late]}},vt3:{data:{rows:[{tier,month,k:.5,frozenAt:day}]}},refill:{data}}
const prices={base:'2026-11-30',symbols:['SPY','BIL','DBMF','KMLM'],rows:[[day,-.1,.01,.1,.2]]}
it('四条日线参考的首日股票、现金与管理期货按期初权重入账',()=>{
  for (const [key,nav,benchmark] of [
    ['macro',.9165,.9],['late',.955,.9165],['refill',.9375,.9165],['vt3',.96325,.96325],
  ] as const) {
    const path=dailyUS(key,loaded,day,prices)
    expect(path.reference).toBe(true)
    expect(path.points[1].nav).toBeCloseTo(nav,10)
    expect(path.points[1].benchmark).toBeCloseTo(benchmark,10)
  }
})
it('拒收未来、缺交易日与错绑品种，缺正式档位不能出值',()=>{
  expect(dailyUS('macro',loaded,month+'-30',prices).mode).toBe('invalid')
  expect(dailyUS('macro',loaded,'2026-12-03',{...prices,rows:[['2026-12-03',0,0,0,0]]}).mode).toBe('invalid')
  expect(dailyUS('macro',loaded,day,{...prices,symbols:['QQQ']}).mode).toBe('invalid')
  // 冻结行不动，读取时用改正后的涨跌幅，并在说明里写明
  const [first]=prices.rows
  const fixed=dailyUS('macro',loaded,day,{...prices,corrections:[{date:String(first[0]),symbol:'SPY',value:0.5,reason:'漏记分红'}]})
  expect(fixed.points[1].benchmark).toBeCloseTo(1.5)
  expect(fixed.note).toContain('来源漏记的分红已补回：'+first[0]+' SPY')
  expect(dailyUS('macro',{},day,prices).points).toEqual([])
})
it('首月正式结算后以冻结月净收益代替日估算，错档拒收',()=>{
  const row={t:'2026-12',from:month,w:.85,tier,tierStatus:'official',days:[prices.base,'2026-12-31'],
    weights,sleeve:{eq:.02,mf:.01,cash:.004},turnover:{R2:0,B:0},net:{R2:.0185,B:.0176,H:.02}}
  const all={...loaded,refill:{data:{...data,months:[row],summary:{months:1}}}}
  const today='2027-01-03'
  const path=monthlyUS('macro',all,today)
  expect(path.points[1]).toEqual({date:'2026-12-31',nav:1.0176,benchmark:1.02})
  expect(path.choices?.[0].points[1].benchmark).toBeCloseTo(1.0176)
  expect(monthlyUS('late',all,today).points[1].nav).toBeCloseTo(1.012)
  expect(assess(MONITOR_RECORDS.find(r=>r.id==='macro-posture')!,all,new Date(today)).path?.cadence).toBe('monthly')
  row.tier='defense'
  expect(monthlyUS('macro',all,today).mode).toBe('invalid')
})
it('76 只 ETF 各自复利后取平均，漏一只或同日重复即拒绝',()=>{
  const items=Array.from({length:76},(_,i)=>({code:String(510000+i)}))
  const source={status:'complete',asOf:day,latest:{items,complete:true,asOf:day}}
  const rows=items.map(({code},i)=>[code,prices.base,i?1:1.76,1.02])
  const read=()=>etfPath(source,{version:1,rows:[[day,prices.base,rows]]},day)
  expect(read().points[1].nav).toBeCloseTo(1.01)
  expect(read().choices).toHaveLength(76)
  rows[1]=rows[0]
  expect(read().mode).toBe('invalid')
  rows.pop()
  expect(read().mode).toBe('invalid')
})
it('白银只计已结算事件，错误买入日和到期日拒收',()=>{
  const asOf='2027-02-02'
  const trade={signal:day,status:'closed',buy:'2026-12-02',sell:asOf,expiry:asOf,slvReturn:.08,spyReturn:.03}
  const read=(patch:object)=>silverPath({asOf,status:'complete',since:day,ledger:'L-069',trades:[{...trade,...patch}]},asOf)
  expect(read({}).points[1]).toMatchObject({nav:1.08,benchmark:1.03})
  expect(read({status:'open'}).mode).toBe('waiting')
  expect(read({buy:'2026-12-03'}).mode).toBe('invalid')
  expect(read({expiry:'2027-02-01'}).mode).toBe('invalid')
})
it('轮动预估单独展示，过期或不一致时隐藏',()=>{
  const current={month:'2026-12',estimate:true,period:[prices.base,day],etf:{SPY:.03,USMV:.01},S2:.024}
  const read=()=>rotationEstimate('defensive',{rule:'USMV',since:'2026-12',asOf:day,rows:[],current},day)
  expect(read()?.pairs[0]).toMatchObject({nav:.024,hold:.03})
  current.S2=.1
  expect(read()).toBeUndefined()
  current.S2=.024
  current.period[1]='2026-12-05'
  expect(read()).toBeUndefined()
})
