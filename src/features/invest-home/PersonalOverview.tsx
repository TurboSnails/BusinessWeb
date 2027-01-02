import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useWideOpen } from '../../hooks/useWideOpen'
import { backupReminder } from '../local-backup/reminder'
import { useNearViewport } from '../../hooks/useNearViewport'
import { Calculator, CalendarDays, ChartNoAxesCombined, ClipboardCheck, FileCheck2, ListChecks, PieChart, ShieldCheck, Wallet, type LucideIcon } from 'lucide-react'
import { localDay } from '../../utils/date'
import { rowsOf, summarize } from '../decision-quality/model'
import { loadBook } from '../decision-quality/storage'
import { writtenTargets } from '../decision-quality/reportRules'
import { useReports } from '../decision-quality/useReports'
import { buildRisk, type RiskView } from '../invest-desk/riskModel'
import type { ReadResult } from '../research-review/myReview'
import { loadBenchmark, type BenchmarkSeries } from '../return-attribution/benchmarkData'
import { preferredBenchmark } from '../return-attribution/benchmarkPreference'
import { readBook } from '../return-attribution/book'
import { compare, percent } from '../return-attribution/performance'
import { isArchived } from '../candidates/validation'
import { useUpcoming } from './useUpcoming'
import './personalOverview.css'

const quality = '/invest/decision-quality'
const returns = '/invest/returns'
const share = (value:number) => (value*100).toFixed(1)+'%'

function Benchmark({risk, enabled}: {enabled:boolean; risk:Extract<RiskView,{status:'ok'}>}) {
  // 与收益账本页同一把尺子：用户选过的基准，否则按持仓主要币种
  const benchmark = useMemo(()=>preferredBenchmark(readBook(risk.asOf).ledger),[risk.asOf])
  const [series,setSeries] = useState<BenchmarkSeries|null>()
  useEffect(()=>{
    if (!enabled) return
    const controller = new AbortController()
    loadBenchmark(benchmark.id,controller.signal).then(data=>{
      if (!controller.signal.aborted) setSeries(data)
    }).catch(()=>{ if (!controller.signal.aborted) setSeries(null) })
    return ()=>controller.abort()
  },[benchmark.id, enabled])
  const result = useMemo(()=>series && compare(risk.flows,risk.asOf,series,benchmark.currency!=='CNY'),[risk,series,benchmark.currency])
  if (result===undefined) return <>正在读取基准…</>
  if (!result || result.cumulative===null) return <>同期基准暂缺</>
  return <>{benchmark.label}（{benchmark.basis.includes('含分红')&&!benchmark.basis.includes('不含')?'含分红':'不含分红'}）{percent(result.cumulative)}{result.prices.some(q=>q.date!==q.priceDate) && ' · 沿用前收盘'}</>
}

function Heading({to,icon:Icon,children}:{to:string;icon:LucideIcon;children:ReactNode}) {
  return <h3><Link to={to}><Icon className="rf-icon" aria-hidden="true"/>{children}</Link></h3>
}

function Tile({to,icon,title,note}:{to:string;icon:LucideIcon;title:string;note:string}) {
  return <article className="rf-panel"><Heading to={to} icon={icon}>{title}</Heading><p>{note}</p></article>
}

function Portfolio({risk, enabled}:{enabled:boolean; risk:RiskView}) {
  const ok = risk.status==='ok'
  return <>
    <article className="rf-panel" data-kind="holdings">
      <Heading icon={Wallet} to={ok?returns+'#positions':returns}>我的持仓账本</Heading>
      {ok ? <>
        <p>前三大占比 <b>{share(risk.topShare)}</b>　现金 <b>{share(risk.cashShare)}</b></p>
        <small className="rf-sub">估值日 {risk.asOf}{risk.stale && ' · 待更新'}</small>
      </> : <p>{risk.status==='empty'?'还没有本机账本。':risk.reason} <Link to={returns}>{risk.status==='empty'?'录入期初持仓':'查看账本'}</Link></p>}
    </article>
    <article className="rf-panel" data-kind="performance">
      <Heading icon={ChartNoAxesCombined} to={ok?returns+'#performance':returns}>收益归因</Heading>
      {ok ? <>
        <p>累计 TWR <b>{percent(risk.twr)}</b>　年化 XIRR <b>{percent(risk.xirr)}</b></p>
        <small className="rf-sub">截至 {risk.asOf}{risk.stale && ' · 待更新'} · {risk.twr===null?'累计收益暂缺':<Benchmark risk={risk} enabled={enabled}/>}</small>
      </> : <p>{risk.status==='empty'?'记入流水后，可对比个人收益与同期指数。':'账本或估值不完整，暂不展示收益对比。'}</p>}
    </article>
  </>
}

/** 持仓分类只显示本机比例，空账本不借用作者组合。 */
export function AccountSummary() {
  const risk = buildRisk(localDay())
  if (risk.status !== 'ok') return <p className="rf-sub">
    {risk.status === 'empty' ? '本机还没有持仓记录，打开账本录入期初持仓。' : risk.reason}
  </p>
  return <p className="rf-sub inv-account-summary">
    <span>本机账本 · {risk.asOf}{risk.stale && ' · 估值待更新'}</span>
    <span>累计收益（TWR）<b>{percent(risk.twr)}</b></span>
    <span>前三大持仓 <b>{share(risk.topShare)}</b></span>
    <span>现金 <b>{share(risk.cashShare)}</b></span>
  </p>
}

export function PersonalOverview({candidates, enabled = true}:{candidates:ReadResult; enabled?:boolean}) {
  const marker = useRef<HTMLElement>(null)
  const tools = useWideOpen('personal-tools')
  const near = useNearViewport(marker)
  const { hash } = useLocation()
  const activeSection = enabled && (near || hash === '#invest-overview' || hash === '#iph-title')
  const today = localDay()
  const data = useMemo(()=>{
    const items = candidates.status==='ok'?candidates.items:[]
    const active = items.filter(i=>!isArchived(i))
    const risk = buildRisk(today)
    try {
      const rows = rowsOf(items,loadBook().book)
      const targets = rows.filter(row=>row.targets.length || writtenTargets(row.subject).length)
      return {active,risk,rows,targets,stats:summarize(rows,today),broken:candidates.status==='unreadable'}
    } catch {
      return {active,risk,rows:[],targets:[],broken:true}
    }
  },[candidates,today])
  const {active,risk,rows,targets,stats,broken} = data
  const upcoming = useUpcoming(active, activeSection)
  const {reports,loading,problem,retry} = useReports(targets,today,false,activeSection)
  const checks = [...reports.values()].flatMap(r=>r.results)
  const count = (key:string) => checks.filter(r=>r.check.state===key).length
  const repeated = stats?.patterns.filter(p=>p.count>1 && p.key!=='other') ?? []
  const top = repeated[0]
  const backup = useMemo(() => backupReminder(!!data.rows.length || data.risk.status === 'ok' ||
    data.risk.status === 'unvalued' || (candidates.status === 'ok' && candidates.items.length > 0)), [data,candidates])
  const showTasks = !!backup || broken || !!rows.length || !!active.length || risk.status==='unvalued' || risk.status==='broken' || (risk.status==='ok' && risk.stale)
  return <section ref={marker} id="invest-overview" aria-labelledby="iph-title" className="rf-section iph-personal">
      <header className="rf-head"><h2 id="iph-title" className="rf-h2">我的投资</h2><small className="rf-sub">仅本机 · 隐藏金额</small></header>
    {showTasks && <nav aria-label="今日关注" className="rf-panel iph-tasks">
      <strong><CalendarDays className="rf-icon" aria-hidden="true"/>今日关注</strong>
      {broken ? <Link data-flag="risk" to={quality}>本机记录待检查</Link> : <>
        {!!rows.length && <Link data-flag={stats?.due ? 'watch' : undefined} to={quality+'?filter=due'}>到期复查 <b>{stats?.due}</b> 条</Link>}
        {!!targets.length && !loading && !problem && <Link data-flag={count('miss') ? 'risk' : undefined} to={quality+'?check=miss'}>未达目标 <b>{count('miss')}</b> 项</Link>}
      </>}
      {!!active.length && <Link to="/candidates?earnings=7">候选池 7 日内财报 {upcoming.loading?'核对中':upcoming.count===null?'待核实':<><b>{upcoming.count}</b> 家</>}</Link>}
      {risk.status==='ok' && risk.stale && <Link data-flag="watch" to={returns}>更新估值</Link>}
      {(risk.status==='unvalued' || risk.status==='broken') && <Link data-flag="risk" to={returns}>检查账本</Link>}
      {backup && <Link to="/about#local-backup">{backup}</Link>}
    </nav>}
      <div className="iph-grid">
        <Portfolio risk={risk} enabled={activeSection}/>
        <article className="rf-panel" data-kind="review">
          <Heading icon={ClipboardCheck} to={quality}>个人决策质量</Heading>
          {broken || !stats ? <p>本机决策或评估无法读取。</p> : !rows.length ? <p>在<Link to="/candidates">候选池</Link>记录判断和复查日，跟踪执行情况。</p> : <>
            <p><Link to={quality+'?filter=unreviewed'}>未评估 {stats.unreviewed} 条</Link> · <Link data-flag={stats.deviated ? 'watch' : undefined} to={quality+'?filter=deviated'}>偏离计划 {stats.deviated} 条</Link></p>
            <small className="rf-sub">共 {rows.length} 条决策 · 反复出现的错误 {repeated.length} 类</small>
            {top && <p><Link className="iph-pattern" to={quality+'?mistake='+top.key}>{top.label} · {top.count} 条决策</Link></p>}
          </>}
        </article>
        <article className="rf-panel" data-kind="reports">
          <Heading icon={FileCheck2} to={targets.length?quality+'?check=all':quality}>财报验证</Heading>
          {broken ? <p>本机目标无法完整读取。</p> : !targets.length ? <p>为决策设定财报目标，披露后自动核对。</p> :
            loading ? <p>正在核对财报…</p> : problem ? <p>{problem}暂不可用。<button onClick={retry}>重试</button></p> :
            <div className="iph-results">{([['miss','未达标'],['met','达标'],['waiting','待核'],['retro','仅回看']] as const).map(([key,label])=>
              <Link key={key} data-flag={count(key) ? key : undefined} to={quality+'?check='+key}>{label} {count(key)} 项</Link>)}</div>}
        </article>
      </div>
      <details className="iph-tools" {...tools}>
        <summary>组合风险、计划、测算与策略</summary>
        <div className="iph-grid">
          <Tile to="/invest/portfolio-risk" icon={ShieldCheck} title="组合底层风险" note="持仓重合与行业集中"/>
          <Tile to="/invest/my-plan?view=local" icon={ListChecks} title="本机计划" note="预算、配置与检查日"/>
          <Tile to="/money-freedom" icon={Calculator} title="财富自由计算器" note="估算所需本金"/>
          <Tile to="/invest/my-rules" icon={PieChart} title="我的策略" note="作者每月检查的四条规则"/>
        </div>
      </details>
    </section>
}
