import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowUpRight, ShieldCheck } from 'lucide-react'
import { Page } from '../components/ui'
import { localDay } from '../utils/date'
import { loadDataJson } from '../utils/dataJson'
import { ageOf, STALE_DAYS } from '../features/invest-desk/riskModel'
import { getPlanRepository } from '../features/investment-plan/repository'
import { fullCatalog } from '../features/portfolio-risk/fullCatalog'
import { pct } from '../features/portfolio-risk/summary'
import { extendCatalog } from '../features/portfolio-risk/linked'
import domestic from '../../data-raw/portfolio-risk/domestic.json'
import { CorrelationPanel } from '../features/portfolio-risk/CorrelationPanel'
import { RiskContribution } from '../features/portfolio-risk/RiskContribution'
import { HistoricalReplay } from '../features/portfolio-risk/HistoricalReplay'
import { buildCatalog } from '../features/portfolio-risk/catalog'
import { readPortfolio, type Mode } from '../features/portfolio-risk/sources'
import { summarizeRisk } from '../features/portfolio-risk/summary'
import { RiskReport } from '../features/portfolio-risk/RiskReport'
import type { Catalog, Portfolio } from '../features/portfolio-risk/types'
import '../features/portfolio-risk/portfolioRisk.css'

const modes = { ledger:'收益账本', plan:'本机计划', example:'查看示例', cross:'跨市场示例' }
const edit = {ledger:'/invest/returns',plan:'/invest/my-plan?view=local'}
type Load = { catalog?: Catalog; companies?:unknown; problem?: string }

function Results({portfolio}:{portfolio:Portfolio}) {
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
  const [attempt,retry] = useState(0)
  const [result,setResult] = useState<Load>()
  useEffect(()=>{
    const controller = new AbortController()
    const options = {signal:controller.signal, fresh:attempt>0, timeoutMs:15000}
    Promise.all(['tech-etf-compare.json','company-index.json'].map(name=>
      loadDataJson(name,options).catch(()=>null)
    )).then(([funds,index])=>{
      if (controller.signal.aborted) return
      const usable = (body:unknown) => body && typeof body==='object' &&
        !['error','failed','unavailable'].includes(String(Reflect.get(body,'status'))) ? body : null
      const companies = usable(index)
      const catalog = extendCatalog(buildCatalog(usable(funds),companies),domestic)
      const missing = []
      if (!catalog.funds.size) missing.push('ETF 成分')
      if (!companies || !('items' in companies) || !Array.isArray(companies.items) || !companies.items.length) missing.push('公司与行业')
      setResult({catalog,companies,
        problem:missing.length?missing.join('、')+'资料暂不可用。仅显示可核对部分。':undefined})
    }).catch(()=>{if(!controller.signal.aborted)setResult({problem:'无法解析持仓资料。'})})
    return ()=>controller.abort()
  },[attempt])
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
  const paired = data?.companies.filter(c=>c.listings) ?? []
  const shown = !merge && paired.length && active ? summarizeRisk(portfolio,active,false) : data
  if (!result) return <p role="status" className="pr-box">正在读取基金成分与行业资料…</p>
  return <>
    {baseline && baseline.coverage.some(c=>c.asOf || c.kind==='unknown') && <section className="pr-box">
      <div className="pr-meta">
        <b>基金持仓口径</b>
        <div className="pr-switch" role="group" aria-label="基金持仓口径">
          <button aria-pressed={!detailed} onClick={()=>setDetailed(false)}>最新摘要</button>
          <button aria-pressed={detailed} onClick={()=>setDetailed(true)}>全持仓穿透</button>
        </div>
      </div>
      {!detailed && <small>境内 ETF 先看季报前十大。切换到全持仓，可查看中报或年报中披露的其余股票。</small>}
      {detailed && expanded===undefined && <p role="status">正在核对持仓明细…</p>}
      {detailed && expanded===null && <p role="alert">持仓明细暂不可用。<button onClick={()=>{setDetail(undefined);reload(n=>n+1)}}>重试加载明细</button></p>}
      {detailed && data && <>
        <div className="pr-meta"><b>已识别占总资产 {pct(data.known)}</b><small>最新摘要 {pct(baseline.known)} · 本次读入 {data.coverage.filter(c=>c.reportedCount).length} 份明细</small></div>
        <small>按基金整份替换。境内采用中报或年报，美元 ETF 优先采用发行人明细。两种口径的持仓日期可能不同，比例差异不能当作加减仓。未匹配到明细的基金保留摘要，具体日期与缺项见穿透明细。</small>
      </>}
    </section>}
    {(result.problem || baseline===null) && <div className="pr-box pr-alert" role="alert">
      {baseline===null?'持仓权重校验未通过，已停止计算。':result.problem}
      <button onClick={()=>{setResult(undefined);retry(n=>n+1)}}>重新加载</button>
    </div>}
    {paired.length>0 && <div className="pr-box pr-group">
      <div className="pr-meta"><b>{paired.length} 家公司通过多个市场持有</b>
        <div className="pr-switch" role="group" aria-label="上市证券统计口径">
          <button aria-pressed={merge} onClick={()=>setMerge(true)}>按公司合并</button>
          <button aria-pressed={!merge} onClick={()=>setMerge(false)}>按市场分开</button>
        </div>
      </div>
      <small>{paired.slice(0,4).map(c=>c.name).join('、')}{paired.length>4?'等':''}。展开底层公司可查看各市场代码和持有路径。切换口径不改变证券市值和历史回放。</small>
    </div>}
    {shown && result.catalog && <RiskReport data={shown} portfolio={portfolio} sectorAsOf={result.catalog.sectorAsOf}/>}
  </>
}

function SourceView({mode,example}:{mode:Mode;example:()=>void}) {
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
  const demo = mode==='example' || mode==='cross'
  const {portfolio,reason} = readPortfolio(mode,today)
  if (!portfolio) return <section className="pr-box pr-start">
    <ShieldCheck size={32} aria-hidden="true"/>
    <h2>查看同一家公司在不同持仓中的占比</h2>
    <p>{reason}</p>
    <div className="pr-actions">
      {!demo && <Link className="pr-primary" to={edit[mode]}>打开{modes[mode]} <ArrowUpRight size={16} aria-hidden="true"/></Link>}
      <button onClick={example}>用示例组合体验</button>
    </div>
    <small>示例包括 QQQ、SPY、SMH、英伟达和现金。使用虚拟权重，读取站内实际基金清单。</small>
  </section>
  return <>
    <div className="pr-meta">
      <span>{demo?'示例组合 · 虚拟权重，不保存':mode==='plan'?'仅研究持仓 · 不叠加预算配置':'账本持仓与现金'}　估值日 {portfolio.asOf}</span>
      {!demo && <Link to={edit[mode]}>更新{modes[mode]} ↗</Link>}
      {ageOf(portfolio.asOf,today)>STALE_DAYS && <strong>距估值日已超过 {STALE_DAYS} 天，仅供回看</strong>}
    </div>
    {(portfolio.holdings.length>0 || !!portfolio.cashByCurrency?.USD || !!portfolio.cashByCurrency?.HKD) &&
      <><RiskContribution portfolio={portfolio}/><HistoricalReplay portfolio={portfolio}/></>}
    {portfolio.holdings.length>1 && <CorrelationPanel portfolio={portfolio}/>}
    {portfolio.holdings.length ? <Results portfolio={portfolio}/> :
      <p className="pr-box">现金占总资产 100%。当前没有可穿透的证券持仓。</p>}
  </>
}

export default function PortfolioRisk() {
  const [params,setParams] = useSearchParams()
  const source = params.get('source')
  const mode = source==='plan'||source==='example'||source==='cross'?source:'ledger'
  const select = (value:Mode)=>setParams(value==='ledger'?{}:{source:value})
  return <Page className="pr-page">
    <header>
      <h1>组合底层风险</h1>
      <p>合并个股与 ETF 中的同一家公司，查看行业集中度和重复持有。占比以含现金的总资产为分母。</p>
    </header>
    <div className="pr-sources">
      <div className="pr-switch" role="group" aria-label="组合来源">
        {(Object.keys(modes) as Mode[]).map(k=><button key={k} aria-pressed={mode===k} onClick={()=>select(k)}>{modes[k]}</button>)}
      </div>
      <small>只读本机持仓 · 隐藏金额 · 各来源分开计算</small>
    </div>
    <SourceView key={mode} mode={mode} example={()=>select('example')}/>
  </Page>
}
