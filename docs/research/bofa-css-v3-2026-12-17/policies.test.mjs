import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { study, summaryFile, targets } from './policies.mjs'
import { readData, simulate } from './run.mjs'

test('四区间旧回测与新路径一致，三档延迟、三档费用均可重建',()=>{
  const old=JSON.parse(readFileSync(new URL('./results.json',import.meta.url)))
  const result=study()
  assert.deepEqual(result,JSON.parse(readFileSync(summaryFile)))
  for (const [period,models] of Object.entries(result[2])) {
    const prev=old[period].models.seven
    assert.equal(models.half.cagr,prev.defense.cagr)
    assert.equal(models.half.maxDD,prev.defense.maxDD)
    assert.deepEqual(models.half.fees,prev.fees)
  }
})
test('固定仓位逐日重合，月内后续价格无法影响已知趋势',()=>{
  const {rows}=readData()
  const daily=targets(rows,2), ref=simulate(rows,'v2',7,2)
  daily.forEach((r,i)=>{ if(r.date>='2013') assert.equal(r.weights.half,ref.on[i] ? 0.5 : 1) })
  const j=rows.findIndex(r=>r.d==='2020-03-10')
  rows[j].p=1e8
  const marchEnd=rows.findIndex(r=>r.d.startsWith('2020-04'))
  assert.deepEqual(targets(rows,2).slice(0,marchEnd).map(r=>r.weights),daily.slice(0,marchEnd).map(r=>r.weights))
})
