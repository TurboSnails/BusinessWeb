import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { RefreshCw } from 'lucide-react'
import { Page } from '../components/ui'
import { loadDataJson } from '../utils/dataJson'
import { loadSource } from '../features/strategy-lab/StrategyMonitor'
import { MONITOR_RECORDS } from '../features/strategy-lab/monitor/records'
import { buildHealth, type Health } from '../features/strategy-health/health'
import { HealthRecord } from '../features/strategy-health/HealthRecord'
import '../features/strategy-health/strategyHealth.css'

const sources=[...new Set(MONITOR_RECORDS.flatMap(r=>r.sources))]
function useReadings() {
  const [attempt,refresh]=useState(0)
  const [rows,setRows]=useState<Health[]>()
  useEffect(()=>{
    const ctrl=new AbortController()
    const fresh=attempt>0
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
  },[attempt])
  return {rows,retry:()=>{setRows(undefined);refresh(n=>n+1)}}
}

const groups = [
  ['all','全部记录',()=>true],
  ['paired','可比净值',(r:Health)=>!!r.metrics && !r.path?.reference],
  ['reference','参考对照',(r:Health)=>!!r.metrics && !!r.path?.reference],
  ['waiting','等待结算',(r:Health)=>!r.problem && r.path?.mode==='waiting'],
  ['restricted','暂不展示',(r:Health)=>!r.problem && r.path?.mode==='restricted'],
  ['behind','累计落后',(r:Health)=>r.trailing],
  ['recovery','回撤未恢复',(r:Health)=>!r.problem && !r.path?.reference && !!r.metrics?.drawdown.days],
  ['review','需复核',(r:Health)=>r.review],
  ['data','数据待核',(r:Health)=>r.problem],
] as const

function Board({rows}:{rows:Health[]}) {
  const [params,setParams]=useSearchParams()
  const [query,setQuery]=useState('')
  const group=groups.find(([key])=>key===params.get('view'))??groups[0]
  const search=query.trim().toLowerCase()
  const matches=rows.filter(group[2]).filter(({record:r})=>[r.ledger,r.market,r.name,r.id].join(' ').toLowerCase().includes(search))
  const selected=params.get('strategy')
  const active=selected===null ? matches.find(r=>r.metrics)?.record.id : selected
  const fresh=rows.filter(r=>r.metrics && !r.path?.reference && !r.problem)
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
      <strong>{failures.length ? failures.map(r=>r.record.name).join('、')+' 已有前推不成立记录' :
        review.length ? '已有策略到达复核节点' : fresh.length ? '目前仍在积累前推样本' : '暂无可用于当前比较的净值'}</strong>
      <p>{fresh.length ? `${fresh.length} 项净值可比，其中 ${recovering.length} 项尚未收复高点。` : '目前无法判断累计落后和回撤恢复情况。'}{invalid.length ? invalid.length+' 项数据待核。' : ''}参考对照单列，不计入累计落后和回撤未恢复。短期落后不等于策略失效。</p>
      <nav aria-label="监测筛选">{groups.map(([key,label,test])=>
        <button key={key} aria-pressed={key===group[0]} onClick={()=>{setQuery('');change(key)}}>
          {label}<b>{!fresh.length && (key==='behind'||key==='recovery')?'—':rows.filter(test).length}</b>
        </button>)}</nav>
    </section>
    <div className="sh-tools">
      <input type="search" aria-label="搜索策略" placeholder="名称、市场或编号，如 L-093" value={query} onChange={e=>setQuery(e.target.value)}/>
      <span role="status">{group[1]} · {matches.length} 项</span>
    </div>
    {matches.length ? matches.map(row=><HealthRecord key={row.record.id} row={row} open={active===row.record.id}
      toggle={()=>change(group[0],active===row.record.id?'none':row.record.id)}/>) :
      <p className="sh-empty">{search?'没有符合搜索条件的记录。':group[0]==='behind'||group[0]==='recovery'?
        (fresh.length?'更新及时的可比记录里暂无符合条件的策略。':'没有更新及时的可比记录，无法判断。'):'此项暂无记录。'}
        <button onClick={()=>{setQuery('');change('all')}}>查看全部记录</button></p>}
  </>
}

export default function StrategyHealth() {
  const {rows,retry}=useReadings()
  return <Page className="sh-page">
    <header className="sh-header">
      <div><h1>策略失效监测</h1><p>从规则冻结后开始记账。跟踪持续跑输和回撤恢复，按预先登记的条件复核。</p></div>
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
    {rows?<Board rows={rows}/>:<p role="status">正在核对各策略的前推记录…</p>}
  </Page>
}
