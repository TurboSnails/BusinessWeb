import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, CalendarDays, ChartNoAxesCombined, ClipboardCheck, FileCheck2, Wallet, type LucideIcon } from 'lucide-react'
import { localDay } from '../../utils/date'
import { rowsOf, summarize } from '../decision-quality/model'
import { loadBook } from '../decision-quality/storage'
import { writtenTargets } from '../decision-quality/reportRules'
import { useReports } from '../decision-quality/useReports'
import { buildRisk, type RiskView } from '../invest-desk/riskModel'
import type { ReadResult } from '../research-review/myReview'
import { BENCHMARKS, loadBenchmark, type BenchmarkSeries } from '../return-attribution/benchmarkData'
import { compare, percent } from '../return-attribution/performance'
import { useUpcoming } from './useUpcoming'
import './personalOverview.css'

const quality = '/invest/decision-quality'
const returns = '/invest/returns'
const share = (value:number) => (value*100).toFixed(1)+'%'
const benchmark = BENCHMARKS[0]

function Benchmark({risk}: {risk:Extract<RiskView,{status:'ok'}>}) {
  const [series,setSeries] = useState<BenchmarkSeries|null>()
  useEffect(()=>{
    const controller = new AbortController()
    loadBenchmark(benchmark.id,controller.signal).then(data=>{
      if (!controller.signal.aborted) setSeries(data)
    }).catch(()=>{ if (!controller.signal.aborted) setSeries(null) })
    return ()=>controller.abort()
  },[])
  const result = useMemo(()=>series && compare(risk.flows,risk.asOf,series,benchmark.currency!=='CNY'),[risk,series])
  if (result===undefined) return <>正在读取基准…</>
  if (!result || result.cumulative===null) return <>同期基准暂缺</>
  return <>{benchmark.label}（不含分红）{percent(result.cumulative)}{result.prices.some(q=>q.date!==q.priceDate) && ' · 沿用前收盘'}</>
}

function Heading({to,icon:Icon,children}:{to:string;icon:LucideIcon;children:ReactNode}) {
  return <h3><Link to={to}><Icon size={18} aria-hidden="true"/>{children}<ArrowUpRight size={15} aria-hidden="true"/></Link></h3>
}

function Portfolio({risk}:{risk:RiskView}) {
  const ok = risk.status==='ok'
  return <>
    <article>
      <Heading icon={Wallet} to={ok?returns+'#positions':returns}>我的持仓</Heading>
      {ok ? <>
        <p>前三大占比 <b>{share(risk.topShare)}</b>　现金 <b>{share(risk.cashShare)}</b></p>
        <small>估值日 {risk.asOf}{risk.stale && ' · 待更新'}</small>
      </> : <p>{risk.status==='empty'?'还没有本机账本。':risk.reason} <Link to={returns}>{risk.status==='empty'?'录入期初持仓':'查看账本'}</Link></p>}
      <p><Link to="/invest/portfolio-risk">组合底层风险 ↗</Link> <small>公司重合与行业集中</small></p>
    </article>
    <article>
      <Heading icon={ChartNoAxesCombined} to={ok?returns+'#performance':returns}>收益归因</Heading>
      {ok ? <>
        <p>累计 TWR <b>{percent(risk.twr)}</b>　年化 XIRR <b>{percent(risk.xirr)}</b></p>
        <small>截至 {risk.asOf}{risk.stale && ' · 待更新'} · {risk.twr===null?'累计收益暂缺':<Benchmark risk={risk}/>}</small>
      </> : <p>{risk.status==='empty'?'记入流水后，可对比个人收益与同期指数。':'账本或估值不完整，暂不展示收益对比。'}</p>}
    </article>
  </>
}

export function PersonalOverview({candidates,children}:{candidates:ReadResult; children:ReactNode}) {
  const today = localDay()
  const data = useMemo(()=>{
    const items = candidates.status==='ok'?candidates.items:[]
    const risk = buildRisk(today)
    try {
      const rows = rowsOf(items,loadBook().book)
      const targets = rows.filter(row=>row.targets.length || writtenTargets(row.subject).length)
      return {items,risk,rows,targets,stats:summarize(rows,today),broken:candidates.status==='unreadable'}
    } catch {
      return {items,risk,rows:[],targets:[],broken:true}
    }
  },[candidates,today])
  const {items,risk,rows,targets,stats,broken} = data
  const upcoming = useUpcoming(items)
  const {reports,loading,problem,retry} = useReports(targets,today,false)
  const checks = [...reports.values()].flatMap(r=>r.results)
  const count = (key:string) => checks.filter(r=>r.check.state===key).length
  const repeated = stats?.patterns.filter(p=>p.count>1 && p.key!=='other').length
  const showTasks = broken || !!rows.length || !!items.length || risk.status==='unvalued' || risk.status==='broken' || (risk.status==='ok' && risk.stale)
  return <>
    {showTasks && <nav aria-label="今日关注" className="iph-tasks">
      <strong><CalendarDays size={16} aria-hidden="true"/>今日关注</strong>
      {broken ? <Link to={quality}>本机记录待检查</Link> : <>
        {!!rows.length && <Link to={quality+'?filter=due'}>到期复查 <b>{stats?.due}</b> 条</Link>}
        {!!targets.length && !loading && !problem && <Link to={quality+'?check=miss'}>未达目标 <b>{count('miss')}</b> 项</Link>}
      </>}
      {!!items.length && <Link to="/candidates?earnings=7">候选池 7 日内财报 {upcoming.loading?'核对中':upcoming.count===null?'待核实':<><b>{upcoming.count}</b> 家</>}</Link>}
      {risk.status==='ok' && risk.stale && <Link to={returns}>更新估值</Link>}
      {(risk.status==='unvalued' || risk.status==='broken') && <Link to={returns}>检查账本</Link>}
    </nav>}
    {children}
    <section id="invest-personal" aria-label="我的投资" className="iph-personal">
      <header><h2>我的投资</h2><small>仅本机 · 隐藏金额</small></header>
      <div className="iph-grid">
        <Portfolio risk={risk}/>
        <article>
          <Heading icon={ClipboardCheck} to={quality}>个人决策质量</Heading>
          {broken || !stats ? <p>本机决策或评估无法读取。</p> : !rows.length ? <p>在<Link to="/candidates">候选池</Link>记录判断和复查日，跟踪执行情况。</p> : <>
            <p><Link to={quality+'?filter=unreviewed'}>未评估 {stats.unreviewed} 条</Link> · <Link to={quality+'?filter=deviated'}>偏离计划 {stats.deviated} 条</Link></p>
            <small>共 {rows.length} 条决策 · 反复出现的错误 {repeated} 类</small>
          </>}
        </article>
        <article>
          <Heading icon={FileCheck2} to={targets.length?quality+'?check=all':quality}>财报验证</Heading>
          {broken ? <p>本机目标无法完整读取。</p> : !targets.length ? <p>为决策设定财报目标，披露后自动核对。</p> :
            loading ? <p>正在核对财报…</p> : problem ? <p>{problem}暂不可用。<button onClick={retry}>重试</button></p> :
            <div className="iph-results">{([['miss','未达标'],['met','达标'],['waiting','待核'],['retro','仅回看']] as const).map(([key,label])=>
              <Link key={key} to={quality+'?check='+key}>{label} {count(key)} 项</Link>)}</div>}
        </article>
      </div>
      <footer><Link to="/invest/strategy-health">策略失效监测 ↗</Link><Link to="/invest/my-plan?view=local">本机计划</Link><Link to="/money-freedom">财富自由计算器</Link></footer>
    </section>
  </>
}
