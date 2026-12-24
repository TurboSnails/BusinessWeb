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

function Board({rows}:{rows:Health[]}) {
  const [params,setParams]=useSearchParams()
  const [query,setQuery]=useState('')
  const group=[...groups,...alertViews].find(([key])=>key===params.get('view'))??groups[0]
  const search=query.trim().toLowerCase()
  const matches=rows.filter(group[2]).filter(({record:r})=>[r.ledger,r.market,r.name,r.id].join(' ').toLowerCase().includes(search))
  const selected=params.get('strategy')
  const active=selected===null ? matches.find(r=>r.warnings.length || r.metrics)?.record.id : selected
  const fresh=rows.filter(currentPair)
  const alerts=rows.filter(r=>r.warnings.length)
  const recovering=fresh.filter(r=>r.metrics?.drawdown.days)
  const failures=rows.filter(r=>r.failed)
  const invalid=rows.filter(r=>r.problem)
  const review=rows.filter(r=>r.review)
  const change=(view:string,id?:string)=>{
    const p=new URLSearchParams()
    if (view!=='all') p.set('view',view)
    if (id) p.set('strategy',id)
    setParams(p,{preventScrollReset:true})
  }
  return <>
    <section className="sh-overview" aria-label="前推监测概况">
      <strong>{failures.length ? failures.map(r=>r.record.name).join('、')+' 已判定不成立' :
        review.length ? '有策略到了该复查的日子' : alerts.length ? alerts.length+' 个策略表现变差，要复查' : fresh.length ? '没有策略被判定失效' : '暂时没有成绩可比'}</strong>
      <p>{fresh.length ? `${fresh.length} 个策略有成绩可比，${recovering.length ? `其中 ${recovering.length} 个还没涨回之前的高点` : '都在各自的高点'}。记录还短，短期落后不算失效。` : '现在看不出哪个落后。短期落后不算失效。'}{invalid.length ? invalid.length+' 个数据还没核对好。' : ''}</p>
      <div className="shr-controls" role="group" aria-label="预警与自动复盘">
        {alertViews.map(([key,label,test])=><button key={key} aria-pressed={key===group[0]}
          onClick={()=>{setQuery('');change(key)}}>{label} <span>{!fresh.length && key==='alerts'?'—':rows.filter(test).length}</span></button>)}
        <details><summary>预警规则</summary>
          <p>累计落后默认基准达到 {LIMITS.behind*100} 个百分点、策略回撤达到 {LIMITS.drawdown*100}%，或任一状态持续满 {LIMITS.days} 个自然日，均提示复核。只在有正式净值的观测日判断，不补算休市日。</p>
          <p>落后从最后一次不落后起算，追平后解除。回撤从前高起算，收复后解除。两种预警分别记录，同一策略只计一条。曾解除的策略可能再次触发。</p>
          <p>这是站内观察阈值，未经历史校准。页面打开时读取，保持可见时每 30 分钟刷新。已读只记在本机，不改变判定。数据待核时暂停当前提示，等待新记录后再判。</p>
          <p>站长邮件每天北京时间 8 点时段检查一次，汇总新预警、已通知预警的解除及账本正式否决。收件人由服务端配置，本机已读不影响邮件。</p>
        </details>
      </div>
      <nav aria-label="监测筛选">{groups.map(([key,label,test])=>
        <button key={key} aria-pressed={key===group[0]} onClick={()=>{setQuery('');change(key)}}>
          {label}<b>{!fresh.length && (key==='behind'||key==='recovery')?'—':rows.filter(test).length}</b>
        </button>)}</nav>
    </section>
    {group[0]==='recap' && <ReviewReport rows={rows} clearSearch={()=>setQuery('')}/>}
    <div className="sh-tools">
      <input type="search" aria-label="搜索策略" placeholder="名称、市场或编号，如 L-093" value={query} onChange={e=>setQuery(e.target.value)}/>
      <span role="status">{group[1]} · {matches.length} 项</span>
    </div>
    {matches.length ? matches.map(row=><HealthRecord key={row.record.id} row={row} open={active===row.record.id}
      toggle={()=>change(group[0],active===row.record.id?'none':row.record.id)}/>) :
      <p className="sh-empty">{search?'没有符合搜索条件的记录。':group[0]==='alerts'?
        (fresh.length?'最新可比的正式净值中没有尚未解除的表现预警。':'暂无最新正式净值，无法判断表现预警。'):
        group[0]==='resolved'?'正式净值中暂无已解除的预警。':group[0]==='behind'||group[0]==='recovery'?
        (fresh.length?'更新及时的可比记录里暂无符合条件的策略。':'没有更新及时的可比记录，无法判断。'):'此项暂无记录。'}
        <button onClick={()=>{setQuery('');change('all')}}>查看全部记录</button></p>}
    {group[0]==='alerts' && !search && <WatchList rows={rows}/>}
  </>
}

export default function StrategyHealth() {
  const {rows,retry}=useReadings()
  return <Page className="sh-page">
    <header className="sh-header">
      <div><h1>策略失效监测</h1><p>每个策略定好规则后，从那天起记它的真实表现，看有没有变差。每周、每月自动小结。</p></div>
      <button disabled={!rows} onClick={retry}><RefreshCw size={15} aria-hidden="true"/>刷新记录</button>
    </header>
    <div className="sh-tools">
      <details><summary>如何判断策略是否失效</summary>
        <p>只有前推账本明确写下的否定结论才标为“前推不成立”。复核日期到达、短期回撤或数据中断都不会改变仓位。原研究是否通过单独列示。</p>
        <p>累计收益差为同期策略收益减基准收益。连续落后从最近一次累计收益不低于基准的观测日算起。未收复从策略最近高点算起。均按自然日计到最后一个共同观测日，最长等待包含尚未结束的一段。</p>
        <p>可比净值以已结算的配对记录为准。参考对照包含月中估算、事后匹配基准或与正式检验不同的观察口径。等待结算和暂不展示的记录不计为零收益。可比净值包含标明仅供回看的旧记录，累计落后和回撤未恢复筛选会排除这些记录。账户实际盈亏见收益归因。</p>
      </details>
      <Link to="/invest/strategy-lab?tab=forward">前推日历与研究依据 ↗</Link>
    </div>
    {rows?<Board rows={rows}/>:<p role="status" className="hold-screen">正在核对各策略的前推记录…</p>}
  </Page>
}
