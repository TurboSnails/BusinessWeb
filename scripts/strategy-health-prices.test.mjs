import { test } from 'node:test'
import assert from 'node:assert/strict'
import { extend } from './strategy-health-prices.mjs'
const now = new Date('2026-12-02T23:00Z')
function data() {
  return Object.fromEntries(['SPY','BIL','KMLM','DBMF'].map(symbol=>[symbol,{chart:{result:[{
    meta:{symbol,currency:'USD',dataGranularity:'1d'},
    timestamp:['2026-11-30','2026-12-01','2026-12-02'].map(d=>Date.parse(d+'T14:30Z')/1000),
    indicators:{adjclose:[{adjclose:[100,110,99]}],quote:[{close:[10,11,20]}]},
  }]}}]))
}
test('只用复权收盘，17时前排除未结束交易日，追加时不因分红改写旧收益',()=>{
  const input=data()
  const old=extend(null,input,new Date('2026-12-02T20:00Z'))
  assert.deepEqual(old.rows,[['2026-12-01',0.1,0.1,0.1,0.1]])
  input.SPY.chart.result[0].indicators.adjclose[0].adjclose=[90,100,90]
  const next=extend(old,input,now)
  assert.deepEqual(next.rows,[...old.rows,['2026-12-02',-0.1,-0.1,-0.1,-0.1]])
  assert.deepEqual(extend(next,input,now),next)
})
test('不接收串码、缺日、原价替代、币种错误或乱序',()=>{
  for (const mutate of [
    r=>r.meta.symbol='FAKE',r=>r.meta.currency='HKD',r=>r.indicators.adjclose=[],
    r=>r.indicators.adjclose[0].adjclose[1]=null,r=>r.timestamp.reverse(),
  ]) {
    const input=data()
    mutate(input.BIL.chart.result[0])
    assert.throws(()=>extend(null,input,now))
  }
})
test('已冻结那天的收盘被来源改成空值时，按冻结涨跌幅还原后继续追加，旧行不变',()=>{
  const old=extend(null,data(),new Date('2026-12-02T20:00Z'))
  const input=data()
  // 分红回改后整段复权价变小，12-01 又成了空值
  for (const symbol of Object.keys(input)) input[symbol].chart.result[0].indicators.adjclose[0].adjclose=[90,null,89.1]
  const next=extend(old,input,now)
  assert.deepEqual(next.rows,[...old.rows,['2026-12-02',-0.1,-0.1,-0.1,-0.1]])
  // 前一天也没有价时仍然停下
  for (const symbol of Object.keys(input)) input[symbol].chart.result[0].indicators.adjclose[0].adjclose=[null,null,89.1]
  assert.throws(()=>extend(old,input,now),/缺失 2026-12-01/)
})
test('冻结行有改正记录时，还原价按改正后的涨跌幅算，改正记录随档保留',()=>{
  const old={...extend(null,data(),new Date('2026-12-02T20:00Z')),corrections:[{date:'2026-12-01',symbol:'KMLM',value:0.2,reason:'漏记分红'}]}
  const input=data()
  for (const symbol of Object.keys(input)) input[symbol].chart.result[0].indicators.adjclose[0].adjclose=[100,null,99]
  const next=extend(old,input,now)
  assert.deepEqual(next.rows.at(-1),['2026-12-02',-0.1,-0.1,-0.1,-0.175])
  assert.deepEqual(next.rows[0],old.rows[0])
  assert.deepEqual(next.corrections,old.corrections)
})
