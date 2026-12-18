import { useState } from 'react'
import { measure } from './metrics'
import { behind } from './health'
import { Link } from 'react-router-dom'
import { ChevronDown } from 'lucide-react'
import { VERDICT_TEXT } from '../strategy-lab/monitor/records'
import { STATUS_TEXT } from '../strategy-lab/monitor/freshness'
import { WarningNotice } from './WarningNotice'
import { AutoReview } from './AutoReview'
import { HealthChart } from './HealthChart'
import type { Health } from './health'

function percent(v:number, unit='%') {
  if (v === 0) return '0.00'+unit
  return (v>0?'+':'−')+(Math.abs(v)<0.00005?'<0.01':(Math.abs(v)*100).toFixed(2))+unit
}
const span = (n:number) => n+' 天'
const pts = (x:number) => percent(x,' 个百分点')

function Readings({row}:{row:Health}) {
  const [selection,select]=useState('')
  const {path}=row
  const choice=path?.choices?.find(c=>c.label===selection)
  const m=choice ? measure(choice.points) : row.metrics
  const under=choice && m ? behind(m) : row.under
  if (!m || !path || !under) return null
  const {lag,drawdown:d}=m
  return <>
    {path.choices?.length ? <label className="sh-choose">切换对照
      <select value={choice?.label??''} onChange={e=>select(e.target.value)}>
        <option value="">{path.basis} · 默认</option>
        {path.choices.map(c=><option key={c.label} value={c.label}>{c.label}</option>)}
      </select>
    </label> : null}
    {choice && <p>{choice.label} · 策略 {percent(m.strategy)} · {choice.benchmark??path.benchmark} {percent(m.benchmark)}。上方摘要保留默认对照。</p>}
    <p className="sh-interpret">{m.excess===0?'累计与基准持平':m.excess>0?'累计领先基准 '+pts(m.excess).slice(1):
      '累计落后基准 '+pts(m.excess).slice(1)+'，上次不落后是 '+under.start+'，截至末次观测 '+span(under.days)}。
      {lag.days>0?'相对净值从 '+lag.peak+' 的高点回落 '+percent(lag.current).slice(1)+'，已有 '+span(lag.days)+' 未收复。':'相对净值位于区间高点。'}
    </p>
    <HealthChart key={selection} metrics={m} benchmark={choice?.benchmark??path.benchmark} daily={path.cadence==='daily'}/>
    <div className="sh-panes">
      <div><h3>策略回撤</h3>
        <dl>
          <div><dt>末次回撤</dt><dd>{percent(d.current)}</dd></div>
          <div><dt>未收复</dt><dd>{span(d.days)}</dd></div>
          <div><dt>最长恢复等待</dt><dd>{span(d.longest)}</dd></div>
          <div><dt>最大回撤</dt><dd>{percent(d.worst)}</dd></div>
        </dl>
        <small>{d.worst===0?'样本内未出现回撤。':d.worstPeak+' 至 '+d.trough+'。'+(d.recovered?'于 '+d.recovered+' 首次收复。':'截至末次观测仍未收复。')}</small>
      </div>
      <div><h3>相对基准</h3>
        <dl>
          <div><dt>累计收益差</dt><dd>{pts(m.excess)}</dd></div>
          <div><dt>连续落后</dt><dd>{span(under.days)}</dd></div>
          <div><dt>相对净值最大回吐</dt><dd>{percent(lag.worst)}</dd></div>
          <div><dt>最长相对高点等待</dt><dd>{span(lag.longest)}</dd></div>
        </dl>
        <small>相对净值用策略净值除以基准净值。即使累计仍领先，也可能已从相对高点回落。</small>
      </div>
    </div>
    <small>{path.note}</small>
  </>
}

export function HealthRecord({row,open,toggle}:{row:Health;open:boolean;toggle:()=>void}) {
  const {record:r,evaluation:e,metrics:m,path,problem,under}=row
  const titleId='health-'+r.id
  const badge=row.failed?'前推不成立':problem?'数据待核':row.due?'复核日已到':row.warnings.length?'表现预警':row.trailing?'累计落后':m?(path?.reference?'参考对照':'前推中'):path?.mode==='restricted'?'暂不展示':path?.mode==='waiting'?'等待结算':STATUS_TEXT[e.status]
  return <article className="sh-record" aria-labelledby={titleId}>
    <h2 id={titleId}><button onClick={toggle} aria-expanded={open}>
      <span className="sh-name"><small>{r.ledger.split(/[（ ·]/)[0]} · {r.market}</small>{r.name}</span>
      <span className="sh-status" data-warn={problem||row.failed||row.review||!!row.warnings.length}>{badge}</span>
      <ChevronDown size={18} aria-hidden="true"/>
    </button></h2>
    {row.warnings.map(event=><WarningNotice key={event.kind+event.triggered} id={r.id} event={event}/>)}
    {m && under ? <>
      <div className="sh-stats">
        <div>策略收益<b>{percent(m.strategy)}</b></div>
        <div>基准收益<b>{percent(m.benchmark)}</b></div>
        <div>收益差<b>{pts(m.excess)}</b></div>
        <div>连续落后<b>{span(under.days)}</b></div>
        <div>{problem?'末次回撤':'当前回撤'}<b>{percent(m.drawdown.current)}</b></div>
        <div>未收复<b>{span(m.drawdown.days)}</b></div>
      </div>
      <small>{problem?'仅供回看 · ':''}{path?.reference?'参考对照 · ':''}{m.trail[0].date} 至 {m.trail.at(-1)?.date} · {m.trail.length-1} 段收益 · {path?.basis} · 对照 {path?.benchmark}</small>
    </> : <>
      {path?.benchmark && <small>{path.basis} · 对照 {path.benchmark}</small>}
      {!row.issue && <p>{path?.error || e.accumulated}</p>}
    </>}
    {row.results.map(f=><p key={f.label}><strong>前推记录 · {f.label}</strong>　{f.date}</p>)}
    {row.due && <p className="sh-warning">已到 {row.due.date} 复核节点 · {row.due.label}</p>}
    {problem && <p className="sh-warning">{row.issue || row.stale || e.checks.find(c=>c.status==='broken'||c.status==='lagging')?.detail || '数据读取异常'}。请先核对数据。</p>}
    {open && <div className="sh-detail">
      <AutoReview row={row} history={row.history}/>
      <Readings row={row}/>
      {row.estimate && <div className="sh-interpret">
        <strong>月中试算 · {row.estimate.period}</strong>
        <p>以下收益未扣调仓成本，不计入前推净值。</p>
        {row.estimate.pairs.map(pair=><p key={pair.label+pair.benchmark}>{pair.label} {percent(pair.nav)} · {pair.benchmark} {percent(pair.hold)}</p>)}
      </div>}
      {!m && <p>{e.latest}</p>}
      {!m && path?.note && <small>{path.note}</small>}
      <div className="sh-checks">
        <h3>前推记录与复核条件</h3>
        <p>{r.start} · {e.accumulated}</p>
        {row.next && <p>下一次复核 <strong>{row.next.date}</strong> · {row.next.label}</p>}
        {!r.reviews.length && <p>未预设日历复核时间。</p>}
        {e.gauges.map((g,i)=><p key={i}>{g.label}　<strong>{g.value}</strong> / {g.target} · {g.distance}</p>)}
        {e.notes?.map((s,i)=><p key={i}>{s}</p>)}
        {r.rules.map((rule,i)=><p key={i}>{rule.text} <small>〔{rule.source}〕</small></p>)}
        {!r.rules.length && <small>此处没有登记撤下门槛。</small>}
        {r.id==='stress-v3' && <Link to="/monitor?tab=us-market&view=stress">打开压力信号与 V3 前推记录 ↗</Link>}
        <details><summary>原研究结论与数据检查</summary>
          <p>{VERDICT_TEXT[r.verdict.kind]} · {r.verdict.text}</p>
          {e.checks.map((c,i)=><p key={i}>{c.label} · {STATUS_TEXT[c.status]} · {c.detail}</p>)}
        </details>
      </div>
    </div>}
  </article>
}
