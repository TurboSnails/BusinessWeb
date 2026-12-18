import { useEffect, useMemo, useState } from 'react'
import { ChartNoAxesColumn, ChevronDown } from 'lucide-react'
import { loadDataJson } from '../../utils/dataJson'
import { DrawdownParts, VolatilityParts } from './ContributionBreakdown'
import { contributionModel } from './contributionModel'
import { pct } from './summary'
import type { Portfolio } from './types'

function ContributionBody({portfolio}:{portfolio:Portfolio}) {
  const [days,setDays] = useState(365)
  const [fx,setFx] = useState(!portfolio.holdings.length)
  const [loss,setLoss] = useState(false)
  const [attempt,setAttempt] = useState(0)
  const [payload,setPayload] = useState<unknown>()
  useEffect(()=>{
    const abort = new AbortController()
    loadDataJson('portfolio-correlation.json',{signal:abort.signal,timeoutMs:15000,fresh:attempt>0})
      .then(data=>{ if (!abort.signal.aborted) setPayload(data??null) })
      .catch(()=>{ if (!abort.signal.aborted) setPayload(null) })
    return ()=>abort.abort()
  },[attempt])
  const model = useMemo(()=>{
    if (!payload) return null
    try { return contributionModel(portfolio,payload,days,fx) }
    catch { return null }
  },[portfolio,payload,days,fx])
  const hasFx = !!portfolio.cashByCurrency?.USD || !!portfolio.cashByCurrency?.HKD || portfolio.holdings.some(h=>h.currency!=='CNY')
  const v = model?.vol
  const history = model?.history
  const dd = history?.drawdown
  const excluded = v?.rows.filter(r=>r.reason && r.own===null) ?? []
  return <>
    <div className="pr-tools">
      <div role="group" aria-label="风险回看区间" className="pr-switch">
        {[90,180,365].map(d=><button key={d} aria-pressed={days===d} onClick={()=>setDays(d)}>近 {d} 天</button>)}
      </div>
      {hasFx && <div role="group" aria-label="风险计价方式" className="pr-switch">
        <button aria-pressed={!fx} onClick={()=>setFx(false)}>固定汇率</button>
        <button aria-pressed={fx} onClick={()=>setFx(true)}>折算人民币</button>
      </div>}
    </div>
    {payload===undefined ? <p role="status">正在读取历史日线…</p> : !model || !v ?
      <p role="alert">行情或汇率读取失败，或分项无法核对。<button onClick={()=>{setPayload(undefined);setAttempt(n=>n+1)}}>重新读取</button></p> : <>
      <div className="pr-kpis">
        <div>估算年化波动<strong>{v.annual===null?'—':pct(v.annual)}</strong></div>
        <div data-tone={dd && dd<0 ? "risk" : undefined}>买入持有最大回撤<strong>{dd==null?'—':(dd<0?'−':'')+pct(Math.abs(dd))}</strong></div>
        <div data-tone={v.unknown>0?"warn":"known"}>日线覆盖总资产<strong>{pct(v.covered)}</strong></div>
        <div>有效收益区间<strong>{v.n} 段</strong></div>
      </div>
      <div className="pr-meta">
        {v.from && <span>波动样本 {v.from} 至 {v.to}</span>}
        <span>不变现金 {pct(v.cash)} · 未覆盖 {pct(v.unknown)}</span>
        {model.stale && <strong>行情距估值日超过 7 天，仅供回看</strong>}
      </div>
      {v.unknown>0 && <p className="pr-alert">仅估算已覆盖持仓的贡献。缺数据的部分按不变处理，未放大其他持仓权重，实际风险可能不同。</p>}
      {v.annual===null ? <p role="status">{!fx && !portfolio.holdings.length ? '现金在固定汇率下保持不变。切换到折算人民币可看外币风险。' :
        '至少需要 30 段有效的共同收益，暂不估算。可尝试拉长区间或检查持仓代码。'}</p> : <>
        <div className="pr-switch" role="group" aria-label="贡献分解">
          <button aria-pressed={!loss} onClick={()=>setLoss(false)}>波动贡献</button>
          <button aria-pressed={loss} onClick={()=>setLoss(true)}>回撤贡献</button>
        </div>
        {!loss ? <VolatilityParts vol={v}/> : history?.drawdownDetail ? <DrawdownParts result={history}/> :
          <p>{dd===0?'共同观测日内没有回撤。':'共同观测日间隔超过 21 天，暂不估算回撤。'}</p>}
      </>}
      {excluded.length>0 && <ul className="pr-rc-excluded">{excluded.map(r=>
        <li key={r.key}>{r.key} · {pct(r.weight)}<small>{r.reason}</small></li>)}</ul>}
      {v.skipped>0 && <small>波动计算跳过了 {v.skipped} 段超过 7 天的间隔。买入持有回放保留期间涨跌。</small>}
      {model.fallback.length>0 && <small>{model.fallback.join('、')} 的复权收益与站内存档有差异，使用存档日线。</small>}
      <small>{fx?'按欧洲央行当日或向前最多 5 天的参考汇率折算，人民币证券不重复换汇。'+(portfolio.cashByCurrency?'外币现金单独计入。':'现金未分币种，按人民币不变。'):'仅计证券原币涨跌，现金不变。'}按所持证券拆解，ETF 按基金自身价格计算，另购的个股独立列出。分项四舍五入后可能有尾差。</small>
      <details><summary>如何理解风险贡献</summary>
        <p>用估值日权重模拟历史表现，包含现金。每段按相同权重计算组合收益。单项波动贡献等于权重乘以该项与组合的收益协方差，再除以组合波动率，协方差按 365.25 除以有效间隔的平均天数年化，波动率用该倍数的平方根年化。</p>
        <p>回撤从首个共同收盘日按估值日权重买入并持有，期间不调仓，仅看共同观测日，可能漏掉其他日期的低点。两种结果仅用于分析当前持仓结构，不代表实际盈亏或未来损失。</p>
      </details>
    </>}
  </>
}

export function RiskContribution({portfolio,embedded=false}:{portfolio:Portfolio;embedded?:boolean}) {
  const [open,setOpen] = useState(false)
  return <section className="pr-box pr-history pr-rc">
    <h2>{embedded ? <>风险贡献度<small>用估值日权重回看历史</small></> : <button aria-expanded={open} onClick={()=>setOpen(!open)}>
      <ChartNoAxesColumn size={19} aria-hidden="true"/>风险贡献度
      <small>{open?'收起':'波动与回撤'}</small><ChevronDown size={18} aria-hidden="true"/>
    </button>}</h2>
    {(embedded || open) && <ContributionBody portfolio={portfolio}/>}
  </section>
}
