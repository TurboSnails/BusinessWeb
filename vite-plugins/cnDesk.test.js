import { describe, expect, it } from 'vitest'
import { dividendSeries, quadrantPoints } from './cnDesk.mjs'
import { dividendReference, readCnContext } from '../src/features/invest-desk/cnContext'

const days = Array.from({length: 254}, (_, i) => new Date(Date.UTC(2024, 0, i + 1)).toISOString().slice(0,10))
const prices = days.map(d => [d,100])
const total = days.map((d,i) => [d,i >= 120 ? 102 : 100])
const forward = {columns:['date','close','h00300'],days:[]}

describe('A 股补充观察', () => {
  it('252 个交易日还原现金股息，国债只配同日，缺少全收益行情不补零', () => {
    const rates = [[days[251],1.4],[days[252],1.5]]
    const result = dividendSeries(prices,total,forward,rates)
    expect(result.latest).toEqual({date:days[252],dy:2,bond:1.5,spread:0.5})
    expect(dividendSeries(prices,total.slice(0,252),forward,rates)).toBeNull()
    expect(dividendSeries(prices,total.filter((_,i)=>i!==40),forward,rates)).toBeNull()
    expect(dividendSeries(prices,total,forward,[[days[251],1.5]])).toBeNull()
    const actual = { ...forward, days:[[days[252],100,102]] }
    expect(dividendSeries(prices,total,actual,rates,[[days[252],100,150]])).toEqual(result)
  })
  it('以连续完整月末计算 30% 分位和 12 月均线，月内读数不进入参考线', () => {
    const history = Array.from({length:60},(_,i)=>({date:new Date(Date.UTC(2020,i,28)).toISOString().slice(0,10),spread:i}))
    const latest = {date:'2025-01-03',spread:10}
    const ref = dividendReference({history,latest})
    expect(ref.q30).toBeCloseTo(17.7)
    expect(ref.ma12).toBe(53.5)
    expect(ref.weak).toBe(true)
    expect(dividendReference({history,latest:{...latest,spread:18}}).weak).toBe(false)
    expect(dividendReference({history:history.slice(1),latest})).toBeUndefined()
  })
  it('深证成指只保留 PE 与成交额同日真实观测，并排除未来日期', () => {
    const series = {code:'399001.SZ',name:'深证成指',d:days,pe:days.map((_,i)=>i===253?null:i+1),amt:days.map((_,i)=>500-i)}
    const quadrant = quadrantPoints({indices:[series],asOf:days[253]})
    expect(quadrant.at(-1)).toEqual([100,0.4,days[252],253,248])
    const raw = {dividend:null,quadrant}
    expect(readCnContext(raw,days[253])).toBeTruthy()
    expect(readCnContext(raw,days[251])).toBeUndefined()
    expect(readCnContext({...raw,quadrant:[[120,20,days[251],20,50]]},days[253])).toBeUndefined()
  })
})
