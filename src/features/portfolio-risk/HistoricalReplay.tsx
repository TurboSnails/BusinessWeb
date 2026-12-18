import { useEffect, useId, useMemo, useState } from 'react'
import { loadDataJson } from '../../utils/dataJson'
import { DrawdownParts } from './ContributionBreakdown'
import { seriesFor } from './priceSeries'
import { replayFx } from './replayFx'
import { replay, type Series, type ReplayResult } from './replay'
import { pct } from './summary'
import type { Portfolio } from './types'
import windows from './windows.json'

type EventWindow = typeof windows[number]
type Bundle = EventWindow & { prices:Record<string,Series>;fx?:Parameters<typeof replayFx>[4] }
const signed = (v:number) => Math.abs(v)<1e-10 ? '0.00%' : (v<0?'−':'+')+pct(Math.abs(v))

function Path({path}:{path:ReplayResult['path']}) {
  const line = useId()
  const [index,setIndex] = useState(path.length-1)
  const i = Math.min(index,path.length-1)
  const changes = path.map(p=>p.change)
  const lo = Math.min(0,...changes), hi = Math.max(0,...changes)
  const x = (j:number) => 1000*j/(path.length-1)
  const y = (v:number) => hi===lo ? 65 : 8+114*(hi-v)/(hi-lo)
  return <div className="pr-curve">
    <div className="pr-meta"><b>累计变化</b><output data-tone={path[i].change<0?"risk":"known"}>{path[i].day}　{signed(path[i].change)}</output></div>
    <svg viewBox="0 0 1000 130" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id={line} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="0" y2="130">
          <stop offset={y(0)/130} stopColor="var(--accent)"/>
          <stop offset={y(0)/130} stopColor="var(--pr-red)"/>
        </linearGradient>
      </defs>
      <line x1="0" x2="1000" y1={y(0)} y2={y(0)} stroke="currentColor" strokeDasharray="4 5" opacity=".45"/>
      <polyline fill="none" points={changes.map((v,k)=>x(k)+','+y(v)).join(' ')} stroke={'url(#'+line+')'} strokeWidth="2.5" vectorEffect="non-scaling-stroke"/>
      <line x1={x(i)} x2={x(i)} y1="0" y2="130" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke"/>
    </svg>
    <input aria-label="回放观测日" aria-valuetext={path[i].day+' '+signed(path[i].change)} type="range" min="0" max={path.length-1} value={i} onChange={e=>setIndex(Number(e.target.value))}/>
    <div className="pr-meta"><small>{path[0].day}</small><small>{path.at(-1)?.day}</small></div>
    <div className="pr-meta pr-observe">
      <small>高于期初为绿色，低于期初为红色。</small>
      <button type="button" onClick={()=>setIndex(changes.indexOf(Math.min(...changes)))}>定位区间最低点</button>
      <button type="button" onClick={()=>setIndex(path.length-1)}>回到期末</button>
    </div>
  </div>
}

function calculate(portfolio:Portfolio, event:EventWindow, raw:unknown) {
  const data = raw as Bundle
  if (data?.id!==event.id || data.start!==event.start || data.end!==event.end || !data.prices || typeof data.prices!=='object' || Array.isArray(data.prices)) return null
  const series = seriesFor(portfolio,data.prices)
  try {
    const fixed=replay(portfolio,series,event.start,event.end)
    let converted:ReplayResult|undefined
    if (data.fx) {
      try { converted=replayFx(portfolio,series,event.start,event.end,data.fx) }
      catch { /* 不能用原币结果代替换汇结果 */ }
    }
    return {fixed,converted,weekly:[...series.values()].some(s=>s.weekly)}
  } catch { return null }
}

function ReplayWindow({portfolio,event,withFx}:{portfolio:Portfolio;event:EventWindow;withFx:boolean}) {
  const [attempt,setAttempt] = useState(0)
  const [payload,setPayload] = useState<unknown>()
  useEffect(()=>{
    const abort = new AbortController()
    loadDataJson('portfolio-replay-'+event.id+'.json',{signal:abort.signal,fresh:attempt>0,timeoutMs:15000})
      .then(value=>{ if (!abort.signal.aborted) setPayload(value??null) })
      .catch(()=>{ if (!abort.signal.aborted) setPayload(null) })
    return ()=>abort.abort()
  },[attempt,event])
  const model = useMemo(()=>calculate(portfolio,event,payload),[portfolio,event,payload])
  if (payload===undefined) return <p role="status">正在读取区间行情…</p>
  if (!model) return <p role="alert">历史行情读取失败或数据无法对齐。<button onClick={()=>{setPayload(undefined);setAttempt(n=>n+1)}}>重新读取</button></p>
  const {fixed,converted,weekly} = model
  const r=withFx?converted:fixed
  if (!r) return <p role="alert">区间汇率暂不可用。可切换至固定汇率查看原币表现。</p>
  const same=Math.abs(fixed.unknown-r.unknown)<1e-9
  const baseline=fixed.impact ?? 0
  return <>
    {r.impact!==null ? <>
      <div className="pr-kpis">
        <div data-tone={r.impact<0?"risk":"known"}>期末对总资产影响<strong>{signed(r.impact)}</strong></div>
        <div data-tone={r.drawdown && r.drawdown<0?"risk":undefined}>共同观测日最大回撤<strong>{r.drawdown===null?'—':signed(r.drawdown)}</strong></div>
        <div data-tone="known">有历史行情<strong>{pct(r.covered)}</strong></div>
        <div data-tone={r.unknown>1e-10?"warn":undefined}>缺少行情<strong>{pct(r.unknown)}</strong></div>
      </div>
      {withFx && <div className="pr-parts">
        {same ? <div><span>固定汇率 {signed(baseline)}　计入汇率 {signed(r.impact)}</span>
          <b>汇率影响 {signed(r.impact-baseline).replace('%',' 个百分点')}</b></div>
          : <p>部分持仓缺少汇率，两种口径覆盖不同，暂不比较差额。</p>}
        <small>差额包含价格与汇率共同变动的影响。外币现金单列，人民币计价的跨境 ETF 沿用自身行情。</small>
      </div>}
      <p className="pr-note">{r.drawdown===null?'共同观测日过疏，仅比较起点和终点，不估算回撤':(weekly?'含周线，可能遗漏周内低点':'使用日线')+' · '+r.path.length+' 个共同观测日'} · {withFx?'按人民币不变的现金':'现金'} {pct(r.cash)}。{r.unknown>1e-10?'缺行情部分按不变处理，结果只反映已覆盖持仓的贡献。':''}</p>
      {r.path.length>1 && <Path key={String(withFx)} path={r.path}/>}
      {r.drawdownDetail && <details><summary>查看最大回撤贡献</summary><DrawdownParts result={r}/></details>}
    </> : <p role="status">{!withFx && !portfolio.holdings.length ? '固定汇率下现金价值不变，切换到历史汇率可查看外币现金的影响。' : '没有持仓具备这段区间的完整行情，暂不计算涨跌或回撤。'}</p>}
    <div className="pr-contributors">
      <div><b>期初持仓</b><b>{withFx?'人民币涨跌':'区间涨跌'}</b><b>对总资产影响</b></div>
      {r.rows.map(row=><div key={row.currency+':'+row.symbol}>
        <span>{row.symbol}<small>{row.currency} · {pct(row.weight)}</small></span>
        <span>{row.change===null?'缺行情':signed(row.change)}</span>
        <b data-tone={row.impact===null?"warn":row.impact<0?"risk":"known"}>{row.impact===null?'—':signed(row.impact)}</b>
      </div>)}
    </div>
    <small>按所持证券自身的复权价格计算。美股、港股与 A 股采用站内组合及 Yahoo Finance 存档日线，部分美股 ETF 只有周线。境内 ETF 采用站内比例复权日线。跨市场同公司、指数及其他基金均不代替缺失行情。曲线按共同观测日等距展示。</small>
  </>
}

export function HistoricalReplay({portfolio}:{portfolio:Portfolio}) {
  const [id,setId] = useState('')
  const [withFx,setWithFx] = useState(portfolio.holdings.length===0)
  const available = windows.filter(w=>w.end<=portfolio.asOf)
  const event = available.find(w=>w.id===id) ?? available[0]
  return <section className="pr-box pr-history">
    <h2>历史压力回放<small>按当前权重模拟</small></h2>
    {event ? <>
      <p>假设以估值日权重在区间起点买入并持有，期间不调仓，不计交易费用。结果不代表你的历史实绩。</p>
      <div className="pr-meta"><label>历史区间　<select value={event.id} onChange={e=>setId(e.target.value)}>
        {available.map(w=><option key={w.id} value={w.id}>{w.title}</option>)}
      </select></label><small>{event.start} 至 {event.end}</small></div>
      <div className="pr-switch" role="group" aria-label="回放汇率">
        <button aria-pressed={!withFx} onClick={()=>setWithFx(false)}>固定汇率</button>
        <button aria-pressed={withFx} onClick={()=>setWithFx(true)}>计入历史汇率</button>
      </div>
      {withFx ? <small>按<a href="https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html" target="_blank" rel="noopener noreferrer">欧洲央行参考汇率 ↗</a>折算为人民币。美元、港元采用当日或向前最多 5 个自然日的数据。{portfolio.cashByCurrency?'账本中的外币现金也随汇率变化。':'现金未分币种，按人民币不变。'}</small> :
        <small>各证券仅计原币涨跌，所有现金保持不变。</small>}
      <ReplayWindow key={event.id} portfolio={portfolio} event={event} withFx={withFx}/>
    </> : <p>当前估值日前没有可回放的完整区间。</p>}
  </section>
}
