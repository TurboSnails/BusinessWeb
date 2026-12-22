import { tierLabel } from '../macro-posture/composite/timeline/dailyMath'
import { useDeskPosture } from '../invest-desk/posture'
import { ALERT_LABEL } from '../candidates/alerts'
import { isArchived, type CandidateItem } from '../candidates/validation'
import { useCandidateCounts } from './useCandidateCounts'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, ChevronRight, ClipboardCheck } from 'lucide-react'
import { localDay } from '../../utils/date'
import { readLocalCandidates } from '../research-review/myReview'
import { isDue, rowsOf } from '../decision-quality/model'
import { loadBook } from '../decision-quality/storage'
import { usePlan } from '../investment-plan/usePlan'
import { selectPlanStatus } from '../investment-plan/selectors'
import { ageOf, STALE_DAYS } from '../invest-desk/riskModel'
import { readBook } from '../return-attribution/book'
import { readPortfolio } from '../portfolio-risk/sources'
import { useCatalog } from '../portfolio-risk/useCatalog'
import { assess, readLimits, riskUrl } from '../portfolio-risk/healthModel'
import { pct, summarizeRisk } from '../portfolio-risk/summary'
import type { Catalog } from '../portfolio-risk/types'
import { useUpcoming } from './useUpcoming'
import './daily.css'

const planLink='/invest/my-plan?view=local'
const labels={risk:'超限',watch:'待复核',info:'关注',ok:'已核对',unknown:'待补充'}
export type Task={title:string;note:string;to:string;tone:keyof typeof labels}
export function portfolioTasks(mode:'ledger'|'plan',today:string,catalog?:Catalog,failed=false):Task[] {
  const {portfolio,reason}=readPortfolio(mode,today)
  const source=mode==='ledger'?'收益账本':'研究持仓'
  const edit=mode==='ledger'?'/invest/returns':planLink
  if (!portfolio) return [{title:source,note:reason??'请核对持仓。',to:edit,tone:'unknown'}]
  const to=riskUrl(mode,'check')
  const tasks:Task[]=[]
  const stale=ageOf(portfolio.asOf,today)>STALE_DAYS
  if (stale) tasks.push({title:source+'估值待更新',note:'估值日 '+portfolio.asOf+'，更新后再复核。',tone:'watch',to:edit})
  if (!portfolio.holdings.length) return [...tasks,{title:source+' · 仅现金',note:'暂无证券持仓',to,tone:'info'}]
  if (!catalog) return [...tasks,{title:source+'体检',note:failed?'穿透数据不可用。':'正在核对基金成分…',tone:'unknown',to}]
  try {
    const data=summarizeRisk(portfolio,catalog)
    const check=assess(data,readLimits(mode))
    const first=check.over[0]??check.at[0]
    const tone=first ? check.over.length?'risk':'watch' : !check.configured?'unknown':failed||check.missing||stale?'watch':'ok'
    const item=first??check.rows[0]
    const note=item ? item.name+' '+pct(item.weight)+(item.cap!==null?' / 上限 '+item.cap+'%':'') : '无法识别底层持仓'
    tasks.push({title:source+' · '+check.state,note:note+' · '+portfolio.asOf+(stale?' 仅回看':'')+(failed?' · 资料不全':''),to,tone})
    if (data.unknown>1e-10 || data.unclassified>1e-10) tasks.push({
      title:source+' · 核对披露覆盖',note:'未穿透 '+pct(data.unknown)+' · 行业未分类 '+pct(data.unclassified),tone:'watch',to:riskUrl(mode,'exposure'),
    })
  } catch {tasks.push({title:source+'体检',note:'持仓资料无法核对。',tone:'unknown',to})}
  return tasks
}

function MacroToday({today}:{today:string}) {
  const {data}=useDeskPosture(true,today,0)
  const state=data?.summary
  const usable=!!state?.final && !state.stale && !state.partial
  return <Link to="/invest/macro-posture?market=us">
    <span className="dc-badge" data-tone={usable?'info':'unknown'}>宏观</span>
    <span><b>美股攻守 · {usable?tierLabel(state.final):data===undefined?'读取中':'待核对'}</b>
      <small>{state?state.date+' · '+(state.official?'月末正式':'月中预估，仅供观察'):'查看宏观数据与依据'}</small>
    </span><ChevronRight size={16}/>
  </Link>
}

function CandidateCounts({items}:{items:CandidateItem[]}) {
  const {counts,kinds,coverageGap}=useCandidateCounts(items)
  const alerts=kinds.filter(k=>k!=='review')
  return <Link to="/candidates">
    <span className="dc-badge" data-tone={alerts.length?'watch':'info'}>候选池</span>
    <span><b>{alerts.map(k=>ALERT_LABEL[k]+' '+counts[k]).join(' · ')||'暂未发现其他触发项'}</b>
      <small>{coverageGap||'按本机估值和条件价核对'}</small>
    </span><ChevronRight size={16}/>
  </Link>
}

/** 每日中心的一句结论：有事说几件；资料不全不说「无事」；真没事就明说，并给下次检查日 */
export function dailyVerdict(tasks:Task[],{checking,nextReview}:{checking:boolean;nextReview:string|null}):{tone:Task['tone'];text:string} {
  const act=tasks.filter(t=>t.tone==='risk'||t.tone==='watch').length
  const unknown=tasks.filter(t=>t.tone==='unknown').length
  const next=nextReview?'下次计划检查日 '+nextReview+'。':''
  if (act) return {tone:tasks.some(t=>t.tone==='risk')?'risk':'watch',text:'今天有 '+act+' 件事要先处理，按下面顺序逐项核对。'}
  if (checking) return {tone:'unknown',text:'正在核对本机记录与持仓资料…'}
  if (unknown) return {tone:'unknown',text:'暂无到期事项，但有 '+unknown+' 项资料不全，还不能断定今天无事。'}
  return {tone:'ok',text:'今天没有需要处理的事，不用盯盘。'+next}
}

/** 模拟组合的待核对事项，由每日决策页传入，和本机事项一起给结论 */
export type OwnerSummary={tasks:Task[];checking:boolean;nextReview:string|null}

/** 首页没有本机记录也没读模拟组合时，不能说成「今天无事」 */
const NOTHING_LOCAL='本机没有待处理的记录。模拟组合的核对事项见每日决策中心。'

export function DailyTasks({compact=false,owner,children}:{compact?:boolean;owner?:OwnerSummary;children?:ReactNode}) {
  const {snapshot}=usePlan()
  const [tick,refresh]=useState(0)
  const today=localDay()
  useEffect(()=>{
    const update=()=>refresh(n=>n+1)
    const timer=window.setInterval(()=>{if(localDay()!==today)update()},60000)
    window.addEventListener('focus',update)
    window.addEventListener('storage',update)
    return ()=>{window.clearInterval(timer);window.removeEventListener('focus',update);window.removeEventListener('storage',update)}
  },[today])
  const local=useMemo(()=>{
    const candidates=readLocalCandidates()
    const items=candidates.status==='ok'?candidates.items.filter(i=>!isArchived(i)):[]
    // 与投资首页「今日关注」同一口径：每条判断按其最近评估算到期，评估过或已延期的不再计入。归档项不进每日待办。
    let due:ReturnType<typeof rowsOf>|null
    try { due=rowsOf(candidates.status==='ok'?candidates.items:[],loadBook().book).filter(row=>isDue(row,today)) } catch { due=null }
    const doc=snapshot.mode==='ready'?snapshot.document:null
    const status=doc?selectPlanStatus(doc,today):null
    const hasResearch=!!doc?.research.length
    const ledger=readPortfolio('ledger',today).portfolio
    const enabled=!!ledger?.holdings.length ||
      (hasResearch && !!readPortfolio('plan',today).portfolio?.holdings.length)
    const book=readBook(today)
    const noLedger=!book.error && !book.ledger.entries.length
    return {candidates,items,due,hasResearch,status,enabled,tick,ledger,noLedger}
  },[today,snapshot,tick])
  const {result,refresh:retry}=useCatalog(local.enabled)
  const upcoming=useUpcoming(local.items)
  const tasks=useMemo(()=>{
    const rows=[...owner?.tasks??[]]
    // 收益账本是可选的：没建就不算待办，也不算资料不全
    if(!local.noLedger) rows.push(...portfolioTasks('ledger',today,result?.catalog,!!result?.problem))
    if(local.hasResearch) rows.push(...portfolioTasks('plan',today,result?.catalog,!!result?.problem))
    const {status,due,items,candidates}=local
    if (snapshot.conflict || snapshot.unsaved || ['corrupt','unavailable'].includes(snapshot.mode))
      rows.push({title:'检查本机计划',note:'存在未保存的内容或读取异常。',to:planLink,tone:'watch'})
    if (status?.limitState==='breached') rows.push({title:'本机计划 · 持仓超限',note:'核对直接持仓与研究预算上限。',to:planLink,tone:'risk'})
    if (status?.todos.length) rows.push({title:'计划待办 · '+status.todos.length+' 项',note:status.todos[0].label,to:planLink,tone:'watch'})
    if (candidates.status==='unreadable') rows.push({title:'候选记录无法读取',note:'请检查本机备份。',to:'/candidates',tone:'unknown'})
    if (due===null) rows.push({title:'决策记录无法读取',note:'请检查本机决策质量备份。',to:'/invest/decision-quality',tone:'unknown'})
    else if (due.length) {
      const companies=new Set(due.map(row=>row.subject.market+':'+row.subject.code)).size
      rows.push({title:'投资逻辑复查 · '+due.length+' 条判断',note:companies+' 家公司到期或逾期；评估或延期后不再提醒。',to:'/invest/decision-quality?filter=due',tone:'watch'})
    }
    if (items.length) rows.push({title:'未来 7 天财报',note:upcoming.loading?'正在核对…':upcoming.count===null?'财报日期待核对。':upcoming.count+' 家候选公司预计披露',to:'/candidates?earnings=7',tone:upcoming.count===null?'unknown':'info'})
    if (!items.length && candidates.status!=='unreadable' && !compact) rows.push({title:'添加关注公司',note:'加入候选池后显示复查日和近期财报。',to:'/candidates',tone:'info'})
    const order={risk:0,watch:1,unknown:2,info:3,ok:4}
    return rows.sort((a,b)=>order[a.tone]-order[b.tone])
  },[today,local,snapshot,result,upcoming.count,upcoming.loading,compact,owner])
  const primary=local.hasResearch && !local.ledger?'plan':'ledger'
  const verdict=dailyVerdict(tasks,{
    checking:(local.enabled && !result) || upcoming.loading || !!owner?.checking,
    nextReview:local.status?.review.next??owner?.nextReview??null,
  })
  const text=!owner && local.noLedger && verdict.tone==='ok'?NOTHING_LOCAL:verdict.text
  const conclusion=<p className="dc-verdict" data-tone={verdict.tone} role="status">{text}</p>
  return <>
    {!compact && conclusion}
    {children}
    <section className="dc-local" aria-label="今日投资事项">
    <div className="dc-title"><h2><ClipboardCheck size={19}/>{compact?'今日投资决策':'优先核对'}</h2>
      {compact?<Link to="/invest/daily">{tasks.length>1?`全部 ${tasks.length} 项`:'每日决策中心'} <ArrowUpRight size={16}/></Link>:<small>{owner?'模拟组合与本机记录':'仅本机'} · 本机金额不显示</small>}
    </div>
    {compact && conclusion}
    <div className="dc-items">{tasks.slice(0,compact?1:undefined).map(task=>
      <Link key={task.title} to={task.to}><span className="dc-badge" data-tone={task.tone}>{labels[task.tone]}</span>
        <span><b>{task.title}</b><small>{task.note}</small></span><ChevronRight size={16}/></Link>)}
      {compact && <MacroToday today={today}/>}
      {!compact && !!local.items.length && <CandidateCounts items={local.items}/>}
    </div>
    {!compact && local.noLedger && <p className="dc-optional">想跟踪自己的账户，可以<Link to="/invest/returns">建一本收益账本</Link>（可选，仅存本机）。</p>}
    {result?.problem && <button onClick={retry}>重试穿透数据</button>}
    <div className="dc-shortcuts">
      <Link to={riskUrl(primary,'check')}>组合智能体检</Link>
      <Link to={riskUrl(primary,'simulate')}>模拟调仓</Link>
      {compact?<Link to="/invest/daily">查看市场与策略 →</Link>:<Link to={planLink}>本机计划</Link>}
    </div>
  </section>
  </>
}
