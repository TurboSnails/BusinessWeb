import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {simulate,match,outcome,path,backtest} from './run.mjs'
import {paired,votes} from './prepare.mjs'
import {summary} from './export.mjs'

test('不把缺失作零票，新增投票必须经过滞后，连续触线延长而非重复开仓',()=>{
  const rows=Array.from({length:15},(_,i)=>({v2:{hits:3,n:9},extra:i===0||i===2?'1---':'0---'}))
  const {starts,on}=simulate(rows,'v2',4,2)
  assert.deepEqual(starts,[2])
  assert.deepEqual([...on],[0,0,...Array(12).fill(1),0])
})

test('事件匹配先最大化一对一覆盖数，同样多时取绝对差最小',()=>{
  assert.deepEqual(match([1,12],[11,21]),[[11,1],[21,12]])
  assert.deepEqual(match([6,11],[10]),[[10,11]])
  assert.deepEqual(match([0],[11]),[])
})

test('信号日涨跌与次日涨跌不可回避，次日收盘才减仓，尾部截断不越界',()=>{
  const rows=[100,90,81,81].map((p,i)=>({d:'2024-01-0'+(i+1),p}))
  assert.equal(path(rows,[1,0,0,0],0,3,0).total,-14.5)
  assert.equal(path(rows,[1,0,0,0],0,3,10).total,-14.585)
  assert.equal(path(rows,[1,0,0,0],0,3,0,1).total,-19)
  assert.equal(outcome(rows,0,2,2),null)
  assert.ok(Math.abs(outcome(rows,0,1,2).ret+0.1)<1e-10)
})

test('按共同日算方向，份额骤减剔除，未来极值不能改动旧票',()=>{
  const d=Array.from({length:650},(_,i)=>new Date(Date.UTC(2012,0,i+1)).toISOString().slice(0,10))
  const a={d,v:d.map((_,i)=>i===21?104:100)}
  const b={d:d.filter((_,i)=>i!==5),v:d.slice(1).map((_,i)=>i===20?106:100)}
  assert.ok(Math.abs(paired(a,b).v[20]-2)<1e-9)
  assert.ok(Math.abs(paired(a).v[21]+4)<1e-9)
  a.v[22]=40
  assert.ok(Number.isNaN(paired(a).v[22]))
  const series={d,v:d.map((_,i)=>Math.sin(i))}
  const old=votes(series,d)
  series.v[600]=1e8
  assert.deepEqual(votes(series,d).slice(0,600),old.slice(0,600))
  assert.equal(old.slice(0,513).every(t=>t==='-'),true)
})

test('逐日复原冻结底版，研究结果和前端摘要均可重建',()=>{
  const r=backtest()
  assert.equal(r.late.models.v1.match.hits,7)
  assert.equal(r.late.models.v2.match.hits,8)
  assert.equal(r.late.models.v2.match.extra,3)
  assert.equal(r.late.hold.maxDD,-33.902)
  for(const [name,value] of [['./results.json',r],['../../../src/features/us-market/stressBacktestData.json',summary(r)]])
    assert.deepEqual(value,JSON.parse(readFileSync(new URL(name,import.meta.url),'utf8')))
})
