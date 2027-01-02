import { useNearViewport } from '../hooks/useNearViewport'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, RefreshCw } from 'lucide-react'
import { Page } from '../components/ui'
import { DailyTasks } from '../features/invest-home/DailyTasks'
import { OwnerDaily } from '../features/invest-home/OwnerDaily'
import { useDailyOwner, type DailyMarkets } from '../features/invest-home/useDailyOwner'
import { localDay } from '../utils/date'
import { deskUrl } from '../features/invest-desk/topics'
import '../styles/refine.css'
import '../styles/invest-daily-refine.css'

const titles={us:'美股 · SPY',qqq:'美股 · QQQ',cn:'A 股',hk:'港股'}

const dots={risk:'rf-dot rf-dot--bad',watch:'rf-dot rf-dot--warn',support:'rf-dot rf-dot--good',neutral:'rf-dot',unknown:'rf-dot dr-dot--open'}

function Markets({loading,rows,signals}:DailyMarkets) {
  return <section className="rf-section rf-panel" aria-label="各市场先看什么">
    <div className="rf-panel__bar"><h2>各市场先看什么</h2><Link className="rf-link" to="/invest/dashboard?market=global">全球对照<ChevronRight size={15} aria-hidden="true"/></Link></div>
    {loading?<p className="rf-row" role="status">读取四组市场指标…</p>:!rows?.length?<p className="rf-row" role="alert">行情暂不可用，请刷新。</p>:
      <ul>{rows.map(({board,focus})=><li key={board.market}>
        <Link className="rf-row dr-market" to={'/invest/dashboard'+deskUrl(board.market)}>
          <span><b>{titles[board.market]}</b><small className="rf-sub">{focus.date??'日期待核对'}</small></span>
          <span><span className="dr-state"><i className={dots[focus.tone]} aria-hidden="true"/>{focus.state}</span><small className="rf-sub">{focus.fact}</small></span>
          <span>{focus.action}{focus.note && <small className="rf-sub">{focus.note}</small>}{board.unavailable.length>0 && <small className="rf-sub">部分来源暂缺</small>}</span>
          <ChevronRight className="rf-chevron" size={16} aria-hidden="true"/>
        </Link></li>)}
      </ul>}
    <p className="rf-row rf-sub">每个市场只挑一条最该看的。日期是这个数的日期。这些都不会改变股票比例。{!!signals?.length && '红点只是提醒，不是今天要做的事。'}</p>
  </section>
}

function Today({day,attempt}:{day:string;attempt:number}) {
  const marker = useRef<HTMLDivElement>(null)
  const nearMarkets = useNearViewport(marker, '300px 0px')
  const {owner,dates,book,calendar,reports,plan,loading,markets,boughtCount,heldCount,installmentCount,installmentIssue}=useDailyOwner(day,{attempt,nearMarkets})
  return <DailyTasks owner={owner} dates={dates}>
    <OwnerDaily boughtCount={boughtCount} heldCount={heldCount} book={book} calendar={calendar} reports={reports} plan={plan} loading={loading}
      ready={owner.rules?.awaiting?.ready} planIssue={owner.rules?.planIssue} installmentCount={installmentCount} installmentIssue={installmentIssue}/>
    <div ref={marker}><Markets {...markets}/></div>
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
      <button type="button" className="rf-btn" onClick={()=>refresh(n=>n+1)}><RefreshCw size={15} aria-hidden="true"/>刷新数据</button></header>
    <Today key={day+':'+attempt} day={day} attempt={attempt}/>
  </Page>
}
