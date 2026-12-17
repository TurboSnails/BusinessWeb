import {expect,it} from 'vitest'
import {checkTarget,writtenTargets} from './reportRules'
import type {Fact, Target} from './reportTypes'
import type {Subject, Book} from './types'
import {parseBook} from './storage'
import {rowsOf,mergeBooks} from './model'
import {indexFinancial,verifyRows} from './useReports'

const today = '2026-12-18'
const subject:Subject = {market:'cn',code:'000100',decision:{
  at:'2025-10-15T02:00:00.000Z',action:'buy',why:'收入增长将持续。\n2025年报营收同比≥10%',
  wrong:'2025年报营收同比低于10%',nextCheck:'2026-03-01',
}}
const target:Target = {subject,createdAt:subject.decision.at,period:'2025',window:'annual',metric:'revenueGrowth',op:'ge',threshold:10,unit:'%'}
const fact:Fact = {period:'2025',end:'2025-12-31',disclosed:null,window:'annual',metric:'revenueGrowth',value:10,unit:'%',asOf:'2026-04-01',source:'archive',note:''}
const book:Book = {version:1,reviews:[],targets:[{...target,metric:'profitGrowth'}]}

it('独立整行且方向明确才匹配，证伪条件反向后与同一目标去重',()=>{
  expect(writtenTargets(subject)).toEqual([target])
  const read = (wrong:string)=>writtenTargets({...subject,decision:{...subject.decision,why:'观察',wrong}})
  expect(read('2025年报净利率不超过8.5%')).toMatchObject([{metric:'margin',op:'gt',threshold:8.5}])
  expect(read('2025年报净利润同比高于-5%')).toMatchObject([{metric:'profitGrowth',op:'le',threshold:-5}])
  for(const text of ['若2025年报营收同比低于10%，且连续两季下滑','2025年报营收同比低于1 0%','年报收入增长','2025年报营收同比低于10%或净利率下降']) expect(read(text)).toEqual([])
})
it('保留严格不等号、浮点边界与零值，拒绝错配期末、数据源、单位和重复结果',()=>{
  expect(checkTarget(target,[fact],today).state).toBe('met')
  expect(checkTarget({...target,op:'gt'},[fact],today).state).toBe('miss')
  expect(checkTarget({...target,op:'le'},[{...fact,value:10.000000000000002}],today).state).toBe('met')
  expect(checkTarget(target,[{...fact,value:0}],today).state).toBe('miss')
  for(const change of [{window:'ttm' as const},{period:'2024'},{unit:'亿CNY'},{end:null},{asOf:'2027-01-01'},{value:NaN}])
    expect(checkTarget(target,[{...fact,...change}],today).state).toBe('waiting')
  expect(checkTarget(target,[fact,fact],today).state).toBe('waiting')
})
it('按上市地日期限定设定时点，已知或同日结果仅供回看，采集日不当披露日',()=>{
  const late = {...target,createdAt:'2025-12-30T16:30:00.000Z'}
  expect(checkTarget(late,[fact],today).state).toBe('retro')
  const eps:Fact={...fact,window:'event',metric:'eps',unit:'CNY',period:'FY2025Q4',disclosed:'2026-01-15'}
  const rule:Target={...late,window:'event',metric:'eps',unit:'CNY',period:'2025-12-31'}
  expect(checkTarget(rule,[eps],today).state).toBe('met')
  expect(checkTarget({...rule,createdAt:'2026-01-15T00:00:00.000Z'},[eps],today).state).toBe('retro')
  expect(checkTarget({...rule,unit:'USD'},[eps],today).state).toBe('waiting')
})
it('旧版兼容，目标独立保留原判断，冲突不覆盖，备份拒绝无效期别与单位',()=>{
  const read=(b:Book)=>parseBook(JSON.stringify(b))
  expect(read({version:1,reviews:[]})).toEqual({version:1,reviews:[]})
  expect(mergeBooks(book,read(book))).toEqual(book)
  const row=rowsOf([],book)[0]
  expect(row.archived).toBe(true)
  expect(row.targets).toHaveLength(1)
  expect(verifyRows([row],{},today).get(row.key)?.results).toHaveLength(2)
  expect(()=>mergeBooks(book,{...book,targets:[{...book.targets![0],threshold:20}]})).toThrow(/冲突/)
  for(const change of [{threshold:null},{unit:'USD'},{createdAt:'2024-01-01T00:00:00.000Z'},{period:'2025-02-30'},{window:'ttm'},{metric:'foo'},{op:'~'},{other:1}])
    expect(()=>parseBook(JSON.stringify({...book,targets:[{...target,...change}]}))).toThrow()
})
it('财务库按完整证券身份关联，重复条目不能以后写覆盖前写',()=>{
  const item={m:'cn',c:'000100'}
  const lib = indexFinancial(JSON.parse(JSON.stringify({schemaVersion:1,items:[item,item]})),today)
  const row=rowsOf([],book)[0]
  const result=verifyRows([row],{financial:lib},today).get(row.key)!
  expect(result.warnings[0]).toContain('多份')
  expect(result.facts).toEqual([])
})
