// 历史实验和每日前推共用同一组七票，顺序与 votes.csv 一致。
import { alignToAxis, expandingZ, LOOKBACK, DELTA } from './stress-signal.mjs'

const ms = 86400000

export function paired(a,b,kind) {
  const other = b && new Map(b.d.map((d,i)=>[d,b.v[i]]))
  const d=[],v=[],window=[]
  for (let i=0; i<a.d.length; i++) {
    const date=a.d[i], x=a.v[i], y=other?.get(date)
    if (b && !Number.isFinite(y)) continue
    if (kind==='spread') {
      d.push(date); v.push((x-y)*100)
      continue
    }
    const t=Date.parse(date), prev=window.at(-1)
    if (prev && (t-prev.t>7*ms || (!b && Math.abs(x/prev.x-1)>=0.4))) window.length=0
    window.push({t,x,y})
    if (window.length>21) window.shift()
    const start=window[0]
    // 无效窗口也占一个日期，避免沿用跳变前的数据。
    d.push(date)
    v.push(window.length===21 && t-start.t<=40*ms ? 100*((b ? y/start.y : 1)-x/start.x) : NaN)
  }
  return {d,v}
}

export function columns(s) {
  return {
    eem:paired(s.eem), hyg:paired(s.hyg),
    ieac:paired(s.ieac,s.ibgx), ihyg:paired(s.ihyg,s.ibgx),
    de:paired(s.corp,s.pub,'spread'), cash:s.cash,
    swap:{d:s.swap.d,v:s.swap.v.map(Math.log1p)},
  }
}

export function votes(series,axis) {
  const z=expandingZ(alignToAxis(series,axis))
  return Array.from(z,(value,i)=>{
    const delta=value-z[i-LOOKBACK]
    return !Number.isFinite(delta) ? '-' : delta>DELTA ? '1' : '0'
  })
}
