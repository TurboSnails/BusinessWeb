import { expect, it } from 'vitest'
import { compareHistory, simulate, normalizeSymbol } from './rebalance'
import { assess, emptyLimits } from './healthModel'
import { summarizeRisk } from './summary'
import type { Portfolio, Catalog } from './types'

const base:Portfolio={asOf:'2026-02-09',total:10000n,cash:2000n,holdings:[
  {currency:'USD',symbol:'AAA',value:5000n},
  {currency:'USD',symbol:'FUND',value:3000n},
]}
const company={key:'us:AAA',symbol:'AAA',name:'样本公司',sector:'信息技术'}
const catalog:Catalog={
  security:s=>s==='AAA'?company:undefined,sectorAsOf:null,
  funds:new Map([['FUND',{symbol:'FUND',asOf:'2026-02-01',full:false,members:[{security:company,weight:0.5}]}]]),
}

it('公司限额合并直接持股和基金，未披露的部分不可给出确定的安全结论',()=>{
  const data=summarizeRisk(base,catalog)
  expect(assess(data,emptyLimits).configured).toBe(false)
  const result=assess(data,{company:60,sector:70})
  expect(result.over[0].weight).toBeCloseTo(.65)
  expect(result.over[0].gap).toBeCloseTo(.05)
  expect(result.uncertain[0].kind).toBe('行业')
  expect(assess(data,{company:65,sector:null}).at).toHaveLength(1)
  expect(assess(data,{company:90,sector:null}).state).toContain('覆盖不全')
})

it('保留未编辑的原始分值，清仓和新增按现金结算，不修改原组合',()=>{
  const next=simulate(base,[{currency:'USD',symbol:'AAA',target:'0'},{currency:'CNY',symbol:'510300',target:'32.57'}])
  expect(next.cash).toBe(3743n)
  expect(next.holdings.map(h=>h.value)).toEqual([3000n,3257n])
  expect(base.holdings[0].value).toBe(5000n)
  const tiny={...base,total:10003n,cash:2003n}
  expect(simulate(tiny,[])).toEqual(tiny)
  expect(normalizeSymbol('sh510300','CNY')).toBe('510300')
  expect(normalizeSymbol('700.hk','HKD')).toBe('00700')
  for (const target of ['-1','0.001','1e2','101','80','']) {
    expect(()=>simulate(base,[{symbol:'AAA',currency:'USD',target}])).toThrow()
  }
})

it('固定共同样本比较回撤。任一证券缺失、旧或未覆盖时不比较',()=>{
  const dates=Array.from({length:40},(_,i)=>new Date(Date.UTC(2026,0,1+i)).toISOString().slice(0,10))
  const series={dates,values:dates.map((_,i)=>i===10?50:100)}
  const prices={'USD:AAA':series,'USD:FUND':{dates,values:dates.map(()=>100)}}
  const next=simulate(base,[{symbol:'AAA',currency:'USD',target:'0'}])
  const result=compareHistory(base,next,{prices})
  expect(result?.before).toBeCloseTo(-.25)
  expect(result?.after).toBe(0)
  expect(compareHistory(base,next,{prices:{'USD:FUND':series}})).toBeNull()
  const stale={...base,asOf:'2026-03-01'}
  expect(compareHistory(stale,stale,{prices})).toBeNull()
  expect(compareHistory(base,simulate(base,[{symbol:'NEW',currency:'USD',target:'5'}]),{prices})).toBeNull()
})
