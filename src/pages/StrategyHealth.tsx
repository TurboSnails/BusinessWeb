import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { RefreshCw } from 'lucide-react'
import { Page } from '../components/ui'
import { loadDataJson } from '../utils/dataJson'
import { loadSource } from '../features/strategy-lab/StrategyMonitor'
import { MONITOR_RECORDS } from '../features/strategy-lab/monitor/records'
import { buildHealth, type Health } from '../features/strategy-health/health'
import { groups } from '../features/strategy-health/deskSummary'
import { LIMITS } from '../features/strategy-health/alertTypes'
import { alertViews, currentPair } from '../features/strategy-health/reports'
import { WatchList } from '../features/strategy-health/WatchList'
import { useHealthRefresh } from '../features/strategy-health/useHealthRefresh'
import { ReviewReport } from '../features/strategy-health/ReviewReport'
import { plainOf } from '../features/strategy-health/plain'
import { HealthRecord } from '../features/strategy-health/HealthRecord'
import '../features/strategy-health/strategyHealth.css'

const sources=[...new Set(MONITOR_RECORDS.flatMap(r=>r.sources))]
function useReadings() {
  const tick=useHealthRefresh()
  const [attempt,refresh]=useState(0)
  const [rows,setRows]=useState<Health[]>()
  useEffect(()=>{
    const ctrl=new AbortController()
    const fresh=true
    const read=async()=>{
      const [entries,stress,etfArchive]=await Promise.all([
        Promise.all(sources.map(async key=>[key,await loadSource(key,ctrl.signal,fresh)] as const)),
        loadDataJson('stress-signal.json',{signal:ctrl.signal,fresh}).catch(()=>null),
        loadDataJson('forward-etfs.json',{signal:ctrl.signal,fresh}).catch(()=>null),
      ])
      if (!ctrl.signal.aborted) setRows(buildHealth({...Object.fromEntries(entries),stress,etfArchive},new Date()))
    }
    void read()
    return ()=>ctrl.abort()
  },[attempt,tick])
  return {rows,retry:()=>{setRows(undefined);refresh(n=>n+1)}}
}

/** 平时只露出这几个筛选，其余收进「更多筛选」 */
const MAIN=new Set<string>(['all','paired','reference','waiting','behind'])

function Board({rows}:{rows:Health[]}) {
  const [params,setParams]=useSearchParams()
  const [query,setQuery]=useState('')
  const group=[...groups,...alertViews].find(([key])=>key===params.get('view'))??groups[0]
  const search=query.trim().toLowerCase()
  const matches=rows.filter(group[2]).filter(({record:r})=>[r.ledger,r.market,r.name,r.id,plainOf(r).title,plainOf(r).idea].join(' ').toLowerCase().includes(search))
  const selected=params.get('strategy')
  // 平时全部收起，先看每条的一行结论；只有变差的、或筛到只剩一条时才自动展开
  const active=selected===null ? (matches.find(r=>r.warnings.length) ?? (matches.length===1 ? matches[0] : undefined))?.record.id : selected
  const fresh=rows.filter(currentPair)
  const alerts=rows.filter(r=>r.warnings.length)
  // 有数字但算法和正式检验不一样的，单独数，三个数加起来等于总数
  const others=rows.filter(r=>r.metrics && !currentPair(r)), blank=rows.length-fresh.length-others.length
  const hidden=rows.filter(r=>!r.problem && r.path?.mode==='restricted').length
  const recovering=fresh.filter(r=>r.metrics?.drawdown.days)
  const failures=rows.filter(r=>r.failed)
  const invalid=rows.filter(r=>r.problem)
  const review=rows.filter(r=>r.review)
  const noAlerts=fresh.length > 0 && !failures.length && !review.length && !alerts.length
  // 「全部」里还没成绩、也没出问题的另收一栏，不和有成绩的混在一起
  const quiet=group[0]==='all' && !search ? matches.filter(r=>!r.metrics && !r.problem && !r.review) : []
  // 出了问题的排最前，其次是自己方案里在用的，其余保持原来的顺序
  const rank=(r:Health)=>r.failed || r.review || r.warnings.length || r.problem ? 2 : plainOf(r.record).used ? 1 : 0
  const shown=matches.filter(r=>!quiet.includes(r)).sort((a,b)=>rank(b)-rank(a))
  const main=groups.filter(([key])=>MAIN.has(key)), more=groups.filter(([key])=>!MAIN.has(key))
  const card=(row:Health)=><HealthRecord key={row.record.id} row={row} open={active===row.record.id}
    toggle={()=>change(group[0],active===row.record.id?'none':row.record.id)}/>
  const tab=([key,label,test]:(typeof groups)[number])=><button key={key} aria-pressed={key===group[0]} onClick={()=>{setQuery('');change(key)}}>
    {label}<b>{!fresh.length && (key==='behind'||key==='recovery')?'—':rows.filter(test).length}</b>
  </button>
  const change=(view:string,id?:string)=>{
    const p=new URLSearchParams()
    if (view!=='all') p.set('view',view)
    if (id) p.set('strategy',id)
    setParams(p,{preventScrollReset:true})
  }
  return <>
    <section className="sh-overview sky-block" aria-label="总的情况">
      <strong>{failures.length ? failures.map(r=>plainOf(r.record).title).join('、')+'：已判定没用' :
        review.length ? '有策略到了该复查的日子' : alerts.length ? alerts.length+' 个策略表现变差，要复查' : fresh.length ? <><span className="nowrap-unit">{rows.length} 个</span>策略中，<span className="nowrap-unit">{fresh.length} 个</span>有正式成绩{others.length ? <>，<span className="nowrap-unit">{others.length} 个</span>只作参考</> : ''}{blank > 0 ? <>，<span className="nowrap-unit">{blank} 个</span>还没有成绩</> : ''}</> : '暂时没有成绩可比'}</strong>
      <p>{noAlerts ? <>有正式成绩的 <span className="nowrap-unit">{fresh.length} 个</span>，暂时都没触发复查提醒。{hidden > 0 && <>还没有成绩的里面，<span className="nowrap-unit">{hidden} 个</span>先不公布。</>}</> : fresh.length ? `${fresh.length} 个策略有成绩可比，${recovering.length ? `其中 ${recovering.length} 个还没涨回之前的高点` : '都在各自的高点'}。记录还短，短期落后不算失效。` : '现在看不出哪个落后。短期落后不算失效。'}{invalid.length ? <><span className="nowrap-unit">{invalid.length} 个</span>数据没对上。</> : ''}</p>
      <nav aria-label="监测筛选">{main.map(tab)}
        <details key={group[0]} open={!MAIN.has(group[0])}><summary>更多筛选</summary><div>{more.map(tab)}</div></details>
      </nav>
      <div className="shr-controls" role="group" aria-label="提醒和报告">
        {alertViews.map(([key,label,test])=><button key={key} aria-pressed={key===group[0]}
          onClick={()=>{setQuery('');change(key)}}>{label} <span>{!fresh.length && key==='alerts'?'—':rows.filter(test).length}</span></button>)}
        <details><summary>什么时候会提醒</summary>
          <p>比对照少赚 {LIMITS.behind*100} 个百分点，或者从最高点跌 {LIMITS.drawdown*100}%，或者连续 {LIMITS.days} 天没恢复，就提醒复查。追上对照、涨回最高点后就不再提醒，以后还可能再提醒。</p>
          <p>这几个数是我们自己定的，没有拿历史检验过。页面开着时每 30 分钟更新一次。「已读」只记在这台设备上。</p>
          <p>站长每天早上 8 点会收到一封汇总邮件。</p>
        </details>
      </div>
    </section>
    {group[0]==='recap' && <ReviewReport rows={rows} clearSearch={()=>setQuery('')}/>}
    <div className="sh-tools">
      <input type="search" aria-label="搜索策略" placeholder="搜名字或市场，如 可转债" value={query} onChange={e=>setQuery(e.target.value)}/>
      <span role="status">{group[1]} · {matches.length} 个</span>
    </div>
    {matches.length ? <>
      {shown.map(card)}
      {quiet.length>0 && <details key={'quiet'+quiet.some(r=>r.record.id===active)} className="sh-quiet" open={!shown.length || quiet.some(r=>r.record.id===active)}>
        <summary>还没有成绩的 {quiet.length} 个{quiet.some(r=>r.path?.mode==='restricted') ? '（含先不公布的）' : ''}</summary>
        <div>{quiet.map(card)}</div>
      </details>}
    </> :
      <p className="sh-empty">{search?'没有搜到。':group[0]==='alerts'?
        (fresh.length?'现在没有策略表现变差。':'还没有最新成绩，看不出有没有变差。'):
        group[0]==='resolved'?'还没有变差后又恢复的。':group[0]==='behind'||group[0]==='recovery'?
        (fresh.length?'现在没有这样的策略。':'没有最新成绩，看不出来。'):'这一类还没有。'}
        <button onClick={()=>{setQuery('');change('all')}}>看全部</button></p>}
    {group[0]==='alerts' && !search && <WatchList rows={rows}/>}
  </>
}

export default function StrategyHealth() {
  const {rows,retry}=useReadings()
  return <Page className="sh-page">
    <header className="sh-header">
      <div><h1>策略失效监测</h1><p>每个策略定好规则后，从那天起记它的真实表现，看它比「什么都不做」多赚还是少赚。</p></div>
      <button disabled={!rows} onClick={retry}><RefreshCw size={15} aria-hidden="true"/>刷新</button>
    </header>
    <div className="sh-tools">
      <details><summary>怎样才算失效</summary>
        <p>每个策略都事先写好了「什么情况算没用」，到了那个条件才会写「已判定没用」。短期少赚、下跌、数据断了都不算，也不会自动改仓位。</p>
        <p>「对照」就是什么都不做、一直拿着的结果。标着「只作参考」的，算法和正式检验不一样，不拿来下结论。</p>
        <p>这里是按规则算出来的成绩，不是你账户里的真钱盈亏。</p>
      </details>
      <Link to="/invest/strategy-lab?tab=forward">复查日期和研究依据 ↗</Link>
    </div>
    {rows?<Board rows={rows}/>:<p role="status" className="hold-screen">正在读取各策略的成绩…</p>}
  </Page>
}
