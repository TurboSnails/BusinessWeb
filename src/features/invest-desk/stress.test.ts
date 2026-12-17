import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { describeStress, parseStress } from './stress'

const date = '2026-10-15'
const now = new Date(date + 'T23:00:00Z')
function raw(n = 21, hits = 3) {
  const share = n < 8 ? null : Number((hits / n).toFixed(4))
  const triggered = share !== null && share >= 0.4
  return {
    asOf: date, calendar: 'us', expectedLagDays: 3, status: 'complete',
    rule: { components: 23, minComponents: 8, threshold: 0.4, delta: 0.5, lookback: 10, onWindow: 10 },
    latest: { date, n, hits, share, triggered, on: triggered,
      hitNames: Array.from({length:hits}, (_,i) => '分项'+i),
      missingNames: Array.from({length:23-n}, (_,i) => '缺失'+i) },
    lastTrigger: triggered ? { date } : null,
    recent: [['2026-10-08',0],['2026-10-09',0],['2026-10-12',0],['2026-10-13',0],['2026-10-14',0],[date,share]],
  }
}
const describeRaw = (input: unknown) => describeStress(parseStress(input,date,now)!)
describe('全球压力信号',()=>{
  it('只用主版，按有效分母向上取整，保留 5 个交易日前的零值',()=>{
    const result = describeRaw({...raw(),v2:raw(20,12)})
    expect(result).toMatchObject({status:'未触发',needed:6})
    expect(result.pct).toBeCloseTo(100*3/21)
    expect(result.delta).toBeCloseTo(14.29)
  })
  it('恰好达到 40% 算当日触线，回落后另标延续期',()=>{
    expect(describeRaw(raw(20,8))).toMatchObject({status:'当日触线',needed:0})
    const r=raw()
    r.latest.on=true
    r.lastTrigger={date:'2026-10-09'}
    r.recent[1][1]=0.4
    expect(describeRaw(r).status).toBe('延续期内')
    r.recent[1][1]=0.39
    expect(parseStress({...r,recent:[...['01','02','05','06'].map(d=>['2026-10-'+d,0]),...r.recent]},date,now)).toBeNull()
  })
  it('缺分项或缺前值不补零，过期不作当前判断',()=>{
    expect(describeRaw(raw(7,1))).toMatchObject({pct:null,needed:null,delta:null,status:'分项不足'})
    const r=raw()
    r.recent[0][1]=null
    expect(describeRaw(r).delta).toBeNull()
    expect(describeStress(parseStress(r,'2026-11-30',new Date('2026-11-30'))!).status).toBe('已过期')
  })
  it('拒绝未来观测、明细或日期错位、规则变化',()=>{
    const r=raw()
    expect(parseStress(r,'2026-10-14',now)).toBeNull()
    for(const patch of [{asOf:'2026-10-14'},{latest:{...r.latest,hits:9}},{latest:{...r.latest,share:0.9}},
      {recent:[[date,0]]},{rule:{...r.rule,components:28}},{status:'failed'}]) {
      expect(parseStress({...r,...patch},date,now)).toBeNull()
    }
  })
  it('实库分项、最近触线与走势一致，归档只留 20 个交易日',()=>{
    const d=JSON.parse(readFileSync('public/data/stress-signal.json','utf8'))
    const parsed=parseStress(d,d.asOf,new Date(d.asOf+'T23:00:00Z'))!
    expect(parsed.latest.hits).toBe(d.components.filter((c:{hit:boolean})=>c.hit).length)
    expect(parsed.lastHit).toBe(d.lastTrigger?.date ?? null)
    expect(parsed.recent).toEqual(d.recent.slice(-20).map(([day,s]:[string,number|null])=>[day,s]))
    expect(parsed).not.toHaveProperty('v2')
  })
})

it('仪表盘仅取四项替代观察，缺失留空，补充项不改变主版判读',()=>{
  const r=raw()
  const evidence={asOf:date,rows:[
    {id:'eem',date,start:'2026-09-15',value:0,carried:false},
    {id:'cash',date,start:null,value:0.5,carried:false},
  ]}
  const result=parseStress({...r,evidence},date,now)!
  expect(result.supplements?.map(row=>[row.id,row.value])).toEqual([['eem',0],['hyg',null],['ieac',null],['ihyg',null]])
  expect(describeStress(result)).toEqual(describeRaw(r))
  expect(parseStress(r,date,now)?.supplements).toBeUndefined()
})
