import React, { useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { usePageSeo } from '../components/RouteSeo'
import { CompanyResearch, RESEARCH_BY_ID, researchPercent, type ResearchSource } from '../data/futureTrendsResearch'

import { presentation, priorityNames, displayText, priceLabel } from '../data/futureTrendsPresentation'
import '../styles/future-trends.css'
import { Page } from '../components/ui'
import { researchSources, type SourceRecord } from '../features/future-trends/researchSources'
import ReportToc, { type TocGroup } from '../features/invest-depth/ReportToc'

/** 目录按读者要问的问题分组：先看结论，再核业务证据，最后找风险与反证；编号对应 titles / section-N */
const TOC_GROUPS: TocGroup[] = [
  { name: '结论', items: [{ id: 'ft-conclusion', label: '研究结论' }, { id: 'section-8', label: '估值与胜率' }, { id: 'section-9', label: '价格纪律' }] },
  { name: '业务证据', items: [{ id: 'section-1', label: '业务' }, { id: 'section-2', label: '业务分布与驱动' }, { id: 'section-7', label: '护城河' }, { id: 'section-6', label: '财务' }, { id: 'section-3', label: '优势与缺点' }, { id: 'section-4', label: '行业与周期' }] },
  { name: '风险反证', items: [{ id: 'section-10', label: '风险与证伪' }, { id: 'section-11', label: '多空交锋' }, { id: 'section-12', label: '口径陷阱' }, { id: 'section-13', label: '验证日历' }] },
  { name: '来源', items: [{ id: 'section-14', label: '来源与说明' }, { id: 'section-0', label: '研究信息' }] },
]

const titles = ['研究信息', '公司与赚钱机制', '业务分布与驱动', '优势与缺点', '行业与周期', '综合结论卡', '关键指标及日期', '增长与护城河', '三情景、盈亏比与胜率', '价格与研究纪律', '风险与量化证伪', '多视角与多空交锋', '口径陷阱与缺失证据', '验证日历', '研究说明与来源']
function List({ items }: { items: string[] }): JSX.Element { return <ul>{items.map((x, i) => <li key={i}>{displayText(x)}</li>)}</ul> }

function ResearchSection({ index, children }: { index: number; children: React.ReactNode }): JSX.Element {
  const supplementary = [0, 3, 4, 11, 12].includes(index)
  return <section id={`section-${index}`} className="ft-section">{supplementary
    ? <details><summary>{titles[index]}</summary>{children}</details>
    : <><h2>{titles[index]}</h2>{children}</>}</section>
}

declare const __RESEARCH_QUOTE_FILES__: string[]
const quoteFiles = new Set(__RESEARCH_QUOTE_FILES__)
function SourceItem({ source }: { source: SourceRecord }): JSX.Element {
  return <li>{source.href ? <a href={source.href} target="_blank" rel="noopener noreferrer">{source.label}</a> : source.label}
    {source.date && !source.href && '（站内文件未保留）'} — {source.status}</li>
}

function ResearchSources({ sources }: { sources: ResearchSource[] }): JSX.Element {
  const { research, latest, history } = researchSources(sources, url => quoteFiles.has(url), import.meta.env.BASE_URL)
  return <>
    {research.length > 0 && <><h3>研究依据与原始披露</h3><ul>{research.map((s, i) => <SourceItem key={i} source={s} />)}</ul></>}
    {(latest || history.length > 0) && <><h3>行情核验记录</h3>
      {latest && <ul><SourceItem source={latest} /></ul>}
      {history.length > 0 && <details><summary>历史行情记录（{history.length}）</summary><ul>{history.map((s, i) => <SourceItem key={i} source={s} />)}</ul></details>}
    </>}
  </>
}

export default function FutureTrendCompany(): JSX.Element {
  const location = useLocation()
  const back = typeof location.state?.from === 'string' && /^\/(future-trends|candidates)(\?|$)/.test(location.state.from) ? location.state.from : '/candidates?tab=research'
  const { id = '' } = useParams()
  const summary = RESEARCH_BY_ID.get(id)
  usePageSeo(summary ? `${summary.name}（${summary.code}）｜主题研究` : undefined, summary?.headline)
  const [report, setReport] = useState<CompanyResearch | null>(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setReport(null); setError('')
    if (!summary) return () => controller.abort()
    fetch(`${import.meta.env.BASE_URL}research/future-trends-2026-10-09/companies/${encodeURIComponent(id)}.json`, { signal: controller.signal })
      .then(r => { if (!r.ok) throw new Error('报告读取失败'); return r.json() as Promise<CompanyResearch> })
      .then(setReport).catch(e => { if (e.name !== 'AbortError') setError('报告暂时无法读取，请刷新重试。') })
    return () => controller.abort()
  }, [id, summary, attempt])
  if (!summary) return <Page><h1>未找到公司研究页</h1><Link to="/future-trends">返回主题研究</Link></Page>
  const p = presentation(summary)
  const d = report
  const money = (v: number | null) => priceLabel(v, summary.currency)
  const percent = (v: number | null) => displayText(researchPercent(v))
  return <Page className="ft ft-reader">
    <nav aria-label="返回研究列表" className="ui-cluster ft-reader-nav"><Link to={back}>← 返回列表</Link><Link to="/future-trends?tab=core">核心研究</Link><Link to="/future-trends?tab=ai">产业目录</Link></nav>
    <header className="ft-reader-hero"><h1>{summary.name} <small>{summary.code} · {p.industry}</small></h1>
      <span className={`ft-badge ft-badge--${p.priority}`}>{priorityNames[p.priority]}</span>
      <p><strong>原研究理由</strong>　{displayText(p.reason)}</p><p className="ft-wait"><strong>原研究跟踪条件</strong>　{displayText(p.watch)}</p>
      <div className="ft-reader-stats"><div><small>报价 · {displayText(summary.priceDate)}</small><strong>{money(summary.price)}</strong></div><div><small>2:1 情景条件价</small><strong>{money(summary.threshold)}</strong></div><div><small>按该报价计算的情景盈亏比</small><strong>{summary.ratio === null ? '暂不适用' : `${summary.ratio.toFixed(2)} : 1`}</strong></div></div>
      <details id="ft-conclusion" className="ft-method"><summary>研究结论与完成程度</summary><p>{displayText(summary.headline)}</p><p>{summary.rating} · 证据确定性：{summary.certainty}</p><p>{summary.valuationStatus}</p></details>
      <p className="ft-method">研究日期 {summary.asOf} · {summary.depth}。情景价格与概率沿用原研究假设。报价变化会改变盈亏比，实际胜率尚未校准。</p>
      <ReportToc groups={TOC_GROUPS} watch={d ? 'ready' : error ? 'error' : 'loading'} />
    </header>
    {error && <p role="alert">{error} <button className="ft-export" type="button" onClick={() => setAttempt(x => x+1)}>重新加载</button></p>}{!d && !error && <p role="status">正在加载公司分析…</p>}
    {d && [1,2,7,6,8,9,10,13,3,4,11,12,0,14].map(i => <ResearchSection key={i} index={i}>
      {i === 0 && <><p>{displayText(d.period)}</p><p>现价：{displayText(d.priceText)}；时间：{displayText(d.priceDate)}（市场当地时间，不统一称收盘）。</p><p>关联趋势：{d.trends.join('；')}。主要盈利驱动：{displayText(d.primaryTrend)}；共同风险：{displayText(d.riskGroup)}。</p></>}
      {i === 1 && <><p>{displayText(d.profile)}</p><p>{displayText(d.mechanism)}</p></>}
      {i === 2 && <><List items={d.segments} /><h3>决定结果的变量</h3><List items={d.drivers} /><p>目录角色不等于收入占比；未披露分部比例时不填造占比。</p></>}
      {i === 3 && <><h3>优势</h3><List items={d.pros} /><h3>缺点与代价</h3><List items={d.cons} /></>}
      {i === 4 && <List items={d.industry} />}
      {i === 5 && <><p><strong>{displayText(d.rating)}</strong> · 证据确定性：{displayText(d.certainty)}</p><p>{displayText(d.headline)}</p><p>护城河：{displayText(d.moat)}</p><p>最大隐忧：{displayText(d.concern)}</p><p>估值状态：{displayText(d.valuationStatus)}</p><p>核心是优先长期研究名单，当前未认证买入，不等于建议立即配置。</p></>}
      {i === 6 && <><div className="ui-table-wrap"><table className="ui-table ft-reader-table"><tbody>{d.metrics.map(([k, v], j) => <tr key={j}><th>{k}</th><td>{displayText(v)}</td></tr>)}</tbody></table></div><details><summary>旧判断与本次调整</summary><List items={d.prior} /></details></>}
      {i === 7 && <><h3>增长链条</h3><List items={d.growth} /><h3>护城河能否转成现金</h3><List items={d.moatAnalysis} /></>}
      {i === 8 && <><p><strong>{displayText(d.modelNote)}</strong></p><div className="ui-table-wrap"><table className="ui-table ft-reader-table"><thead><tr>{['情景', '盈利与倍数假设', '隐含价格', '相对现价', '主观概率'].map(x => <th key={x}>{x}</th>)}</tr></thead><tbody>{d.scenarios.map(s => <tr key={s.name}><th>{s.name}</th><td>{displayText(s.assumption)}</td><td>{money(s.price)}</td><td>{d.price && s.price ? percent(s.price / d.price - 1) : '待核实'}</td><td>{s.probability === null ? '—' : `${Math.round(s.probability * 100)}%`}</td></tr>)}</tbody></table></div>
        <p>条件盈亏比 R = (Base − P) / (P − Bear)：<strong>{d.ratio === null ? '不适用／缺失' : `${d.ratio.toFixed(4)} : 1`}</strong>。{d.price !== null && d.scenarios[1].price !== null && d.price >= d.scenarios[1].price ? '价格锚点已达到或超过基准价，上行不足，不能报正赔率。' : d.price !== null && d.scenarios[0].price !== null && d.price <= d.scenarios[0].price ? '价格锚点已低于悲观价，分母不成立，须重新检查下行情景。' : '仅在 Bear < P < Base 时有效。'}</p>
        <p>基准上行 {percent(d.up)} · 悲观下行 {percent(d.down === null ? null : -d.down)} · 2:1 条件门槛价 {money(d.threshold)}。</p>
        <p><strong>{displayText(d.winRate)}</strong></p><p>二点模型保本所需胜率：{percent(d.breakEven)}；期望收益：{d.expected === null ? '待核实' : percent(d.expected)}。</p><p>{displayText(d.probabilityNote)}</p>
        <h3>独立估值核对</h3><p>{displayText(d.secondMethod)}</p><h3>敏感性</h3><List items={d.sensitivity} /><p>保留未四舍五入值计算；显示小数不代表估值具有同等预测精度。情景价格不含分红、税费与交易成本。</p></>}
      {i === 9 && <List items={d.discipline} />}
      {i === 10 && <><p>{displayText(d.concern)}</p><List items={d.falsification} /></>}
      {i === 11 && <><p>单模型多视角复核；没有独立专家或子代理参与，不以投票代替证据。</p>{d.debate.map(v => <div key={v.perspective}><h3>{v.perspective} · {v.stance}</h3><p>支持：{displayText(v.evidence)}</p><p>反证：{displayText(v.counter)}</p></div>)}<p><strong>综合裁决：</strong>{displayText(d.verdict)}</p></>}
      {i === 12 && <><h3>口径陷阱</h3><List items={d.pitfalls} /><h3>尚待补充的证据</h3><List items={d.missing} /></>}
      {i === 13 && <List items={d.calendar} />}
      {i === 14 && <><p>条件化研究，不是收益保证或个人交易指令。来源仅支持其明确披露的事实；判断、预测和情景价格由分析者承担。未核实项不作为确定事实。</p><ResearchSources sources={d.sources} /><a href={`${import.meta.env.BASE_URL}research/future-trends-2026-10-09/companies/${id}.json`} download>下载完整公司研究 JSON</a></>}
    </ResearchSection>)}
  </Page>
}
