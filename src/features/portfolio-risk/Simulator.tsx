import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { localDay } from '../../utils/date'
import { getPlanRepository } from '../investment-plan/repository'
import { buildReviewSimulation, reviewContextProblem, startHandoff } from './reviewHandoff'
import { RotateCcw, SlidersHorizontal } from 'lucide-react'
import { loadDataJson } from '../../utils/dataJson'
import { assess, type Limits } from './healthModel'
import { compareHistory, idOf, normalizeSymbol, simulate, type Trade } from './rebalance'
import { pct, summarizeRisk, type RiskSummary } from './summary'
import type { Catalog, Holding, Portfolio } from './types'

const points=(v:number)=>Math.abs(v)<1e-10?'持平':(v<0?'−':'+')+pct(Math.abs(v)).replace('%','')
const rate=(v:number|null)=>v===null?'—':(v<0?'−':'')+pct(Math.abs(v))
function Metric({name,a,b,neutral=false}:{name:string;a:number|null;b:number|null;neutral?:boolean}) {
  const delta=a===null || b===null?null:b-a
  const worse=b!==null && a!==null && Math.abs(b)>Math.abs(a)
  return <div><span>{name}</span><span>{rate(a)}</span><b>{rate(b)}</b>
    <b data-flag={neutral || delta===null || Math.abs(delta)<1e-10?'':worse?'red':'green'}>{delta===null?'—':points(delta)}</b></div>
}

export function Simulator({base,catalog,data,limits,check,detailed,partialData}:{detailed:boolean;partialData:boolean;base:Portfolio;catalog:Catalog;data:RiskSummary;limits:Limits;check:()=>void}) {
  const navigate = useNavigate()
  const [edits,edit]=useState<Trade[]>([])
  const [focus,track]=useState('')
  const [code,setCode]=useState('')
  const [currency,setCurrency]=useState<Holding['currency']>('USD')
  const [error,setError]=useState('')
  const [prices,setPrices]=useState<unknown>()
  const [attempt,retry]=useState(0)
  useEffect(()=>{
    const c=new AbortController()
    loadDataJson('portfolio-correlation.json',{signal:c.signal,timeoutMs:15000,fresh:attempt>0})
      .then(v=>{if(!c.signal.aborted)setPrices(v??null)})
      .catch(()=>{if(!c.signal.aborted)setPrices(null)})
    return ()=>c.abort()
  },[attempt])
  const rows=[...base.holdings,...edits.filter(t=>!base.holdings.some(h=>idOf(h)===idOf(t))).map(t=>({...t,value:0n}))]
  function change(h:Holding,target:string) {
    const rest=edits.filter(t=>idOf(t)!==idOf(h))
    edit(target==='' && h.value ? rest : [...rest,{symbol:h.symbol,currency:h.currency,target}])
  }
  function add() {
    const symbol=normalizeSymbol(code,currency)
    if (!symbol) return setError('请按市场填写有效证券代码。')
    if (rows.some(r=>r.currency===currency && normalizeSymbol(r.symbol,currency)===symbol)) return setError('该证券已在列表中，请直接修改目标占比。')
    edit([...edits,{symbol,currency,target:'0'}])
    setCode('')
    setError('')
  }
  const result=useMemo(()=>{
    try {
      const next=simulate(base,edits)
      const after=summarizeRisk(next,catalog)
      return {next,after}
    } catch(e) {return {error:e instanceof Error?e.message:'无法核对模拟持仓。'}}
  },[base,catalog,edits])
  const history=useMemo(()=>{
    if (!prices || !result.next) return null
    try {return compareHistory(base,result.next,prices)} catch {return null}
  },[base,result,prices])
  const before=assess(data,limits)
  const after=result.after
  const next=after && assess(after,limits)
  const tracked = [
    ...data.sectors.map(s=>({id:'sector:'+s.name,label:'行业 · '+s.name,weight:s.weight})),
    ...data.companies.map(c=>({id:'company:'+c.key,label:'公司 · '+c.name+' · '+c.symbol,weight:c.weight})),
  ]
  const doc = getPlanRepository().getSnapshot().document
  const reason = reviewContextProblem(base.planRef, base.asOf, doc, localDay())
  function carryToReview() {
    if (!after) return
    try {
      const proposal = buildReviewSimulation(base, edits, data, after, limits, detailed ? 'full' : 'summary', partialData)
      const ticket = startHandoff(base.planRef, proposal, getPlanRepository().getSnapshot().document, localDay())
      navigate('/invest/my-plan?view=local&simulation=' + ticket)
    } catch (err) {
      setError(err instanceof Error ? err.message : '模拟方案暂时无法带入。')
    }
  }
  const selected=tracked.find(t=>t.id===focus)
  const selectedAfter = selected && after && (focus.startsWith('sector:')
    ? after.sectors.find(s=>'sector:'+s.name===focus)?.weight
    : after.companies.find(c=>'company:'+c.key===focus)?.weight)
  return <section className="pr-box pw-sim" aria-label="模拟调仓">
    <div className="pr-meta"><h2><SlidersHorizontal size={19}/>模拟调仓</h2>
      <button className="pw-reset" onClick={()=>{edit([]);setCode('');setError('');track('')}}><RotateCcw size={15}/>重置模拟</button></div>
    <p className="pr-shared">仅作假设，切换来源或离开页面后清空。总资产不变，差额由现金收付。固定汇率，忽略税费和交易单位。可将拟议比例带到本机计划确认，实际选择由本人记录。</p>
    <div className="pw-grid">
      <div className="pw-editor">
        <div className="pw-holding"><b>持仓</b><b>当前</b><b>目标 %</b><b>操作</b></div>
        {rows.map(h=>{
          const current=Number(h.value)/Number(base.total)
          const trade=edits.find(t=>idOf(t)===idOf(h))
          return <div className="pw-holding" key={idOf(h)}>
            <span>{h.symbol}<small>{h.currency}</small></span><span>{pct(current)}</span>
            <input inputMode="decimal" aria-label={idOf(h)+' 目标占比'} value={trade?.target??''} placeholder="不变" onChange={e=>change(h,e.target.value)}/>
            {h.value>0n?<button onClick={()=>change(h,trade?'':'0')}>{trade?'还原':'清仓'}</button>:
              <button onClick={()=>edit(edits.filter(t=>idOf(t)!==idOf(h)))}>移除</button>}
          </div>
        })}
        <form className="pw-add" onSubmit={e=>{e.preventDefault();add()}}>
          <select aria-label="新增证券市场" value={currency} onChange={e=>setCurrency(e.target.value as Holding['currency'])}>
            <option value="USD">美股</option><option value="CNY">A 股</option><option value="HKD">港股</option>
          </select>
          <input placeholder="证券代码" aria-label="新增证券代码" value={code} onChange={e=>setCode(e.target.value)}/>
          <button className="pw-go">添加</button>
        </form>
        {error && <p role="alert">{error}</p>}
        <small>填入调整后的总资产占比。留空保持原值，填 0 模拟全部卖出。</small>
      </div>
      <div aria-live="polite">
        {!after || !next?<p role="alert">{result.error}</p>:<>
          <div className="pr-meta"><b>模拟后 · {next.state}</b><button onClick={check}>查看体检规则</button></div>
          <label className="pw-track">固定比较对象
            <select value={selected?.id??''} onChange={e=>track(e.target.value)}>
              <option value="">选择当前组合中的行业或公司</option>
              {tracked.map(t=><option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
          </label>
          <div className="pw-compare">
            <div><span>指标</span><span>当前</span><span>模拟后</span><span>变化¹</span></div>
            {selected && <Metric name="所选对象" a={selected.weight} b={selectedAfter??(after.unknown+(focus.startsWith('sector:')?after.unclassified:0)>1e-10?null:0)}/>}
            <Metric name="最大公司" a={data.companies[0]?.weight??(data.cash===1?0:null)} b={after.companies[0]?.weight??(after.cash===1?0:null)}/>
            <Metric name="最大行业" a={data.sectors[0]?.weight??(data.cash===1?0:null)} b={after.sectors[0]?.weight??(after.cash===1?0:null)}/>
            <Metric name="现金比例" a={data.cash} b={after.cash} neutral/>
            <Metric name="未穿透" a={data.unknown} b={after.unknown}/>
            <Metric name="最大回撤" a={history?.before??null} b={history?.after??null}/>
          </div>
          <small>¹ 变化单位为百分点，按原始精度计算。最大公司和行业按两边各自排名计算。</small>
          <p className="pw-note">最大公司　{data.companies[0]?.name??'—'} → {after.companies[0]?.name??'—'}<br/>最大行业　{data.sectors[0]?.name??'—'} → {after.sectors[0]?.name??'—'}</p>
          {before.configured && <p>已知超限 {before.over.length} → {next.over.length} 项{next.over.length>0 && ' · '+next.over.map(r=>r.name).join('、')}</p>}
          {(data.unknown+after.unknown+data.unclassified+after.unclassified)>1e-10 &&
            <p className="pw-note" data-flag="amber">覆盖不全，不能仅凭已知集中度下降判断风险降低。模拟后行业未分类 {pct(after.unclassified)}，未完全穿透的持仓包括 {after.coverage.filter(c=>c.weight-c.covered>1e-10).map(c=>c.symbol).join('、')||'无'}。</p>}
          <small>{prices===undefined?'正在核对近一年共同日线…':history?'回撤按相同交易日买入持有模拟，区间 '+history.first+' 至 '+history.last+'，不代表实际业绩。':
            '近一年共同日线缺失、不足或过旧，暂不比较回撤。'} {prices===null && <button onClick={()=>{setPrices(undefined);retry(n=>n+1)}}>重试行情</button>}</small>
        </>}
      </div>
    </div>
    <div className="pr-actions">
      <button type="button" className="pw-go" disabled={!!reason || !after || !edits.length} onClick={carryToReview}>带到本次检查</button>
      {reason && <small>{reason} <Link to="/invest/my-plan?view=local">{doc ? '查看本机计划' : '建立本机计划'}</Link></small>}
    </div>
  </section>
}
