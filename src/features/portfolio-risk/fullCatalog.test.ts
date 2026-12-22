import { expect, it } from 'vitest'
import { buildCatalog } from './catalog'
import { fullCatalog } from './fullCatalog'

const base=buildCatalog({holdings:{XYZ:{asOf:'2026-09-30',top:[{ticker:'AAPL',weight:.1}]}}},null)
const sample={asOf:'2026-06-30',sourceUrl:'https://example.org/holdings',rows:[
  ['BILL',.1,'Bill.Com Holdings Inc.'],['HEI A',.4,'HEICO Corp. Class A'],['IXTH7',.01,'future'],
]}
const raw={usd:{XYZ:sample},domestic:{funds:[]}}
it('保留有名称佐证的 BILL 和 A 类股票，未识别期货不分摊',()=>{
  const cat=fullCatalog(base,raw,null,'2026-12-18')
  const f=cat.funds.get('XYZ')
  expect(f?.members.map(m=>m.security.symbol)).toEqual(['HEI-A','BILL'])
  expect(f).toMatchObject({full:false,reportedCount:3,unparsedCount:1})
  expect(base.funds.get('XYZ')?.members[0].security.symbol).toBe('AAPL')
})
it('不使用未来、超额、重复的完整表，不与摘要拼接',()=>{
  for (const x of [{...sample,asOf:'2027-12-31'},{...sample,rows:[...sample.rows,['MSFT',.7,'Microsoft']]},
    {...sample,rows:[...sample.rows,sample.rows[0]]}]) {
    expect(fullCatalog(base,{...raw,usd:{XYZ:x}},null,'2026-12-18').funds.get('XYZ')).toBe(base.funds.get('XYZ'))
  }
})
it('完整表合计略超 100% 属于取整误差，照常采用；明显超额时沿用摘要',()=>{
  const at=(w:number)=>fullCatalog(base,{...raw,usd:{XYZ:{...sample,rows:[['AAPL',.5,'Apple'],['MSFT',w,'Microsoft']]}}},null,'2026-12-18')
  expect(at(.5005).funds.get('XYZ')).toMatchObject({full:true,reportedCount:2})
  expect(at(.55).funds.get('XYZ')).toBe(base.funds.get('XYZ'))
  expect(at(.55).rejected?.size).toBe(0)
})
it('摘要异常但明细合格时采用明细并解除异常，两份都不合格才继续报告',()=>{
  const bad=buildCatalog({holdings:{XYZ:{asOf:'2026-09-30',all:[['AAPL',.6],['MSFT',.6]]}}},null)
  expect(bad.rejected?.has('USD:XYZ')).toBe(true)
  const fixed=fullCatalog(bad,raw,null,'2026-12-18')
  expect(fixed.funds.has('XYZ')).toBe(true)
  expect(fixed.rejected?.size).toBe(0)
  expect(fullCatalog(bad,{...raw,usd:{}},null,'2026-12-18').rejected?.has('USD:XYZ')).toBe(true)
})
