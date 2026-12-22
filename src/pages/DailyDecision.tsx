import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, ChartNoAxesCombined, RefreshCw } from 'lucide-react'
import { Page } from '../components/ui'
import { DailyTasks } from '../features/invest-home/DailyTasks'
import { OwnerDaily } from '../features/invest-home/OwnerDaily'
import { ownerBook, ownerCalendar, ownerTasks, recentReports } from '../features/invest-home/ownerModel'
import { useEarningsTrack } from '../features/investment-plan/components/OwnerBooksSectionReport'
import { useOwnerMarks } from '../features/investment-plan/components/useOwnerMarks'
import { useOwnerValuation } from '../features/investment-plan/components/useOwnerValuation'
import { localDay } from '../utils/date'
import { loadDataJson } from '../utils/dataJson'
import { loadBoards, type Board } from '../features/invest-desk/model'
import { dailyFocus, officialPlan } from '../features/invest-desk/decision'
import { MID_MONTH_NOTE, monthEndHeadline, monthEndOutlook, OFFSET_TITLE, officialTier, PENDING_TEXT, type LoadedStrategy, type MonthEnd } from '../features/invest-desk/decisionMonthEnd'
import { deskUrl } from '../features/invest-desk/topics'
import { useDeskPosture } from '../features/invest-desk/posture'
import { loadCombinedStrategyDataset } from '../features/combined-strategy/load'
import { beijingToday } from '../features/combined-strategy/freshness'
import { evaluateQqqRisk, QQQ_PRICES_FILE, type QqqRiskState } from '../features/combined-strategy/qqqRisk'
import { useCompositePosture } from '../features/macro-posture/composite/load'
import { readEquityCap } from '../features/macro-posture/composite/useEquityCapInput'

const titles={us:'美股 · SPY',qqq:'美股 · QQQ',cn:'A 股',hk:'港股'}

function useRules(day:string,attempt:number) {
  const [strategy,setStrategy]=useState<LoadedStrategy|null>()
  const {data}=useDeskPosture(true,day,attempt)
  const composite=useCompositePosture(undefined,attempt)
  useEffect(()=>{
    let alive=true
    loadCombinedStrategyDataset(undefined,attempt>0).then(v=>{if(alive)setStrategy(v)})
      .catch(()=>{if(alive)setStrategy(null)})
    return ()=>{alive=false}
  },[attempt])
  const loading=strategy===undefined || data===undefined
  const cap=readEquityCap()
  const plan=useMemo(()=>strategy?.freshness?.stale===false && !strategy.freshness.partial && data
    ?officialPlan(strategy.data,data.summary,beijingToday(),cap):null,[strategy,data,cap])
  const file=composite.status==='ready'?composite.data:null
  const monthEnd=useMemo(()=>loading || composite.status==='loading'?null
    :monthEndOutlook(file,plan?officialTier(strategy):null),[loading,composite.status,file,strategy,plan])
  return {loading,cap,plan,monthEnd}
}
type Rules=ReturnType<typeof useRules>

function MonthEndLine({monthEnd,cap}:{monthEnd:MonthEnd;cap:number}) {
  if(monthEnd.status==='unknown') return <small>{monthEnd.reason}，暂不判断月底是否换档。</small>
  if(monthEnd.status==='pending') return <small>{PENDING_TEXT}</small>
  if(monthEnd.status==='closed') return <small>本月交易日已结束，等待正式定档。</small>
  if(monthEnd.status==='steady' && !monthEnd.offset) return <small>截至 {monthEnd.asOf} 收盘，暂无月底换档迹象，剩余 {monthEnd.remaining} 个交易日。</small>
  return <div className="dc-month-end" role="note">
    <b>{monthEnd.status==='steady'?OFFSET_TITLE:monthEndHeadline(monthEnd,cap)}</b>
    <span>{monthEnd.status==='steady'?monthEnd.offset:monthEnd.condition}</span>
    <small>截至 {monthEnd.asOf} 收盘，剩余 {monthEnd.remaining} 个交易日。{MID_MONTH_NOTE}</small>
  </div>
}

function Markets({day,attempt,rules}:{day:string;attempt:number;rules:Rules}) {
  const [boards,show]=useState<Board[]|null>()
  const [qqq,setQqq]=useState<QqqRiskState>({status:'loading'})
  useEffect(()=>{
    const c=new AbortController()
    loadBoards('global',day,c.signal,attempt>0).then(v=>{if(!c.signal.aborted)show(v)})
      .catch(()=>{if(!c.signal.aborted)show(null)})
    loadDataJson<unknown>(QQQ_PRICES_FILE,{signal:c.signal,fresh:attempt>0,timeoutMs:20_000})
      .then(raw=>{if(!c.signal.aborted)setQqq(evaluateQqqRisk(raw,new Date()))})
      .catch(()=>{if(!c.signal.aborted)setQqq({status:'error',message:''})})
    return ()=>c.abort()
  },[day,attempt])
  const {loading,plan,cap,monthEnd}=rules
  return <>
    <section className="dc-rule">
      <div className="dc-title"><h2>美股仓位规则</h2><Link to="/invest/strategy">综合策略 <ArrowUpRight size={15}/></Link></div>
      {loading?<p role="status">核对正式档位中…</p>:plan?<>
        <p><b>{plan.tier}档 · 目标 {plan.target}%</b>　按美股上限 {cap}% × 档位比例 {plan.share}%</p>
        {monthEnd && <MonthEndLine monthEnd={monthEnd} cap={cap}/>}
        <small>{plan.date} 正式定档 · 未设置上限按 100% 计算。{plan.review && '下次复核 '+plan.review}</small>
      </>:<p>正式档位缺失、过期或与日线不一致，暂不显示目标比例。请核对综合策略。</p>}
    </section>
    <section className="dc-markets">
      <div className="dc-title"><h2><ChartNoAxesCombined size={19}/>各市场先看什么</h2><Link to="/invest/dashboard?market=global">全球对照 <ArrowUpRight size={15}/></Link></div>
      {boards===undefined?<p role="status">读取四组市场指标…</p>:!boards?.length?<p role="alert">行情暂不可用，请刷新。</p>:
        boards.map(board=>{
          const focus=dailyFocus(board,qqq)
          return <Link key={board.market} className="dc-market" to={'/invest/dashboard'+deskUrl(board.market)}>
            <span><b>{titles[board.market]}</b><small>{focus.date??'日期待核对'}</small></span>
            <span><span className="dc-badge" data-tone={focus.tone}>{focus.state}</span><small>{focus.fact}</small></span>
            <span>{focus.action}{focus.note && <small>{focus.note}</small>}{board.unavailable.length>0 && <small>部分来源暂缺</small>}</span>
            <ArrowUpRight size={16}/>
          </Link>
        })}
      <small>沿用仪表盘的六维读数，每个市场列出优先复核的一项，QQQ 另看 200 日线回撤提醒。日期为该指标的观测日，市场提示不改变正式仓位。</small>
    </section>
  </>
}

function Today({day,attempt}:{day:string;attempt:number}) {
  const rules=useRules(day,attempt)
  const marks=useOwnerMarks()
  const valuation=useOwnerValuation()
  const track=useEarningsTrack()
  const book=useMemo(()=>ownerBook(marks),[marks])
  const calendar=useMemo(()=>ownerCalendar(valuation.status==='done'?valuation.file:valuation.status==='loading'?undefined:null,day),[valuation,day])
  const reports=useMemo(()=>recentReports(track.status==='done'?track.file:null,day),[track,day])
  const {loading,plan,monthEnd,cap}=rules
  const owner=useMemo(()=>({
    tasks:ownerTasks({book,calendar,reports,monthEnd,cap,trackFailed:track.status==='error',noPlan:!loading && !plan}),
    checking:loading || !monthEnd || book.status==='loading' || calendar.status==='loading' || track.status==='loading',
    nextReview:plan?.review??null,
  }),[book,calendar,reports,monthEnd,cap,loading,track.status,plan])
  return <>
    <DailyTasks owner={owner}>
      <OwnerDaily book={book} calendar={calendar} reports={reports} plan={plan} monthEnd={monthEnd} cap={cap}/>
    </DailyTasks>
    <Markets day={day} attempt={attempt} rules={rules}/>
  </>
}

export default function DailyDecision() {
  const [day,setDay]=useState(localDay())
  const [attempt,refresh]=useState(0)
  useEffect(()=>{
    const update=()=>setDay(localDay())
    const timer=window.setInterval(update,60000)
    window.addEventListener('focus',update)
    return ()=>{window.clearInterval(timer);window.removeEventListener('focus',update)}
  },[])
  return <Page className="dc-page">
    <header className="dc-title"><div><h1>每日决策中心</h1><small>{day} · 先核对模拟组合，再对照策略和市场</small></div>
      <button onClick={()=>refresh(n=>n+1)}><RefreshCw size={15}/>刷新数据</button></header>
    <Today key={day+':'+attempt} day={day} attempt={attempt}/>
  </Page>
}
