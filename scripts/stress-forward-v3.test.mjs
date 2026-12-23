import test from 'node:test'
import assert from 'node:assert/strict'
import { laggedVotes, updateV3, validateV3 } from './lib/stress-forward-v3.mjs'
import { policyWeights, simulatePath } from './lib/stress-policies.mjs'

const days = Array.from({length:1100},(_,i)=>new Date(Date.UTC(2024,5,1+i)))
  .filter(d=>![0,6].includes(d.getUTCDay())).map(d=>d.toISOString().slice(0,10))
const start = days.indexOf('2026-12-18')
const series = {d:days,v:days.map((_,i)=>100+Math.sin(i/8))}
const sources = Object.fromEntries(['eem','hyg','ieac','ihyg','ibgx','corp','pub','cash','swap'].map(k=>[k, ['pub','ibgx'].includes(k) ? {d:days, v:days.map(()=>100)} : series]))
function input(i, hits=0) {
  const axis=days.slice(0,start+i+1), date=axis.at(-1)
  return {axis,acwi:axis.map((_,j)=>2000-j), primary:{date,n:21,hits:0}, latest:{ date, n:27, hits }, sources, live:true, now:new Date(date+'T22:30Z')}
}
function run(length, skip=-1) {
  let book
  for(let i=0;i<length;i++) if (i!==skip) book=updateV3(book,input(i,i===10||i===12?26:0))
  return book
}
test('仅开放当日收盘后至次晨窗口，重放、盘中、过期以及同日修订均不补写',()=>{
  const sample=input(0)
  for (const row of [input(-1),{...sample,live:false},...['2026-12-18T21:30Z','2026-12-19T14:30Z'].map(t=>({...sample,now:new Date(t)}))]) {
    assert.equal(updateV3(undefined,row).rows.length,0)
  }
  const first=updateV3(undefined,{...sample,now:new Date('2026-12-19T06:30Z')})
  assert.equal(first.rows.length,1)
  const copy=JSON.parse(JSON.stringify(first))
  const changed=input(0,25)
  changed.acwi[changed.acwi.length-1]=1
  assert.deepEqual(updateV3(first,changed),copy)
  assert.deepEqual(updateV3(first,{...input(1),live:false}),copy)
  copy.rows[0].close+=1
  assert.throws(()=>validateV3(copy),/拒绝覆盖/)
  copy.rows[0].close-=1
  copy.rows[0].peak=1
  assert.throws(()=>validateV3(copy),/拒绝覆盖/)
  assert.throws(()=>validateV3(null),/拒绝覆盖/)
})
test('两日滞后只看截止日和更早的数据，缺少基准时两项相对回报都缺失',()=>{
  const {axis}=input(0)
  const old=laggedVotes(sources,axis)
  assert.equal(old.extraDate,axis.at(-3))
  const revised={d:days,v:days.map((d,i)=>d>axis.at(-3)?1e9:series.v[i])}
  assert.deepEqual(laggedVotes({...sources,swap:revised,eem:revised},axis),old)
  assert.equal(laggedVotes({...sources,ibgx:null},axis).extra.slice(2,4),'--')
  const stale={d:days.slice(0,start-7),v:series.v.slice(0,start-7)}
  assert.equal(laggedVotes({...sources,hyg:stale},axis).extra[1],'-')
})
test('覆盖不足保留当日价格，禁用新目标，恢复时重新积累十日',()=>{
  const book=run(10)
  assert.equal(book.rows[8].weights,null)
  assert.equal(book.rows[9].weights.half,1)
  for(const update of [{latest:null},{latest:{...input(10).latest,n:25}},{sources:{...sources,swap:null}}]){
    const bad=updateV3(book,{...input(10,26),...update})
    assert.equal(bad.rows.at(-1).tally,null)
    assert.equal(bad.rows.at(-1).weights,null)
    assert.equal(updateV3(bad,input(11,26)).rows.at(-1).streak,1)
  }
})
test('延续期不重复建事件，按下一收盘计算21和63日，已冻结路径可往返',()=>{
  const book=run(75)
  assert.equal(book.events.length,1)
  assert.equal(book.rows[21].weights.half,.5)
  assert.equal(book.rows[22].weights.half,1)
  const entry=book.rows[11]
  assert.deepEqual(book.events[0],{date:book.rows[10].date,entry:entry.date,
    r21:book.rows[32].close/entry.close-1,r63:book.rows[74].close/entry.close-1})
  assert.equal(book.paths.main.trades,0)
  assert.equal(book.paths.base.trades,2)
  assert.equal(book.paths.half.trades,2)
  assert.deepEqual(validateV3(JSON.parse(JSON.stringify(book))),book)
  const partial=run(32)
  assert.equal(partial.events[0].r21,null)
  assert.deepEqual(book.rows.slice(0,32),partial.rows)
})
test('来源事后抹掉前一天收盘，账本里那天还在：不算断档，也不清零连续天数',()=>{
  const book=run(5)
  const next=input(5)
  const lost=book.rows.at(-1).date, i=next.axis.indexOf(lost)
  const axis=next.axis.filter(d=>d!==lost), acwi=next.acwi.filter((_,j)=>j!==i)
  const row=updateV3(book,{...next,axis,acwi}).rows.at(-1)
  assert.equal(row.gap,false)
  assert.equal(row.streak,6)
})
test('断档不补成交，不把更晚的日期当成入场或到期日',()=>{
  const book=run(35,11)
  assert.ok(book.rows[11].gap)
  assert.equal(book.events[0].entry,null)
  assert.equal(book.events[0].r21,null)
  // 第 12 日再触线，重新积满十日后才允许调仓，此前无成交。
  assert.equal(simulatePath(book.rows.slice(0,21),'half').trades,0)
  assert.equal(book.paths.half.trades,2)
  assert.equal(book.events.length,1)
})
test('分档边界、趋势过滤和次日收盘交易成本',()=>{
  for (const [peak,w] of [[.3999,1],[.4,.75],[.5,.5],[.6,.25]]) {
    assert.equal(policyWeights(peak,false).dynamic,w)
    assert.equal(policyWeights(peak,false).both,w)
    assert.equal(policyWeights(peak,true).both,1)
    assert.equal(policyWeights(peak,true).trend,1)
  }
  assert.equal(policyWeights(.6,null),null)
  const rows=[100,90,81].map(close=>({close,weights:policyWeights(.6,false)}))
  const m=simulatePath(rows,'dynamic')
  assert.ok(Math.abs(m.total-(.9*(1-.00075)*.975-1))<1e-12)
  assert.equal(m.trades,1)
  assert.equal(simulatePath(rows,'dynamic',0,1).weight,1)
})
