import { describe, expect, it } from 'vitest'
import { makeBoard, change, stale, summarize, inputs } from './model'
import { prices, series, themes, trend } from './structure'
import { readFileSync } from 'node:fs'
import type { Metric, Datasets } from './types'
import { valuationWindow } from './valuationWindow'

const today = '2026-12-17'
const metric: Metric = { label: '测试', unit: '%', source: '测试', note:'', frequency: '日', points: [['2026-12-08',8],['2026-12-10',10],['2026-12-11',15],['2026-12-17',12]] }
describe('仪表盘数据边界',()=>{
  it('同月只保留末值，缺失月份不向十年前借样本，全史分歧明示',()=>{
    const old: [string,number][] = Array.from({length:100},(_,i)=>[(1900+i)+'-01-01',1])
    const newer: [string,number][] = Array.from({length:24},(_,i)=>[(2024+Math.floor(i/12))+'-'+String(i%12+1).padStart(2,'0')+'-01',50])
    const result = valuationWindow([...old,['2016-12-25',20],...newer,['2026-12-01',20],['2026-12-16',21]])
    expect(result.points).toHaveLength(25)
    expect(result.points.at(-1)).toEqual(['2026-12-16',21])
    expect(result.note).toContain('结论对样本期敏感')
  })
  it('日频不拿昨天当上周，周线能处理本周还差一天的情况',()=>{
    expect(change(metric, today)).toMatchObject({ delta: 2, unit:'个百分点' })
    expect(change({...metric, frequency:'周'},today)?.delta).toBe(-3)
    expect(change({...metric, points:metric.points.slice(-2)},today)).toBeUndefined()
    expect(change({...metric, frequency:'月'},today)).toBeUndefined()
    expect(change({...metric, points:[['2026-10-10',2],['2026-12-17',4]]},today)).toBeUndefined()
  })
  it('指标独立过期，旧数据不作为本周信号',()=>{
    expect(stale(metric,'2026-12-23')).toBe(true)
    expect(change(metric,'2026-12-23')).toBeUndefined()
    expect(stale({...metric,frequency:'月'},'2026-12-23')).toBe(false)
  })
  it('剔除越界和空值，保留真实零宽度，拒绝错绑基准',()=>{
    expect(series([['2026-02-30',3],['2026-12-05',null],['2026-12-02',0],['2026-12-01',101]],true)).toEqual([['2026-12-02',0]])
    expect(prices('cn',{'return-benchmark-csi300': {id:'csi300',currency:'CNY',code:'SPX.US',prices:metric.points}})).toEqual([])
  })
  it('用同日起止点算相对收益，不比较异日或仅有一个月的行业',()=>{
    const data = { 'index-history':{indexes:{
      csi300:{monthly:[['2026-11-30',100],[today,110]]},csiBank:{monthly:[['2026-11-30',200],[today,240]]},
      csiBroker:{monthly:[['2026-11-30',100],['2026-12-16',190]]}, csiConsumption:{monthly:[[today,200]]},
    }}}
    const r=themes('cn', data)
    expect(r.metrics).toHaveLength(1)
    expect(r.metrics[0].points[0][1]).toBeCloseTo(10)
  })
  it('不展示未来观测或缺失的宽度，缺源维度仍有提示',()=>{
    expect(makeBoard('us',today,{'us-market-breadth':{breadth:{spx:{above200:82,total:500,covered:500,date:'2026-12-18'}}}}).readings[4].metrics).toEqual([])
    expect(trend('cn',{'market-cycle-breadth-history':{markets:{csi300:[{qualified:false,kind:'observed',observationDate:today,breadth:0}]}}},[]).metrics).toHaveLength(0)
    expect(summarize(makeBoard('hk',today,{})).missing).toHaveLength(6)
  })
  it.each(['us','qqq','cn','hk'] as const)('发布数据能组装六维且来源可追溯 %s', market=>{
    const data:Datasets = {}
    for (const k of inputs[market]) if (!k.startsWith('return-benchmark-')) data[k]=JSON.parse(readFileSync('public/data/'+k+'.json','utf8'))
    const board = makeBoard(market,'2099-01-01',data)
    expect(board.readings).toHaveLength(6)
    expect(board.readings.filter(r=>r.metrics.length).length).toBeGreaterThanOrEqual(5)
    for (const r of board.readings) for (const m of r.metrics) {
      expect(m.points.length).toBeGreaterThan(0)
      expect(m.points.length).toBeLessThanOrEqual(/近50年/.test(m.label) ? 600 : 120)
      expect(m.source).toBeTruthy()
      expect(m.points.every(([d,v],i)=>Number.isFinite(v)&&(!i || d>m.points[i-1][0]))).toBe(true)
    }
    expect(summarize(board).moves).toEqual([])
  })
})

it('只读对应 ETF 的美元复权日线，错绑、币种不对和缺价拒绝展示', () => {
  const q = {symbol:'QQQ', currency:'USD', dates:[today], adjClose:[311], close:[310], seriesStatus:'ok'}
  const spy = {...q, symbol:'SPY', adjClose:[480]}
  const both = {'portfolio-prices/QQQ':q,'portfolio-prices/SPY':spy}
  expect(prices('qqq',both)).toEqual([[today,311]])
  expect(prices('us',both)).toEqual([[today,480]])
  for (const bad of [spy,{...q, currency:'EUR'},{...q,adjClose:[]},{...q,seriesStatus:'error'}]) {
    expect(prices('qqq',{'portfolio-prices/QQQ':bad})).toEqual([])
  }
})
it('产业主线只比较同日起止的累计收益，不把年化超额当作月回报', () => {
  const fund = (symbol:string, ret:number, from='2026-11-17')=>({symbol,windows:{'1m':{from,to:today,ret,excess:0}}})
  const result = themes('qqq',{'tech-etf-compare':{benchmark:'QQQ',funds:[fund('QQQ',.02),fund('SMH',.07),fund('FDN',.14,'2026-11-11')]}})
  expect(result.metrics).toHaveLength(1)
  expect(result.metrics[0].points[0][1]).toBeCloseTo(5)
})

it('每个市场的六张卡都能独立进入具体专题，缺数据也保留入口', () => {
  for (const market of ['us','qqq','cn','hk'] as const) {
    const board = makeBoard(market, today, {})
    expect(new Set(board.readings.map(r=>r.to)).size).toBe(6)
    expect(board.readings.every(r=>r.to.startsWith('/') && r.to !== '/invest')).toBe(true)
  }
  expect(makeBoard('hk',today,{}).readings[2].to).toBe('/monitor?tab=hk')
})
