import { Fragment, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ShieldCheck, SlidersHorizontal, ArrowUpRight, ChartNoAxesColumn, Grid3x3, History, Layers, LockKeyhole, PieChart, Wallet } from 'lucide-react'
import { Page } from '../components/ui'
import { localDay } from '../utils/date'
import { loadDataJson } from '../utils/dataJson'
import { ageOf, STALE_DAYS } from '../features/invest-desk/riskModel'
import { getPlanRepository } from '../features/investment-plan/repository'
import { fullCatalog } from '../features/portfolio-risk/fullCatalog'
import { pct } from '../features/portfolio-risk/summary'
import { useCatalog } from '../features/portfolio-risk/useCatalog'
import { Checkup } from '../features/portfolio-risk/Checkup'
import { Simulator } from '../features/portfolio-risk/Simulator'
import { readLimits } from '../features/portfolio-risk/healthModel'
import { CorrelationPanel } from '../features/portfolio-risk/CorrelationPanel'
import { RiskContribution } from '../features/portfolio-risk/RiskContribution'
import { HistoricalReplay } from '../features/portfolio-risk/HistoricalReplay'
import { readPortfolio, type Mode } from '../features/portfolio-risk/sources'
import { summarizeRisk } from '../features/portfolio-risk/summary'
import { RiskReport } from '../features/portfolio-risk/RiskReport'
import type { Portfolio } from '../features/portfolio-risk/types'
import '../features/portfolio-risk/portfolioRisk.css'
import '../features/portfolio-risk/workbench.css'

const modes = { ledger:'收益账本', plan:'本机计划', example:'查看示例', cross:'跨市场示例' }
const edit = {ledger:'/invest/returns',plan:'/invest/my-plan?view=local'}

function Results({portfolio,mode,current,open,simulated}:{portfolio:Portfolio;mode:Mode;current:View;open:(id:View)=>void;simulated:boolean}) {
  const [detailed,setDetailed] = useState(false)
  const [detailAttempt,reload] = useState(0)
  const [detail,setDetail] = useState<unknown>()
  useEffect(()=>{
    if (!detailed || detail!==undefined) return
    const abort=new AbortController()
    loadDataJson('portfolio-full.json',{signal:abort.signal,fresh:detailAttempt>0,timeoutMs:15000})
      .then(v=>{if(!abort.signal.aborted)setDetail(v??null)})
      .catch(()=>{if(!abort.signal.aborted)setDetail(null)})
    return ()=>abort.abort()
  },[detailed,detailAttempt,detail])
  const [merge,setMerge] = useState(true)
  const {result,refresh}=useCatalog()
  const [limits,apply]=useState(()=>readLimits(mode))
  useEffect(()=>{
    const sync=()=>apply(readLimits(mode))
    if (mode==='example'||mode==='cross') return
    window.addEventListener('storage',sync)
    return ()=>window.removeEventListener('storage',sync)
  },[mode])
  const baseline = useMemo(()=>{
    if (!result?.catalog) return
    try { return summarizeRisk(portfolio,result.catalog) } catch { return null }
  },[portfolio,result])
  const expanded=useMemo(()=>{
    if (!result?.catalog || !detailed || detail===undefined) return
    try {
      const catalog=fullCatalog(result.catalog,detail,result.companies,portfolio.asOf)
      return {catalog, data:summarizeRisk(portfolio,catalog)}
    } catch { return null }
  },[portfolio,detail,detailed,result])
  const data=detailed?expanded?.data:baseline
  const active=expanded?.catalog??result?.catalog
  const broken = data?.coverage.filter(c=>c.kind==='rejected') ?? []
  const paired = data?.companies.filter(c=>c.listings) ?? []
  const shown = !merge && paired.length && active ? summarizeRisk(portfolio,active,false) : data
  if (!result) return <p role="status" className="pr-box">正在读取基金成分与行业资料…</p>
  return <>
    {data && <p>每项持仓占多少，都按包括现金在内的总资产算。</p>}
    {['check','simulate'].includes(current) && detailed && <small>每日决策中心采用最新摘要，结果可能与全持仓不同。</small>}
    {baseline && baseline.coverage.some(c=>c.asOf || c.kind==='unknown' || c.kind==='rejected') && <section className="pr-basis">
      <div className="pr-meta">
        <b>基金持仓口径</b>
        <div className="pr-switch" role="group" aria-label="基金持仓口径">
          <button aria-pressed={!detailed} onClick={()=>setDetailed(false)}>最新摘要</button>
          <button aria-pressed={detailed} onClick={()=>setDetailed(true)}>全持仓穿透</button>
        </div>
      </div>
      {!detailed && <small>境内 ETF 摘要取季报前十大，全持仓取中报或年报。</small>}
      {detailed && expanded===undefined && <p role="status">正在核对持仓明细…</p>}
      {detailed && expanded===null && <p role="alert">持仓明细暂不可用。<button onClick={()=>{setDetail(undefined);reload(n=>n+1)}}>重试加载明细</button></p>}
      {detailed && data && <>
        <div className="pr-meta"><b>已识别占总资产 {pct(data.known)}</b><small>最新摘要 {pct(baseline.known)} · 本次读入 {data.coverage.filter(c=>c.reportedCount).length} 份明细</small></div>
        <small>按基金整份替换。境内采用中报或年报，美元 ETF 优先采用发行人明细。两种口径的持仓日期可能不同，比例差异不能当作加减仓。未匹配到明细的基金保留摘要，具体日期与缺项见穿透明细。</small>
      </>}
    </section>}
    {(result.problem || baseline===null) && <div className="pr-box pr-alert" role="alert">
      {baseline===null?'持仓权重校验未通过，已停止计算。':result.problem}
      <button onClick={refresh}>重新加载</button>
    </div>}
    {broken.length>0 && <div className="pr-box pr-alert" role="alert">
      {broken.map(c=><p key={c.currency+c.symbol}><b>{c.symbol}</b>（占总资产 {pct(c.weight)}）：<span>该基金持仓数据异常，未穿透。</span>{c.reason}。</p>)}
      <small>这部分没有计入公司和行业集中度，实际集中度可能更高。</small>
    </div>}
    {current==='exposure' && paired.length>0 && <div className="pr-basis pr-group">
      <div className="pr-meta"><b>{paired.length} 家公司通过多个市场持有</b>
        <div className="pr-switch" role="group" aria-label="上市证券统计口径">
          <button aria-pressed={merge} onClick={()=>setMerge(true)}>按公司合并</button>
          <button aria-pressed={!merge} onClick={()=>setMerge(false)}>按市场分开</button>
        </div>
      </div>
      <small>{paired.slice(0,4).map(c=>c.name).join('、')}{paired.length>4?'等':''}。展开底层公司可查看各市场代码和持有路径。切换口径不改变证券市值和历史回放。</small>
    </div>}
    {current==='check' && data && <Checkup mode={mode} data={data} limits={limits} apply={apply} simulate={()=>open('simulate')}/>}
    {simulated && baseline && active && <div hidden={current!=='simulate' || !data}>
      <Simulator detailed={detailed} partialData={!!result.problem} base={portfolio} catalog={active} data={data??baseline} limits={limits} check={()=>open('check')}/>
    </div>}
    {portfolio.holdings.length>0 && shown && result.catalog && <div className="pr-base-report" hidden={current!=='exposure'}><RiskReport data={shown} separate={!merge && paired.length>0} portfolio={portfolio} sectorAsOf={result.catalog.sectorAsOf}/></div>}
  </>
}

const views = [
  { id: 'check', title: '组合体检', hint: '核对穿透上限', icon: ShieldCheck },
  { id: 'simulate', title: '模拟调仓', hint: '预览调整结果', icon: SlidersHorizontal },
  { id: 'exposure', title: '持仓穿透', hint: '公司与行业集中度', icon: Layers },
  { id: 'contribution', title: '风险贡献度', hint: '谁带来波动和回撤', icon: ChartNoAxesColumn },
  { id: 'history', title: '历史压力回放', hint: '按当前权重模拟', icon: History },
  { id: 'correlation', title: '组合相关性', hint: '哪些持仓同涨同跌', icon: Grid3x3 },
] as const
type View = typeof views[number]['id']

function Analysis({portfolio,mode}:{portfolio:Portfolio;mode:Mode}) {
  const [params,setParams]=useSearchParams()
  const selected=views.find(v=>v.id===params.get('view'))?.id??'exposure'
  const [visited,visit]=useState<Partial<Record<View,boolean>>>({[selected]:true})
  function open(id:View) {
    const next=new URLSearchParams(params)
    next.set('view',id)
    setParams(next,{replace:true,preventScrollReset:true})
    visit(prev=>({...prev,[id]:true}))
    const nav = document.getElementById('pr-nav')
    if (nav && nav.getBoundingClientRect().top <= parseFloat(getComputedStyle(nav).top)+1) {
      requestAnimationFrame(()=>document.getElementById('pr-content')?.scrollIntoView?.({block:'start'}))
    }
  }
  const count = portfolio.holdings.length
  const withFx = !!portfolio.cashByCurrency?.USD || !!portfolio.cashByCurrency?.HKD
  const available = views.filter(({id})=>['exposure','simulate','check'].includes(id) || (id==='correlation' ? count>1 : count>0 || withFx))
  const current = available.some(v=>v.id===selected) ? selected : 'exposure'
  const visible = (id:View) => !!visited[id] || current===id
  return <>
    {available.length>1 && <div id="pr-nav" className="pr-nav" role="group" aria-label="风险分析工具">
      {available.map(({id,title,hint,icon:Icon})=><button key={id} data-view={id}
        aria-pressed={current===id} onClick={()=>open(id)}>
        <Icon size={19} aria-hidden="true"/><span>{title}<small>{hint}</small></span>
      </button>)}
    </div>}
    <div id="pr-content">
      <div className="pr-report" hidden={!['exposure','check','simulate'].includes(current)}>
        {!count && current==='exposure' && <p className="pr-box">现金占总资产 100%。当前没有可穿透的证券持仓。{withFx && '可在风险贡献度和历史压力回放中查看汇率影响。'}</p>}
        {!!count || visible('check') || visible('simulate') ? <Results portfolio={portfolio} mode={mode} open={open} current={current} simulated={visible('simulate')}/> : null}
      </div>
      {visible('contribution') && (count>0 || withFx) && <div hidden={current!=='contribution'}><RiskContribution portfolio={portfolio} embedded/></div>}
      {visible('history') && (count>0 || withFx) && <div hidden={current!=='history'}><HistoricalReplay portfolio={portfolio}/></div>}
      {visible('correlation') && count>1 && <div hidden={current!=='correlation'}><CorrelationPanel portfolio={portfolio} embedded/></div>}
    </div>
  </>
}

function Start({mode,reason,example}:{mode:'plan'|'ledger';reason?:string;example:()=>void}) {
  const [params]=useSearchParams()
  const view=params.get('view')
  const sample=readPortfolio('example',localDay()).portfolio!
  const rows=[...sample.holdings,{symbol:'现金',value:sample.cash}]
  return <section className="pr-box pr-start">
    <div className="pr-setup">
      <h2>{view==='simulate'?'模拟调仓 · 先选择一组持仓':view==='check'?'组合体检 · 先选择一组持仓':'哪些持仓投向了同一家公司？'}</h2>
      {reason && <p>{reason}</p>}
      <div className="pr-actions">
        <Link className="pr-primary" to={edit[mode]}><Wallet size={16} aria-hidden="true"/>打开{modes[mode]} <ArrowUpRight size={15} aria-hidden="true"/></Link>
        {view==='simulate' && mode==='ledger' && !getPlanRepository().getSnapshot().document && <Link to={edit.plan}>建立本机计划</Link>}
      </div>
      <small>{mode==='ledger'?'读取期末证券市值和现金，外币按账本汇率折算。':'只读取同一估值日的研究持仓，不叠加预算配置。'}</small>
    </div>
    <aside className="pr-preview">
      <div className="pr-meta"><b>美股组合示例</b><small>虚拟权重 · 只读</small></div>
      {rows.map(row=>{
        const ratio=Number(row.value)/Number(sample.total)
        return <div className="pr-sample-row" key={row.symbol}>
          <b>{row.symbol}</b><svg viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true"><rect width={100*ratio} height="8" rx="1" fill="currentColor"/></svg><span>{Math.round(ratio*100)}%</span>
        </div>
      })}
      <p>看直接持有的英伟达与三只 ETF 的底层持仓有多少重合。</p>
      <button onClick={example}>{view==='simulate'?'用示例模拟调仓':view==='check'?'用示例做体检':'用示例组合体验'} <ArrowUpRight size={15} aria-hidden="true"/></button>
    </aside>
  </section>
}

function usePortfolio(mode: Mode) {
  const [,refresh] = useState(0)
  useEffect(()=>{
    const update = ()=>refresh(n=>n+1)
    const unsubscribe = mode==='plan'?getPlanRepository().subscribe(update):undefined
    window.addEventListener('focus',update)
    window.addEventListener('storage',update)
    return ()=>{
      unsubscribe?.()
      window.removeEventListener('focus',update)
      window.removeEventListener('storage',update)
    }
  },[mode])
  const today = localDay()
  return { today, ...readPortfolio(mode, today) }
}

export default function PortfolioRisk() {
  const [params,setParams] = useSearchParams()
  const source = params.get('source')
  const mode = source==='plan'||source==='example'||source==='cross'?source:'ledger'
  const { today, portfolio, reason, emptyLedger } = usePortfolio(mode)
  const demo = mode === 'example' || mode === 'cross'
  const select = (value:Mode)=>{
    const next=new URLSearchParams(params)
    if (value==='ledger') next.delete('source')
    else next.set('source',value)
    setParams(next)
  }
  return <Page className="pr-page">
    <header>
      <div className="pr-meta"><h1><PieChart size={22} aria-hidden="true"/>组合底层风险</h1><Link to="/invest/daily">每日决策中心 ↗</Link></div>
      <p>这里帮你查股票和基金有没有重复买到同一家公司。</p>
      {emptyLedger && <p>想查自己的持仓，先去收益账本记下已有的股票和基金。还没买过，可以先看示例。</p>}
    </header>
    <div className="pr-sources">
      <div className="pr-switch" role="group" aria-label="组合来源">
        {(Object.keys(modes) as Mode[]).map(k=><button key={k} data-demo={k==='example'||k==='cross'} aria-pressed={mode===k} onClick={()=>select(k)}>{modes[k]}</button>)}
      </div>
      <small><LockKeyhole size={14} aria-hidden="true"/>只读本机持仓 · 隐藏金额 · 各来源分开计算</small>
    </div>
    {portfolio ? <Fragment key={mode}>
      <div className="pr-meta pr-context" data-demo={demo}>
        <span>{demo?'示例组合 · 虚拟权重，不保存':mode==='plan'?'研究持仓 · 不叠加预算配置':'账本持仓与现金'}　估值日 {portfolio.asOf}</span>
        {!demo && <Link to={edit[mode]}>更新{modes[mode]} ↗</Link>}
        {ageOf(portfolio.asOf,today)>STALE_DAYS && <strong>距估值日已超过 {STALE_DAYS} 天，仅供回看</strong>}
      </div>
      <Analysis key={(portfolio.planRef?.id ?? '')+':'+(portfolio.planRef?.revision ?? '')+':'+portfolio.asOf+':'+portfolio.cash+':'+portfolio.holdings.map(h=>h.currency+h.symbol+':'+h.value).join(',')} portfolio={portfolio} mode={mode}/>
    </Fragment> : demo ? <p role="alert">示例暂不可用。</p> : <Start mode={mode} reason={emptyLedger ? undefined : reason} example={()=>select('example')}/>}
  </Page>
}
