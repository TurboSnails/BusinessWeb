import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, ChartNoAxesCombined, RefreshCw } from 'lucide-react'
import { Page } from '../components/ui'
import { DailyTasks } from '../features/invest-home/DailyTasks'
import { localDay } from '../utils/date'
import { loadBoards, type Board } from '../features/invest-desk/model'
import { marketFocus, officialPlan, signalOf, toneNames } from '../features/invest-desk/decision'
import { deskUrl } from '../features/invest-desk/topics'
import { useDeskPosture } from '../features/invest-desk/posture'
import { loadCombinedStrategyDataset } from '../features/combined-strategy/load'
import { beijingToday } from '../features/combined-strategy/freshness'
import { readEquityCap } from '../features/macro-posture/composite/useEquityCapInput'

const titles={us:'美股 · SPY',qqq:'美股 · QQQ',cn:'A 股',hk:'港股'}
function Markets({day,attempt}:{day:string;attempt:number}) {
  const [boards,show]=useState<Board[]|null>()
  const [strategy,setStrategy]=useState<Awaited<ReturnType<typeof loadCombinedStrategyDataset>>|null>()
  const {data}=useDeskPosture(true,day,attempt)
  useEffect(()=>{
    const c=new AbortController()
    loadBoards('global',day,c.signal,attempt>0).then(v=>{if(!c.signal.aborted)show(v)})
      .catch(()=>{if(!c.signal.aborted)show(null)})
    loadCombinedStrategyDataset(undefined,attempt>0).then(v=>{if(!c.signal.aborted)setStrategy(v)})
      .catch(()=>{if(!c.signal.aborted)setStrategy(null)})
    return ()=>c.abort()
  },[day,attempt])
  const plan=strategy?.freshness?.stale===false && !strategy.freshness.partial && data
    ?officialPlan(strategy.data,data.summary,beijingToday(),readEquityCap()):null
  return <>
    <section className="dc-rule">
      <div className="dc-title"><h2>美股仓位规则</h2><Link to="/invest/strategy">综合策略 <ArrowUpRight size={15}/></Link></div>
      {strategy===undefined || data===undefined?<p role="status">核对正式档位中…</p>:plan?<>
        <p><b>{plan.tier}档 · 目标 {plan.target}%</b>　按美股上限 {readEquityCap()}% × 档位比例 {plan.share}%</p>
        <small>{plan.date} 正式定档 · 未设置上限按 100% 计算。{plan.review && '下次复核 '+plan.review}</small>
      </>:<p>正式档位缺失、过期或与日线不一致，暂不显示目标比例。请核对综合策略。</p>}
    </section>
    <section className="dc-markets">
      <div className="dc-title"><h2><ChartNoAxesCombined size={19}/>各市场先看什么</h2><Link to="/invest/dashboard?market=global">全球对照 <ArrowUpRight size={15}/></Link></div>
      {boards===undefined?<p role="status">读取四组市场指标…</p>:!boards?.length?<p role="alert">行情暂不可用，请刷新。</p>:
        boards.map(board=>{
          const focus=marketFocus(board)
          const reading=board.readings.find(r=>r.id===focus.dimension)
          const state=reading?signalOf(reading,board).status:toneNames[focus.tone]
          return <Link key={board.market} className="dc-market" to={'/invest/dashboard'+deskUrl(board.market)}>
            <span><b>{titles[board.market]}</b><small>{focus.date??'日期待核对'}</small></span>
            <span><span className="dc-badge" data-tone={focus.tone}>{state}</span><small>{focus.fact}</small></span>
            <span>{focus.action}{board.unavailable.length>0 && <small>部分来源暂缺</small>}</span>
            <ArrowUpRight size={16}/>
          </Link>
        })}
      <small>沿用仪表盘的六维读数，每个市场列出优先复核的一项。日期为该指标的观测日，市场提示不改变正式仓位。</small>
    </section>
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
    <header className="dc-title"><div><h1>每日决策中心</h1><small>{day} · 先核对个人组合，再对照策略和市场</small></div>
      <button onClick={()=>refresh(n=>n+1)}><RefreshCw size={15}/>刷新数据</button></header>
    <DailyTasks key={attempt}/>
    <Markets key={day+':'+attempt} day={day} attempt={attempt}/>
  </Page>
}
