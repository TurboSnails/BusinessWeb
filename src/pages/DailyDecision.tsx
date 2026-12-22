import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChartNoAxesCombined, ChevronRight, RefreshCw } from 'lucide-react'
import { Page } from '../components/ui'
import { DailyTasks } from '../features/invest-home/DailyTasks'
import { OwnerDaily } from '../features/invest-home/OwnerDaily'
import { ownerBook, ownerCalendar, ownerTasks, recentReports } from '../features/invest-home/ownerModel'
import { ownerTargetShares } from '../features/investment-plan/components/OwnerRulesCard'
import { useEarningsTrack } from '../features/investment-plan/components/OwnerBooksSectionReport'
import { useOwnerMarks } from '../features/investment-plan/components/useOwnerMarks'
import { useOwnerValuation } from '../features/investment-plan/components/useOwnerValuation'
import { localDay } from '../utils/date'
import { loadDataJson } from '../utils/dataJson'
import { loadBoards, type Board } from '../features/invest-desk/model'
import { dailyFocus, officialPlan } from '../features/invest-desk/decision'
import { monthEndOutlook, officialTier, type LoadedStrategy } from '../features/invest-desk/decisionMonthEnd'
import { deskUrl } from '../features/invest-desk/topics'
import { useDeskPosture } from '../features/invest-desk/posture'
import { loadCombinedStrategyDataset } from '../features/combined-strategy/load'
import { beijingToday } from '../features/combined-strategy/freshness'
import { evaluateQqqRisk, QQQ_PRICES_FILE, type QqqRiskState } from '../features/combined-strategy/qqqRisk'
import { useCompositePosture } from '../features/macro-posture/composite/load'
import { readEquityCap } from '../features/macro-posture/composite/useEquityCapInput'
import '../styles/refine.css'
import '../styles/invest-daily-refine.css'

const titles={us:'美股 · SPY',qqq:'美股 · QQQ',cn:'A 股',hk:'港股'}
const short={us:'SPY ',qqq:'QQQ ',cn:'A 股',hk:'港股'}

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
/** 四个市场各一行；QQQ 的 200 日线回撤提醒单独读取 */
function useMarkets(day:string,attempt:number) {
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
  return useMemo(()=>{
    const rows=boards?.map(board=>({board,focus:dailyFocus(board,qqq)}))
    const alerts=rows?.filter(r=>r.focus.tone==='risk').map(r=>short[r.board.market]+r.focus.state)??[]
    // 已看到的红色提醒照说；没读全时不能当成没有
    const signals=alerts.length || (rows?.length && qqq.status==='ready')?alerts:null
    return {loading:boards===undefined,rows,signals}
  },[boards,qqq])
}

const dots={risk:'rf-dot rf-dot--bad',watch:'rf-dot rf-dot--warn',support:'rf-dot rf-dot--good',neutral:'rf-dot',unknown:'rf-dot dr-dot--open'}

function Markets({loading,rows,signals}:ReturnType<typeof useMarkets>) {
  return <section className="rf-section rf-panel" aria-label="各市场先看什么">
    <div className="rf-head"><h2 className="rf-h2 dr-heading"><ChartNoAxesCombined size={19} aria-hidden="true"/>各市场先看什么</h2><Link className="rf-link" to="/invest/dashboard?market=global">全球对照<ChevronRight size={15} aria-hidden="true"/></Link></div>
    {loading?<p role="status">读取四组市场指标…</p>:!rows?.length?<p role="alert">行情暂不可用，请刷新。</p>:
      <ul className="dr-list">{rows.map(({board,focus})=><li key={board.market}>
        <Link className="rf-row dr-market" to={'/invest/dashboard'+deskUrl(board.market)}>
          <span><b>{titles[board.market]}</b><small className="rf-sub">{focus.date??'日期待核对'}</small></span>
          <span><span><i className={dots[focus.tone]} aria-hidden="true"/>{focus.state}</span><small className="rf-sub">{focus.fact}</small></span>
          <span>{focus.action}{focus.note && <small className="rf-sub">{focus.note}</small>}{board.unavailable.length>0 && <small className="rf-sub">部分来源暂缺</small>}</span>
          <ChevronRight className="dr-go" size={16} aria-hidden="true"/>
        </Link></li>)}
      </ul>}
    <p className="rf-sub dr-foot">沿用仪表盘的六维读数，每个市场列出优先复核的一项，QQQ 另看 200 日线回撤提醒。日期为该指标的观测日，市场提示不改变正式仓位。{!!signals?.length && '红点是市场风险提醒，供复核时参考，不计入上方要处理的事。'}</p>
  </section>
}

function Today({day,attempt}:{day:string;attempt:number}) {
  const rules=useRules(day,attempt)
  const markets=useMarkets(day,attempt)
  const marks=useOwnerMarks()
  const valuation=useOwnerValuation()
  const track=useEarningsTrack()
  const book=useMemo(()=>ownerBook(marks),[marks])
  const calendar=useMemo(()=>ownerCalendar(valuation.status==='done'?valuation.file:valuation.status==='loading'?undefined:null,day),[valuation,day])
  const reports=useMemo(()=>recentReports(track.status==='done'?track.file:null,day),[track,day])
  const {loading,plan,monthEnd,cap}=rules
  const {signals}=markets
  const owner=useMemo(()=>({
    tasks:ownerTasks({book,calendar,reports,monthEnd,cap,trackFailed:track.status==='error',noPlan:!loading && !plan}),
    checking:loading || !monthEnd || book.status==='loading' || calendar.status==='loading' || track.status==='loading',
    nextReview:plan?.review??null,
    rules:{loading,plan,monthEnd,cap,stocks:ownerTargetShares().stocks,signals},
  }),[book,calendar,reports,monthEnd,cap,loading,track.status,plan,signals])
  return <DailyTasks owner={owner}>
    <OwnerDaily book={book} calendar={calendar} reports={reports} plan={plan} loading={loading}/>
    <Markets {...markets}/>
  </DailyTasks>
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
  return <Page className="rf dr-page">
    <header className="rf-top"><div><h1 className="rf-title">每日决策</h1><p className="rf-sub">{day} · 先核对模拟组合，再对照策略和市场</p></div>
      <button type="button" className="rf-link dr-button" onClick={()=>refresh(n=>n+1)}><RefreshCw size={15} aria-hidden="true"/>刷新数据</button></header>
    <Today key={day+':'+attempt} day={day} attempt={attempt}/>
  </Page>
}
