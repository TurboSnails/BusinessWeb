import { describe, expect, it } from 'vitest'
import { assess } from './health'
import { MONITOR_RECORDS } from '../strategy-lab/monitor/records'
import { periodReport, periodStart, reportDates } from './reports'

const record=MONITOR_RECORDS.find(r=>r.id==='lv-timing-l110')!
function example(last=1.2) {
  const dates=['2026-11-30','2026-12-01','2026-12-02','2026-12-03','2026-12-04','2026-12-07']
  const data={study:'L-110',since:dates[1],asOf:dates.at(-1),basePoint:dates[0],status:'complete',state:{shadow:0},
    days:dates.map(d=>[d]),nav:{dates,LVF2:[1,1.1,1,0.94,0.95,last],HOLD300:[1,1.1,1.1,1.1,1.1,1.15]}}
  return assess(record,{lvTiming:{data}},new Date('2026-12-07T10:00Z'))
}

describe('按前推结算日自动复盘',()=>{
  it('跨年和闰年按 UTC 周一与自然月归期',()=>{
    expect(periodStart('2027-01-01','week')).toBe('2026-12-28')
    expect(periodStart('2028-02-29','month')).toBe('2028-02-01')
    expect(periodStart('2026-12-06','week')).toBe('2026-11-30')
  })
  it('周报从上周末已结算净值算区间收益，收益差与回撤分别计算',()=>{
    const row=example()
    expect(reportDates([row],'week')).toEqual(['2026-12-07','2026-11-30'])
    const [last]=periodReport([row],'week','2026-12-07')
    expect(last.from).toBe('2026-12-04')
    expect(last.strategy).toBeCloseTo(1.2/0.95-1,12)
    expect(last.benchmark).toBeCloseTo(1.15/1.1-1,12)
    expect(last.gap).toBeCloseTo(last.strategy-last.benchmark,12)
    expect(last.drawdown).toBe(0)
    expect(last.closed.sort()).toEqual(['behind','drawdown'])
    expect(last.opened).toEqual([])
  })
  it('旧周报不读取下周才发生的恢复或更大跌幅',()=>{
    const previous=(last:number)=>periodReport([example(last)],'week','2026-11-30')
    expect(previous(1.2)).toEqual(previous(0.7))
    expect(previous(1.2)[0].opened.sort()).toEqual(['behind','drawdown'])
    expect(previous(1.2)[0].closed).toEqual([])
    expect(previous(1.2)[0].drawdown).toBeCloseTo(0.95/1.1-1)
  })
  it('同月可同时触发、解除，跨月起点不漏算首段',()=>{
    const rows=[example()]
    expect(reportDates(rows,'month')).toEqual(['2026-12-01'])
    const [month]=periodReport(rows,'month','2026-12-01')
    expect(month.from).toBe('2026-11-30')
    expect(month.gap).toBeCloseTo(0.05)
    expect(month.opened).toHaveLength(2)
    expect(month.closed).toHaveLength(2)
  })
  it('参考、陈旧及未结算不混入，月度记录只进月报',()=>{
    const row=example()
    const excluded=[{...row,problem:true},{...row,path:{...row.path!,reference:true}},{...row,metrics:null}]
    expect(reportDates(excluded,'week')).toEqual([])
    expect(periodReport(excluded,'month','2026-12-01')).toEqual([])
    const monthly=[{...row,path:{...row.path!,cadence:'monthly' as const}}]
    expect(reportDates(monthly,'week')).toEqual([])
    expect(periodReport(monthly,'week','2026-12-07')).toEqual([])
    expect(periodReport(monthly,'month','2026-12-01')).toHaveLength(1)
  })
})
