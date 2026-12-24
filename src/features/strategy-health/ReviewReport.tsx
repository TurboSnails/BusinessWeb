import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import type { Health } from './health'
import { plainOf } from './plain'
import { periodReport, reportDates, type Period } from './reports'

function amount(n:number, unit='%') {
  if (Math.abs(n)<1e-12) return '0.00'+unit
  return (n<0?'−':'+')+(Math.abs(n)<0.00005?'<0.01':(Math.abs(n)*100).toFixed(2))+unit
}
const kinds={behind:'比对照少赚',drawdown:'跌得多'}

export function ReviewReport({rows,clearSearch}:{rows:Health[];clearSearch:()=>void}) {
  const [period,setPeriod]=useState<Period>('week')
  const [selection,select]=useState('')
  const dates=useMemo(()=>reportDates(rows,period),[rows,period])
  const start=dates.includes(selection)?selection:dates[0]
  const entries=useMemo(()=>start?periodReport(rows,period,start):[],[rows,period,start])
  const ahead=entries.filter(x=>x.gap>1e-12).length
  const behind=entries.filter(x=>x.gap < -1e-12).length
  const opened=entries.reduce((n,x)=>n+x.opened.length,0)
  const closed=entries.reduce((n,x)=>n+x.closed.length,0)
  return <section className="shr-report" id="health-report" aria-label="周报和月报">
    <div className="sh-tools">
      <h3>这一段谁赚谁亏</h3>
      <div className="shr-switch">{(['week','month'] as const).map(key=>
        <button key={key} aria-pressed={key===period} onClick={()=>{setPeriod(key);select('')}}>{key==='week'?'周报':'月报'}</button>)}</div>
      {start && <select aria-label="看哪一段" value={start} onChange={e=>select(e.target.value)}>
        {dates.map(d=><option key={d} value={d}>{period==='week'?d+' 当周':d.slice(0,7)}{d===dates[0]?' · 最新有记录':''}</option>)}
      </select>}
    </div>
    {!entries.length ? <p>还没有这一{period==='week'?'周的记录，按月记的策略请看月报':'月的记录'}。</p> : <>
      <p aria-live="polite">这一段有 <b>{entries.length}</b> 个策略有成绩，
        {ahead} 个比对照好，{behind} 个比对照差，{entries.length-ahead-behind} 个一样。
        变差 {opened} 次，恢复 {closed} 次。</p>
      <div className="shr-rows">
        {entries.map(x=><div className="shr-line" key={x.id}>
          <div><Link onClick={clearSearch} to={'?view=recap&strategy='+encodeURIComponent(x.id)+'#health-'+encodeURIComponent(x.id)}>{plainOf(x).title} ↘</Link>
            <small>{x.from} 至 {x.to} · 对照：{plainOf(x).versus}</small>
            {(x.opened.length>0 || x.closed.length>0) && <small>
              {[...x.opened.map(k=>'开始提醒：'+kinds[k]),...x.closed.map(k=>'恢复：'+kinds[k])].join('、')}</small>}
          </div>
          <span>它<b>{amount(x.strategy)}</b></span><span>对照<b>{amount(x.benchmark)}</b></span>
          <span>相差<b>{amount(x.gap,' 个百分点')}</b></span><span>离最高点<b>{amount(x.drawdown)}</b></span>
        </div>)}
      </div>
    </>}
    <small>自动算的，{period==='week'?'一周从周一算起':'按自然月算'}，可能不足整{period==='week'?'周':'月'}。只作参考、数据没对上的不算在内。点名字看详情。</small>
  </section>
}
