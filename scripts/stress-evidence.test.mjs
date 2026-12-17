import test from 'node:test'
import assert from 'node:assert/strict'
import { buildEvidence, parseEvidence } from './lib/stress-evidence.mjs'

const days = Array.from({length:23}, (_,i)=>'2026-01-'+String(i+1).padStart(2,'0'))
const day = days[21]
const series = (end, dates=days) => ({d:dates, v:dates.map(d=>d>day ? 999 : d===day ? end : 100)})
const compute = (sources, prior) => Object.fromEntries(buildEvidence(sources,day,prior).rows.map(r=>[r.id,r]))

test('按 20 个间隔计算份额变化，回报差只看共同交易日，忽略未来值', () => {
  const rows=compute({eem:series(110),hyg:series(80),ieac:series(101),ihyg:series(97),
    ibgx:series(102,days.filter(d=>d!==days[6]))})
  assert.deepEqual(rows.eem,{id:'eem',date:day,start:days[1],value:10,carried:false})
  assert.equal(rows.hyg.value,-20)
  assert.equal(rows.ieac.start,days[0])
  assert.equal(rows.ieac.value,-1)
  assert.equal(rows.ihyg.value,-5)
})

test('两条收益率取最后共同日转为基点，真实零与无数据分开', () => {
  const rows=compute({corp:{d:[days[20],day],v:[3.2,4]},pub:{d:[days[20]],v:[3.5]},cash:series(0)})
  assert.equal(rows.de.date,days[20])
  assert.equal(rows.de.value,-30)
  assert.equal(rows.cash.value,0)
  assert.equal(rows.swap.value,null)
  assert.equal(rows.swap.date,null)
})

test('拒绝不足 21 个点、拆并份额、长缺口和无效端点', () => {
  const rows=compute({eem:series(200),hyg:series(90,days.slice(2)),ieac:series(0),ibgx:series(100),
    ihyg:series(100,['2025-09-01',...days.slice(2)])})
  for (const id of ['eem','hyg','ieac','ihyg']) assert.equal(rows[id].value,null)
})

test('来源缺失或倒退只沿用原观察日，同日恢复可用零值覆盖', () => {
  const prior=buildEvidence({cash:series(9),swap:series(0),eem:series(108)},day)
  const rows=compute({cash:series(0),eem:series(105,days.slice(0,21))},prior)
  assert.equal(rows.cash.carried,false)
  assert.equal(rows.cash.value,0)
  assert.deepEqual(rows.swap,{id:'swap',date:day,start:null,value:0,carried:true})
  assert.deepEqual(rows.eem,{id:'eem',date:day,start:days[1],value:8,carried:true})
  assert.equal(compute({},{rows:{}}).eem.value,null)
  for (const date of ['2026-01-24','2025-02-30']) {
    assert.equal(compute({},{rows:[{id:'cash',value:1,date,start:null}]}).cash.value,null)
  }
})

test('核对机构序列与单位，拒绝错列、错代码和 HTML', () => {
  const corp='"",BBSIS.D.I.UMR.RD.EUR.X2000.B.A.A.R.A.A._Z._Z.A,\nBBK_UNIT_ENG,percent,\n2026-01-22,3.22,'
  const cash='KEY,TIME_PERIOD,OBS_VALUE\nCISS.D.U2.Z0Z.4F.EC.SS_MMN.CON,2026-01-22,0.04'
  const swap='observation_date,SWPT\n2026-01-22,121'
  assert.equal(parseEvidence('corp',corp).v[0],3.22)
  assert.equal(parseEvidence('cash',cash).v[0],0.04)
  assert.equal(parseEvidence('swap',swap).v[0],121)
  for (const [key,raw] of [['pub',corp],['corp',corp.replace('percent','bp')],['cash',cash.replace('MMN','XXX')],
    ['swap',swap.replace('SWPT','WRMFNS')],['eem','<html>error</html>']]) assert.throws(()=>parseEvidence(key,raw))
})
