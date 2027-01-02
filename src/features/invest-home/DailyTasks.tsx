import { isArchived } from '../candidates/validation'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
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
import { useReviewedGates } from '../research/reviewedGates'
import { cheapTask } from './cheapTask'
import { DailyBoard } from './DailyBoard'
import { compareTasks, dailyVerdict, type DailyRules, type Task } from './dailyHero'
import type { NextDate } from './dateList'

export { dailyVerdict, type Task }

const planLink='/invest/my-plan?view=local'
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

/** 模拟组合的待核对事项，由每日决策页传入，和本机事项一起给结论 */
export type OwnerSummary={tasks:Task[];checking:boolean;nextReview:string|null;rules?:DailyRules}

/** 今日事项与核对状态，每日决策页和两个首页共用一份排序 */
export function useDailyTasks(compact:boolean,owner?:OwnerSummary) {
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
  const rulesReady = !owner?.rules || (!owner.rules.loading && !!(owner.rules.monthEnd || owner.rules.planIssue))
  const {result,refresh:retry}=useCatalog(rulesReady && local.enabled)
  const upcoming=useUpcoming(local.items, rulesReady)
  const gates=useReviewedGates(rulesReady, true)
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
    const cheap=rulesReady?cheapTask(gates):null
    if (cheap) rows.push(cheap)
    if (items.length) rows.push({title:'未来 7 天财报',note:upcoming.loading?'正在核对…':upcoming.count===null?'财报日期待核对。':upcoming.count+' 家候选公司预计披露',to:'/candidates?earnings=7',tone:upcoming.count===null?'unknown':'info'})
    if (!items.length && candidates.status!=='unreadable' && !compact) rows.push({title:'添加关注公司',note:'加入候选池后显示复查日和近期财报。',to:'/candidates',tone:'info'})
    return rows.sort(compareTasks).map(task => task.source === 'simulation' && !task.title.startsWith('模拟组合') && !task.title.startsWith('作者模拟')
      ? { ...task, title: '作者模拟 · ' + task.title }
      : task)
  },[today,local,snapshot,result,upcoming.count,upcoming.loading,compact,owner,gates,rulesReady])
  const primary=local.hasResearch && !local.ledger?'plan':'ledger'
  const checking= (local.enabled && !result) || upcoming.loading || !!owner?.checking
  const nextReview=local.status?.review.next??owner?.nextReview??null
  return {tasks,checking,nextReview,local,primary,result,retry} as const
}

export function DailyTasks({owner,dates,children}:{owner?:OwnerSummary;dates?:NextDate[]|null;children?:ReactNode}) {
  const {tasks,checking,nextReview,local,primary,result,retry}=useDailyTasks(false,owner)
  return <DailyBoard tasks={tasks} checking={checking} nextReview={nextReview} rules={owner?.rules} dates={dates} candidates={local.items}
    onRetry={result?.problem?retry:undefined} links={{check:riskUrl(primary,'check'),simulate:riskUrl(primary,'simulate'),plan:planLink,ledger:local.noLedger}}>
    {children}</DailyBoard>
}
