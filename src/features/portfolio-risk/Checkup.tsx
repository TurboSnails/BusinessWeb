import { useEffect, useState } from 'react'
import { ShieldCheck, ArrowRight } from 'lucide-react'
import { getPlanRepository } from '../investment-plan/repository'
import { assess, isDemo, saveLimits, validPercent, type Limits } from './healthModel'
import { pct, type RiskSummary } from './summary'
import type { Mode } from './sources'

export function Checkup({data,mode,limits,apply,simulate}:{data:RiskSummary;mode:Mode;limits:Limits;apply:(caps:Limits)=>void;simulate:()=>void}) {
  const [company,setCompany]=useState(String(limits.company??''))
  const [sector,setSector]=useState(String(limits.sector??''))
  const [message,setMessage]=useState('')
  useEffect(()=>{
    setCompany(String(limits.company??''))
    setSector(String(limits.sector??''))
  },[limits.company,limits.sector])
  const [all,setAll]=useState(false)
  const [limit,more]=useState(10)
  const plan=isDemo(mode)?null:getPlanRepository().getSnapshot()
  const configured=plan?.mode==='ready'?plan.document?.limits:null
  const reference=configured?.confirmedAt && configured.singleStockCapBps ? configured.singleStockCapBps/100 : null
  const report=assess(data,limits)
  const attention=[...report.over,...report.at,...report.uncertain]
  const list=all?report.rows:attention.length?attention:[...report.rows.filter(r=>r.kind==='公司').slice(0,5),...report.rows.filter(r=>r.kind==='行业').slice(0,5)]
  function submit() {
    if ([company,sector].some(s=>s!=='' && (!validPercent(s) || +s===0))) {
      setMessage('上限应大于 0 且不超过 100，最多两位小数。')
      return
    }
    const caps={company:company?+company:null,sector:sector?+sector:null}
    try {
      saveLimits(mode,caps)
      apply(caps)
      setMessage(isDemo(mode)?'仅本次示例生效。':'已更新本机上限。')
      setAll(false)
      more(10)
    } catch {setMessage('浏览器无法保存，上限未更新。')}
  }
  return <section className="pr-box pw-check" aria-label="组合智能体检">
    <div className="pr-meta"><h2><ShieldCheck size={19}/>组合智能体检</h2>
      <strong className="pw-state" data-flag={report.over.length?'red':report.missing||report.at.length?'amber':report.configured?'green':'blue'}>{report.state}</strong>
    </div>
    <form className="pw-form" onSubmit={e=>{e.preventDefault();submit()}}>
      <label>单家公司上限（%）<input inputMode="decimal" placeholder="未设置" value={company} onChange={e=>{setCompany(e.target.value);setMessage('')}}/></label>
      <label>单一行业上限（%）<input inputMode="decimal" placeholder="未设置" value={sector} onChange={e=>{setSector(e.target.value);setMessage('')}}/></label>
      <button className="pw-go">{isDemo(mode)?'应用示例上限':'保存本机上限'}</button>
    </form>
    <small>按公司合并直接持股、跨市场持股和 ETF 成分。{isDemo(mode)?'上限为虚构示例，不保存。':'账本与计划分别保存，留空提交可取消对应上限。'}
      {reference!==null && <>计划的单只直接持仓上限为 {reference}%，分母可能不同。<button onClick={()=>{setCompany(String(reference));setMessage('请核对并保存后生效。')}}>填入公司上限</button></>}
    </small>
    {message && <p role="status">{message}</p>}
    <div className="pw-stats">
      <span>已识别公司<b>{pct(data.known)}</b></span>
      <span>多处持有<b>{data.repeated.length} 家</b></span>
      <span>未穿透<b>{pct(data.unknown)}</b></span>
      <span>行业未分类<b>{pct(data.unclassified)}</b></span>
    </div>
    {(data.unknown>1e-10 || data.unclassified>1e-10) && <p className="pw-note">持仓资料不全，已知占比可能偏低。若未识别部分集中在同一项、可能导致超限，会标为待核对。请核对穿透明细。</p>}
    <div className="pr-meta"><b>{all?'全部公司与行业':attention.length?'优先核对 · '+attention.length+' 项':'主要公司与行业'}</b>
      <button className="pr-filter" aria-pressed={all} onClick={()=>{setAll(!all);more(10)}}>{all?'返回重点':'查看全部'}</button></div>
    <div>{list.slice(0,limit).map(r=><div className="pw-row" key={r.kind+r.name}>
      <div><b>{r.name}</b><small>{r.kind} · {r.details}</small>
        {r.direct!==null && r.indirect!==null && <small>直接 {pct(r.direct)}　基金 {pct(r.indirect)}</small>}</div>
      <div><b>{pct(r.weight)}</b><small>{r.cap===null?'尚未设限':'上限 '+r.cap+'%'}</small></div>
      <span className="pw-state" data-flag={r.status==='超限'?'red':r.status==='上限内'?'green':r.status==='未设置'?'blue':'amber'}>
        {r.status}{r.status==='超限' && r.gap!==null && ' '+pct(r.gap).replace('%',' 个百分点')}
      </span>
    </div>)}
    {!list.length && <p>{data.cash===1?'当前只有现金。':'暂无可识别的公司或行业。'}</p>}
    </div>
    {list.length>limit && <button className="pr-more" onClick={()=>more(limit+30)}>查看更多</button>}
    <div className="pr-meta"><small>公司和行业可能重叠，超出比例不可累加。</small>
      <button className="pw-go" onClick={simulate}>模拟调整占比 <ArrowRight size={16}/></button></div>
  </section>
}
