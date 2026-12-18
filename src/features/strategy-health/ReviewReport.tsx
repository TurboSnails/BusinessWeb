import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import type { Health } from './health'
import { currentPair, periodReport, reportDates, type Period } from './reports'

function amount(n:number, unit='%') {
  if (Math.abs(n)<1e-12) return '0.00'+unit
  return (n<0?'−':'+')+(Math.abs(n)<0.00005?'<0.01':(Math.abs(n)*100).toFixed(2))+unit
}
const kinds={behind:'落后',drawdown:'回撤'}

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
  return <section className="shr-report" id="health-report" aria-label="策略自动复盘">
    <div className="sh-tools">
      <h3>自动复盘</h3>
      <div className="shr-switch">{(['week','month'] as const).map(key=>
        <button key={key} aria-pressed={key===period} onClick={()=>{setPeriod(key);select('')}}>{key==='week'?'周报':'月报'}</button>)}</div>
      {start && <select aria-label="复盘期间" value={start} onChange={e=>select(e.target.value)}>
        {dates.map(d=><option key={d} value={d}>{period==='week'?d+' 当周':d.slice(0,7)}{d===dates[0]?' · 最新有记录':''}</option>)}
      </select>}
    </div>
    {!entries.length ? <p>暂无可复盘的{period==='week'?'周度区间，月频策略请查看月报':'月度区间'}。</p> : <>
      <p aria-live="polite">本期有 <b>{entries.length}</b> 条策略可复盘，
        {ahead} 条跑赢基准，{behind} 条跑输，{entries.length-ahead-behind} 条持平。
        新触发 {opened} 次预警，解除 {closed} 次。</p>
      <div className="shr-rows">
        {entries.map(x=><div className="shr-line" key={x.id}>
          <div><Link onClick={clearSearch} to={'?view=recap&strategy='+encodeURIComponent(x.id)+'#health-'+encodeURIComponent(x.id)}>{x.name} ↘</Link>
            <small>{x.from} 至 {x.to} · {x.basis}</small>
            {(x.opened.length>0 || x.closed.length>0) && <small>
              {[...x.opened.map(k=>'触发'+kinds[k]),...x.closed.map(k=>'解除'+kinds[k])].join('、')}</small>}
          </div>
          <span>策略<b>{amount(x.strategy)}</b></span><span>基准<b>{amount(x.benchmark)}</b></span>
          <span>收益差<b>{amount(x.gap,' 个百分点')}</b></span><span>期末回撤<b>{amount(x.drawdown)}</b></span>
        </div>)}
      </div>
    </>}
    <small>按现有正式前推记录自动重算。收益归入结算日所在的自然{period==='week'?'周，周一开始，月频仅进月报':'月'}。
      按实际起止日计算，可能不足整期。回撤从前推以来的高点计算。点击名称查看当前记录。</small>
    <small>共 {rows.filter(currentPair).length} 条最新正式净值可比。无本期结算、参考对照与数据待核的记录不计入本期，缺数不按零收益处理。</small>
  </section>
}
