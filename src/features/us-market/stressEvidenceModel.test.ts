import { expect, it } from 'vitest'
import { evidenceRows } from './stressEvidenceModel'

const asOf='2026-01-22'
const now=new Date('2026-01-22T08:00:00Z')
const cash={id:'cash',date:'2026-01-13',value:0,start:null,carried:true}
const rows=(...items: unknown[])=>evidenceRows({asOf,rows:items},asOf,now)

it('同一天的周频互换余额和日频货币市场贡献按各自更新周期判断，保留真实零值',()=>{
  const items=rows(cash,{...cash,id:'swap'})
  expect(items.find(r=>r.id==='cash')).toMatchObject({...cash,stale:true})
  expect(items.find(r=>r.id==='swap')).toMatchObject({value:0,stale:false,carried:true})
  expect(items.filter(r=>r.value===null)).toHaveLength(5)
})

it('日期非法、重复、错期、缺起点或缺值不能冒充有效观察',()=>{
  for (const bad of [{date:'2026-01-23'},{date:'2025-02-30'},{value:null},{value:NaN},{carried:1},{id:'eem'},{id:'hyg',start:cash.date}]) {
    expect(rows({...cash,...bad}).every(r=>r.value===null)).toBe(true)
  }
  expect(rows(cash,cash).every(r=>r.value===null)).toBe(true)
  expect(evidenceRows({asOf:'2026-01-21',rows:[cash]},asOf,now).every(r=>r.value===null)).toBe(true)
})
