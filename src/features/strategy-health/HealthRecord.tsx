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
import { plainOf } from './plain'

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
  const versus=choice?choice.benchmark??path.benchmark:plainOf(row.record).versus
  return <>
    {path.choices?.length ? <label className="sh-choose">换一个来比
      <select value={choice?.label??''} onChange={e=>select(e.target.value)}>
        <option value="">{path.basis} · 默认</option>
        {path.choices.map(c=><option key={c.label} value={c.label}>{c.label}</option>)}
      </select>
    </label> : null}
    {choice && <p>{choice.label} · 它 {percent(m.strategy)} · {versus} {percent(m.benchmark)}。上面的数字还是默认那一组。</p>}
    <HealthChart key={selection} metrics={m} benchmark={versus} daily={path.cadence==='daily'}/>
    <div className="sh-panes">
      <div><h3>自己跌了多少</h3>
        <dl>
          <div><dt>现在离最高点</dt><dd>{percent(d.current)}</dd></div>
          <div><dt>已经多久没涨回</dt><dd>{span(d.days)}</dd></div>
          <div><dt>最多跌过</dt><dd>{percent(d.worst)}</dd></div>
          <div><dt>最久等了</dt><dd>{span(d.longest)}</dd></div>
        </dl>
        <small>{d.worst===0?'记录里还没跌过。':d.worstPeak+' 跌到 '+d.trough+'，'+(d.recovered?d.recovered+' 涨回来了。':'到现在还没涨回。')}</small>
      </div>
      <div><h3>和对照比</h3>
        <dl>
          <div><dt>一共相差</dt><dd>{pts(m.excess)}</dd></div>
          <div><dt>落后了多久</dt><dd>{span(under.days)}</dd></div>
          <div><dt>领先最多少过</dt><dd>{percent(lag.worst)}</dd></div>
          <div><dt>最久没创新领先</dt><dd>{span(lag.longest)}</dd></div>
        </dl>
        <small>{under.days>0?'从 '+under.start+' 之后一直落后。':'现在没有落后。'}</small>
      </div>
    </div>
  </>
}

/** 按页面上写出来的两个数相减，免得读者自己减出来差 0.01 */
const shownGap = (m:NonNullable<Health['metrics']>) =>
  (Math.round(m.strategy*1e4)-Math.round(m.benchmark*1e4))/1e4 || Math.sign(m.excess)*(Math.abs(m.excess)<1e-12?0:1e-5)

/** 「多赚 1.74」「少赚 0.52」「一样」 */
function gapText(v:number) {
  if (Math.abs(v)<1e-12) return '一样'
  return (v>0?'多 ':'少 ')+(Math.abs(v)<0.00005?'不到 0.01':(Math.abs(v)*100).toFixed(2))+' 个点'
}

export function HealthRecord({row,open,toggle}:{row:Health;open:boolean;toggle:()=>void}) {
  const {record:r,evaluation:e,metrics:m,path,problem,under}=row
  const plain=plainOf(r)
  const titleId='health-'+r.id
  const badge=row.failed?'已判定没用':problem?'数据没对上':row.due?'该复查了':row.warnings.length?'表现变差':row.trailing?'比对照少赚':m?(path?.reference?'只作参考':'正常记录'):path?.mode==='restricted'?'先不公布':path?.mode==='waiting'?'还没成绩':STATUS_TEXT[e.status]
  return <article className="sh-record" aria-labelledby={titleId}>
    <h2 id={titleId}><button onClick={toggle} aria-expanded={open}>
      <span className="sh-name"><small>{r.market}{plain.used?' · 在我的方案里':''}</small>{plain.title}</span>
      <span className="sh-status" data-warn={problem||row.failed||row.review||!!row.warnings.length}>{badge}</span>
      <ChevronDown size={18} aria-hidden="true"/>
    </button></h2>
    {plain.idea && <p className="sh-idea">{plain.idea}</p>}
    {row.warnings.map(event=><WarningNotice key={event.kind+event.triggered} id={r.id} event={event}/>)}
    {m && under ? <>
      <div className="sh-stats">
        <div>它<b>{percent(m.strategy)}</b></div>
        <div>{plain.versus}<b>{percent(m.benchmark)}</b></div>
        <div>比对照<b>{gapText(shownGap(m))}</b></div>
      </div>
      <small>{problem?'旧记录，只能回看 · ':''}{m.trail[0].date} 至 {m.trail.at(-1)?.date}{m.drawdown.days>0?' · 离自己最高点 '+percent(m.drawdown.current)+'，'+span(m.drawdown.days)+'没涨回':' · 正在自己的最高点'}</small>
    </> : !row.issue && <p className="sh-wait-why">{path?.error || e.accumulated}</p>}
    {row.results.map(f=><p key={f.label}><strong>判定结果 · {f.label.replace('前推不成立','没用').replace('前推确认','有用').replace('前推部分成立','有一部分用')}</strong>　{f.date}</p>)}
    {row.due && <p className="sh-warning">到了 {row.due.date} 的复查日 · {row.due.label}</p>}
    {problem && <p className="sh-warning">{row.issue || row.stale || e.checks.find(c=>c.status==='broken'||c.status==='lagging')?.detail || '数据读取异常'}。先等数据对上再看。</p>}
    {open && <div className="sh-detail">
      <AutoReview row={row} history={row.history}/>
      <Readings row={row}/>
      {row.estimate && <div className="sh-interpret">
        <strong>这个月到现在的估算 · {row.estimate.period}</strong>
        <p>没扣买卖费用，不算正式成绩。</p>
        {row.estimate.pairs.map(pair=><p key={pair.label+pair.benchmark}>{pair.label} {percent(pair.nav)} · {pair.benchmark} {percent(pair.hold)}</p>)}
      </div>}
      {!m && <p>{e.latest}</p>}
      <div className="sh-checks">
        <p>{row.next ? <>下次复查 <strong>{row.next.date}</strong></> : '没有定复查日。'}</p>
        {r.id==='stress-v3' && <Link to="/monitor?tab=us-market&view=stress">看压力信号 ↗</Link>}
        <details><summary>怎么算的、什么时候判定（原文，比较专业）</summary>
          <p>{r.ledger} · {r.name}</p>
          {path && <p>{path.basis} · 对照 {path.benchmark}</p>}
          {path?.note && <p>{path.note}</p>}
          <p>{r.start} · {e.accumulated}</p>
          {row.next && <p>下次复查 {row.next.date} · {row.next.label}</p>}
          {e.gauges.map((g,i)=><p key={i}>{g.label}　<strong>{g.value}</strong> / {g.target} · {g.distance}</p>)}
          {e.notes?.map((s,i)=><p key={i}>{s}</p>)}
          {r.rules.map((rule,i)=><p key={i}>{rule.text} <small>〔{rule.source}〕</small></p>)}
          {!r.rules.length && <p>没有写明什么情况下停用。</p>}
          <p>{VERDICT_TEXT[r.verdict.kind]} · {r.verdict.text}</p>
          {e.checks.map((c,i)=><p key={i}>{c.label} · {STATUS_TEXT[c.status]} · {c.detail}</p>)}
        </details>
      </div>
    </div>}
  </article>
}
