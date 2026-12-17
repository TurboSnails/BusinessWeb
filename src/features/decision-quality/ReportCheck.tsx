import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { localDay } from '../../utils/date'
import { venueOf } from '../candidates/markets'
import { CHECK_LABEL, CURRENCIES, evidenceText, factText, targetLabel, validGoal, validPeriod } from './reportRules'
import { METRICS, OPS, WINDOWS, isPercent, metricsFor, type Fact, type Target, type Metric, type WindowKind } from './reportTypes'
import type { Verification } from './useReports'
import type { Row } from './model'
import type { Subject } from './types'

export function TargetEditor({subject,onSave,onCancel}:{
  subject:Subject; onSave:(value:Target)=>void; onCancel:()=>void
}) {
  const [window,setWindow] = useState<WindowKind>('annual')
  const [metric,setMetric] = useState<Metric>('revenueGrowth')
  const [period,setPeriod] = useState('')
  const [op,setOp] = useState<Target['op']>('ge')
  const [threshold,setThreshold] = useState('')
  const [currency,setCurrency] = useState({us:'USD',cn:'CNY',hk:'HKD'}[venueOf(subject.market)])
  const [error,setError] = useState('')
  const unit = isPercent(metric)?'%':metric==='eps'?currency:'亿'+currency
  const hint = window==='annual'?'财年标签，例如 2027':window==='ttm'?'报告期末，例如 2027-03-31':'财季或期末，例如 FY2027Q3 或 2027-09-30'

  function submit(e:FormEvent) {
    e.preventDefault()
    const value: Target = {subject,createdAt:new Date().toISOString(),window,period:period.trim().toUpperCase(),metric,op,threshold:Number(threshold),unit}
    if (!validPeriod(window,value.period)) return setError('请填写正确的'+hint)
    if (!/^-?(?:\d+|\d*\.\d{1,8})$/.test(threshold.trim()) || !validGoal(value)) return setError('请填写有效门槛，最多 8 位小数，绝对值不超过 100 亿。')
    setError('')
    onSave(value)
  }

  return <form className="dq-goal" onSubmit={submit} noValidate>
    <p>填写支持原判断所需的条件。保存后按当前时间记录，已知结果只供回看。</p>
    <div className="dq-filters">
      <label>财报口径<select value={window} onChange={e=>{
        const w=e.target.value as WindowKind
        setWindow(w);setPeriod('');setMetric(metricsFor(w)[0]);setThreshold('');setError('')
      }}>
        {Object.entries(WINDOWS).map(([k,v])=><option key={k} value={k}>{v}</option>)}
      </select></label>
      <label>核对指标<select value={metric} onChange={e=>{setMetric(e.target.value as Metric);setThreshold('')}}>
        {metricsFor(window).map(k=><option key={k} value={k}>{METRICS[k]}</option>)}
      </select></label>
      <label>目标财期<input type={window==='ttm'?'date':'text'} placeholder={hint.split('例如 ')[1]} value={period} onChange={e=>setPeriod(e.target.value)} maxLength={10}/></label>
    </div>
    <small>{hint}。请使用公司的财年口径。</small>
    <div className="dq-filters">
      <label>比较方式<select value={op} onChange={e=>setOp(e.target.value as Target['op'])}>
        {Object.entries(OPS).map(([key,value])=><option key={key} value={key}>{value}</option>)}
      </select></label>
      <label>目标值（{unit}）<input type="text" inputMode="text" value={threshold} onChange={e=>setThreshold(e.target.value)} placeholder={isPercent(metric)?'10 表示 10%':'可输入负数或 0'}/></label>
      {!isPercent(metric) && <label>金额币种<select value={currency} onChange={e=>setCurrency(e.target.value)}>
        {CURRENCIES.map(c=><option key={c}>{c}</option>)}
      </select></label>}
    </div>
    <p className="dq-note">{window==='event'?'A 股披露值可能为年初至今累计。EPS 按来源所列口径比较，请核对币种、调整项及每股单位。':'金额按上市地报价币种计。同比只用相邻两年且上年为正的数值。'} 同一财期的同一指标只能设置一次。</p>
    {error && <p role="alert">{error}</p>}
    <div className="dq-actions"><button type="button" className="tool-btn" onClick={onCancel}>取消</button><button type="submit" className="tool-btn tool-btn--primary">保存财报目标</button></div>
  </form>
}

function Source({fact:f}:{fact:Fact}) {
  return <p className="dq-note">
    {f.end && f.end!==f.period && '期末 '+f.end+' · '}{f.disclosed && '披露 '+f.disclosed+' · '}数据截至 {f.asOf} · {' '}
    {/^https:\/\//i.test(f.source)?<a href={f.source} target="_blank" rel="noreferrer">查看数据来源</a>:f.source}
    {' '}{f.note}
  </p>
}

export function ReportCheck({row,data,loading,demo,add,remove,assess}:{
  row:Row; data:Verification; loading:boolean; demo:boolean; add:()=>void
  remove:(target:Target)=>void; assess:(text:string)=>void
}) {
  const {subject} = row
  return <section className="dq-report">
    <div className="dq-line"><h4>财报验证</h4><button className="tool-btn" onClick={add}>设定财报目标</button></div>
    {data.results.map(({target,check,original},i)=><div key={i} className="dq-check">
      <div className="dq-line">
        <b>{targetLabel(target)}</b>
        <strong className={'dq-state dq-state--'+check.state}>{loading?'核对中':CHECK_LABEL[check.state]}</strong>
      </div>
      <p className="dq-note">{original?'原决策中的条件':'补充目标'} · {localDay(new Date(target.createdAt))} 设定{!loading && ' · '+check.reason}</p>
      {check.fact && <>
        <p>实际值　{factText(check.fact,target.threshold)}</p>
        <Source fact={check.fact}/>
      </>}
      <div className="dq-actions">
        {check.fact && <button className="tool-btn" onClick={()=>assess(evidenceText(target,check))}>带入评估依据</button>}
        {!original && <button className="tool-btn" onClick={()=>remove(target)}>移除目标</button>}
      </div>
    </div>)}
    {!data.results.length && <p className="dq-note">{loading?'正在匹配财报…':data.facts.length?'已匹配财报。设定指标和门槛后可自动核对。':'暂无可匹配的实际值，可以先设定目标。'}</p>}
    {!!(data.facts.length || data.warnings.length) && <details>
      <summary>查看匹配数据与口径（{data.facts.length}）</summary>
      {data.warnings.map((w,i)=><p className="dq-note" key={i}>{w}</p>)}
      {data.facts.map((f,i)=><div className="dq-fact" key={i}>
        <b>{factText(f)}</b>
        <Source fact={f}/>
      </div>)}
    </details>}
    {!demo && <Link className="dq-note" to={'/research-notes/'+subject.market+'/'+encodeURIComponent(subject.code)}>查公司财务历史与原始资料</Link>}
  </section>
}
