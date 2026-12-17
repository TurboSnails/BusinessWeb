import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { episodesOf, THRESHOLD, MIN_COMPONENTS } from '../../../scripts/lib/stress-signal.mjs'

const csv = path => readFileSync(new URL(path,import.meta.url),'utf8').trim().split(/\r?\n/).slice(1).map(line=>line.split(','))
const avg = xs => xs.length ? xs.reduce((a,b)=>a+b,0)/xs.length : null
const pct = r => r===null ? null : +(r*100).toFixed(3)
function median(xs) {
  const sorted=[...xs].sort((a,b)=>a-b)
  const n=xs.length
  return n ? (sorted[(n-1)>>1]+sorted[n>>1])/2 : null
}

export function readData() {
  const votes = new Map(csv('./votes.csv'))
  const base = csv('../bofa-css-v2-2026-12-01/signals_v2.csv').filter(([d])=>d>='2012-01-01')
  const ref = csv('../bofa-css-2026-12-01/bofa_table.csv').map(r=>r[1])
  const decode = (s,n,on) => {
    const hits=Math.round(Number(s)*Number(n))
    assert(s && +n>=MIN_COMPONENTS && hits>=0 && hits<=+n && Math.abs(hits/n-Number(s))<=0.000051)
    assert(on==='1'||on==='0')
    return {hits,n:+n,on:+on}
  }
  const rows=base.map(([d,s,n,on,s2,n2,on2,p],i)=>{
    const extra=votes.get(d)
    assert(/^[01-]{7}$/.test(extra) && +p>0 && (!i || base[i-1][0]<d),d)
    return {d,p:+p,v1:decode(s,n,on),v2:decode(s2,n2,on2),extra}
  })
  assert.equal(rows.at(-1).d,'2026-11-30')
  return {rows,ref}
}

export function simulate(rows,base,count,lag=2) {
  const trig=rows.map((row,i)=>{
    const votes=i>=lag ? rows[i-lag].extra.slice(0,count) : ''
    const n=row[base].n+votes.replaceAll('-','').length
    const hits=row[base].hits+votes.replace(/[^1]/g,'').length
    return n>=MIN_COMPONENTS && hits/n>=THRESHOLD
  })
  const {on,eps}=episodesOf(trig)
  // 原表从 2012 年取一年缓冲，不能截断跨年延续期。
  if (!count) rows.forEach((r,i)=>{ if(r.d>='2013') assert.equal(on[i],r[base].on,r.d) })
  return {on,starts:eps.map(e=>e[0])}
}

// 按日期排序的一对一配对。绝对差下有序配对不会劣于交叉配对。
export function match(starts,official,tolerance=10) {
  const grid=Array.from({length:official.length+1},()=>Array.from({length:starts.length+1},()=>({pairs:[],cost:0})))
  for(let i=1;i<=official.length;i++) for(let j=1;j<=starts.length;j++){
    const choices=[grid[i-1][j],grid[i][j-1]]
    const diff=Math.abs(official[i-1]-starts[j-1])
    if(diff<=tolerance){
      const prev=grid[i-1][j-1]
      choices.push({pairs:[...prev.pairs,[official[i-1],starts[j-1]]],cost:prev.cost+diff})
    }
    grid[i][j]=choices.sort((a,b)=>b.pairs.length-a.pairs.length||a.cost-b.cost)[0]
  }
  return grid.at(-1).at(-1).pairs
}

export function outcome(rows,i,h,end) {
  const buy=i+1, sell=buy+h
  if (sell>end) return null
  const low=Math.min(...rows.slice(buy,sell+1).map(r=>r.p))
  return {ret:rows[sell].p/rows[buy].p-1,low:low/rows[buy].p-1}
}

export function path(rows,on,first,last,fee=10,fixed=null) {
  let nav=1, peak=1, drawdown=0, exposure=0, turnover=0, weight=fixed??1
  let trough=null
  for(let i=first+1;i<=last;i++){
    exposure+=weight
    const target=fixed??(on[i-1]?0.5:1)
    const trade=Math.abs(target-weight)
    const ret=weight*(rows[i].p/rows[i-1].p-1)
    nav*=(1+ret)*(1-trade*fee/10000)
    turnover+=trade
    weight=target
    peak=Math.max(nav,peak)
    if(nav/peak-1<drawdown){drawdown=nav/peak-1;trough=rows[i].d}
  }
  const years=(Date.parse(rows[last].d)-Date.parse(rows[first].d))/86400000/365.25
  return {cagr:pct(nav**(1/years)-1), maxDD:pct(drawdown),trough, exposure:exposure/(last-first), turnover, total:pct(nav-1)}
}

const specs={v1:['v1',0],v2:['v2',0],four:['v2',4],seven:['v2',7],v1seven:['v1',7]}
const periods={early:['2013','2019'],late:['2020','2026'],after2020:['2021','2026'],all:['2013','2026']}
const cut='2025-12-31'
function evaluate(rows,ref,signals,[from,to]){
  const first=rows.findIndex(r=>r.d>=from)
  const last=rows.findLastIndex(r=>r.d.slice(0,4)<=to)
  const official=ref.filter(d=>d>=from && d<=cut && d.slice(0,4)<=to).map(d=>rows.findIndex(r=>r.d>=d))
  const metrics={}
  for(const h of [21,63]){
    const all=[]
    for(let i=first;i+1+h<=last;i++) all.push(rows[i+1+h].p/rows[i+1].p-1)
    metrics[h]=pct(avg(all))
  }
  const models={}
  for(const [id,{on,starts}] of Object.entries(signals)){
    const events=starts.filter(i=>first<=i && i<=last)
    const eligible=events.filter(i=>rows[i].d<=cut)
    const pairs=match(eligible,official)
    const matched=new Map(pairs.map(([a,b])=>[b,a]))
    const forward={}
    for(const h of [21,63]){
      const valid=events.map(i=>outcome(rows,i,h,last)).filter(Boolean)
      const r=valid.map(x=>x.ret)
      forward[h]={n:r.length,mean:pct(avg(r)),median:pct(median(r)),win:pct(avg(r.map(v=>Number(v>0)))),
        down5:valid.filter(x=>x.low<=-0.05).length}
    }
    const defense=path(rows,on,first,last)
    const fixed=path(rows,on,first,last,0,defense.exposure)
    models[id]={match:{signals:eligible.length,official:official.length,hits:pairs.length,extra:eligible.length-pairs.length,
      missed:official.filter(i=>!pairs.some(([a])=>a===i)).map(i=>rows[i].d),
      f1:+(2*pairs.length/(eligible.length+official.length)).toFixed(4),lag:avg(pairs.map(([a,b])=>b-a))},
      events:events.map(i=>({date:rows[i].d,match:rows[i].d>cut?'outside':matched.has(i)?rows[matched.get(i)].d:null,
        r21:pct(outcome(rows,i,21,last)?.ret??null),r63:pct(outcome(rows,i,63,last)?.ret??null)})),
      forward,defense,fixed,fees:[0,10,20].map(f=>path(rows,on,first,last,f).cagr)}
  }
  return {from:rows[first].d,to:rows[last].d,days:last-first+1,hold:path(rows,[],first,last,0,1),unconditional:metrics,models}
}

export function backtest(){
  const {rows,ref}=readData()
  const signals=Object.fromEntries(Object.entries(specs).map(([id,params])=>[id,simulate(rows,...params)]))
  const results=Object.fromEntries(Object.entries(periods).map(([key,dates])=>[key,evaluate(rows,ref,signals,dates)]))
  results.sensitivity=[1,2,5].map(lag=>{
    const signal=simulate(rows,'v2',7,lag)
    const {match,forward,defense}=evaluate(rows,ref,{signal},periods.late).models.signal
    return {lag,match,forward,defense}
  })
  const muted=rows.map(r=>({...r,extra:r.extra.replaceAll('1','0')}))
  const zero=simulate(muted,'v2',7)
  const control=evaluate(rows,ref,{zero},periods.late).models.zero
  const first=rows.findIndex(r=>r.d>='2020')
  const actual=results.late.models.seven.defense
  const shifted=Array.from({length:60},(_,i)=>{
    const lag=(i+1)*21+2
    assert(rows.slice(first-lag-10,rows.length-lag).every(r=>!r.extra.includes('-')))
    const {on}=simulate(rows,'v2',7,lag)
    const {cagr,maxDD}=path(rows,on,first,rows.length-1)
    return {lag,cagr,maxDD}
  })
  results.diagnostic={
    zero:{match:control.match,defense:control.defense},
    n:shifted.length,
    higher:shifted.filter(p=>p.cagr>=actual.cagr).length,
    shallower:shifted.filter(p=>p.maxDD>=actual.maxDD).length,
    both:shifted.filter(p=>p.cagr>=actual.cagr && p.maxDD>=actual.maxDD).length,
    shifted,
  }
  return results
}

if (process.argv[1]===fileURLToPath(import.meta.url)){
  const r=backtest()
  writeFileSync(new URL('./results.json',import.meta.url),JSON.stringify(r,null,2)+'\n')
  for(const key of Object.keys(periods)){
    const p=r[key]
    console.log(key,p.from,p.to,p.days,'hold',p.hold.cagr,p.hold.maxDD,'unconditional',p.unconditional)
    for(const [id,m] of Object.entries(p.models)){
      console.log(id,m.match.hits+'/'+m.match.official,m.match.extra,m.match.f1,'21d',m.forward[21].n,m.forward[21].mean,'63d',m.forward[63].mean,'defense',m.defense.cagr,m.defense.maxDD,'fixed',m.fixed.cagr)
    }
  }
  console.log(r.sensitivity.map(s=>[s.lag,s.match.f1,s.defense.cagr,s.defense.maxDD]))
}
