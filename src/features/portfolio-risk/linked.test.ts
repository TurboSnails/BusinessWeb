import { expect, it } from 'vitest'
import { buildCatalog } from './catalog'
import { extendCatalog } from './linked'
import { summarizeRisk, overlap } from './summary'
import type { Portfolio } from './types'

const base = buildCatalog(null, {items:[
  {m:'cn',c:'601318',n:'中国平安',s:'金融'},
  {m:'hk',c:'02318',n:'中国平安',s:'保险'},
]})
const fund = { symbol:'510300',name:'测试基金',asOf:'2025-12-31',source:'https://fund.eastmoney.com/510300.html',
  members:[{symbol:'601318',currency:'CNY',weight:0.1,name:'中国平安'},
    {symbol:'02318',currency:'HKD',weight:0.02,name:'中国平安'}] }
const portfolio:Portfolio = {asOf:'2026-10-01',total:100n,cash:10n,holdings:[
  {symbol:'510300.SS',currency:'CNY',value:50n},
  {symbol:'601318',currency:'CNY',value:10n},
  {symbol:'2318',currency:'HKD',value:30n},
]}
it('按发行人合并直接和间接持股，同一只基金的两条路径只当一个来源',()=>{
  const cat=extendCatalog(base,{funds:[fund]})
  const data=summarizeRisk(portfolio,cat)
  expect(data.companies).toHaveLength(1)
  expect(data.known).toBeCloseTo(0.46)
  expect(data.unknown).toBeCloseTo(0.44)
  expect(data.companies[0].sources).toHaveLength(3)
  expect(data.companies[0].listings?.map(x=>x.key).sort()).toEqual(['cn:601318','hk:02318'])
  expect(data.sectors[0].weight).toBeCloseTo(0.46)
  expect(overlap(data,'CNY:510300.SS','HKD:2318')[0].weight).toBeCloseTo(0.06)
  const separate=summarizeRisk(portfolio,cat,false)
  expect(separate.companies).toHaveLength(2)
  expect(separate.known).toBeCloseTo(data.known)
  expect(separate.multiWeight).toBeCloseTo(0.46)
})
it('拒绝错市场、同名不同代码、重复行、无效权重和未来清单',()=>{
  for (const members of [[fund.members[0],fund.members[0]],[{...fund.members[0],weight:1.01}],
    [{...fund.members[0],symbol:'005930',currency:'USD'}]]) {
    expect(extendCatalog(base,{funds:[{...fund,members}]}).domestic?.size).toBe(0)
  }
  const cat=extendCatalog(base,{funds:[{...fund,asOf:'2026-10-02'}]})
  expect(summarizeRisk(portfolio,cat).coverage[0].kind).toBe('future')
  const distinct=extendCatalog(base,{funds:[{...fund,members:[{...fund.members[0],symbol:'600999'}]}]})
  expect(summarizeRisk(portfolio,distinct).companies).toHaveLength(2)
})
it('同名不作为依据，配对的美股与港股可以在公司库缺一侧时识别',()=>{
  const linked=extendCatalog(buildCatalog(null,null),{funds:[]})
  const data=summarizeRisk({...portfolio,holdings:[
    {symbol:'BABA',currency:'USD',value:30n},{symbol:'9988.HK',currency:'HKD',value:60n}
  ]},linked)
  expect(data.companies[0].weight).toBeCloseTo(0.9)
  expect(data.companies[0].evidence).toBeTruthy()
})

it('境内正式库清单权重守恒，核心宽基全部入库，保留未披露比例',async()=>{
  const raw=(await import('../../../data-raw/portfolio-risk/domestic.json')).default
  const cat=extendCatalog(base,raw)
  expect(cat.domestic?.size).toBe(raw.funds.length)
  for (const code of ['510300','510050','588000','159919','510500','159915']) {
    const f=cat.domestic!.get(code)!
    expect(f.full).toBe(false)
    expect(f.members.length).toBeGreaterThan(0)
    expect(f.members.reduce((t,m)=>t+m.weight,0)).toBeLessThan(1)
  }
})

it('境内基金同时披露 GOOG 与 GOOGL，分别计入再归到同一公司',()=>{
  const members=['GOOG','GOOGL'].map(symbol=>({symbol,currency:'USD',name:'Alphabet',weight:0.08}))
  const cat=extendCatalog(base,{funds:[{...fund,members}]})
  expect(cat.domestic?.get(fund.symbol)?.members.map(m=>[m.security.key,m.weight])).toEqual([['us:GOOGL',0.16]])
})

it('境内基金清单不合格时写明原因，不静默丢弃',()=>{
  const why=(patch:object)=>extendCatalog(base,{funds:[{...fund,...patch}]}).rejected?.get('CNY:'+fund.symbol)
  expect(why({asOf:'2026-02-30'})).toBe('持仓日期无效')
  expect(why({members:[fund.members[0],fund.members[0]]})).toBe('成分明细无效或重复')
  expect(why({members:[{...fund.members[0],weight:.6},{...fund.members[0],symbol:'600999',weight:.6}]})).toBe('权重合计 120.00%，超过 100%')
  expect(why({})).toBeUndefined()
})
