import React, { useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { usePageSeo } from '../components/RouteSeo'
import { CompanyResearch, RESEARCH_BY_ID, researchPercent, type ResearchSource } from '../data/futureTrendsResearch'

import { presentation, priorityNames, displayText, percentLabel, priceLabel } from '../data/futureTrendsPresentation'
import '../styles/future-trends.css'
import { Page } from '../components/ui'
import PlainCard from '../components/PlainCard'
import PlainFold from '../components/PlainFold'
import { researchSources, type SourceRecord } from '../features/future-trends/researchSources'
import { companyVerdict, firstSentence, plainResearchText as plain, splitMetrics } from '../features/future-trends/companyPlain'
import { ReviewLink } from '../features/research/ReviewNotes'
import { monthDay } from '../utils/monthDay'
import { findReviewed, useReviewedGates } from '../features/research/reviewedGates'

function List({ items }: { items: string[] }): JSX.Element { return <ul>{items.map((x, i) => <li key={i}>{plain(x)}</li>)}</ul> }

/** 收起块里的一小节；section-N 编号不能改，站内搜索和旧链接都指到这里 */
function Part({ n, title, children }: { n: number; title: string; children: React.ReactNode }): JSX.Element {
  return <section id={`section-${n}`} className="ft-part"><h3>{title}</h3>{children}</section>
}

function MetricList({ rows }: { rows: string[][] }): JSX.Element {
  return <dl className="ft-metrics">{rows.map(([k, v], i) => <div key={i}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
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
  const reviewed = useReviewedGates()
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
  const review = findReviewed(reviewed, summary.code)
  const newer = review && review.date > summary.asOf ? review : undefined
  const verdict = companyVerdict(summary, newer)
  const metrics = d ? splitMetrics(d.metrics) : null
  const hasModel = summary.ratio !== null || summary.up !== null
  return <Page className="ft ft-reader">
    <nav aria-label="返回研究列表" className="ui-cluster ft-reader-nav"><Link to={back}>← 返回列表</Link><Link to="/future-trends?tab=core">核心研究</Link><Link to="/future-trends?tab=ai">产业目录</Link></nav>
    <header className="ft-reader-hero"><h1>{summary.name} <small>{summary.code} · {p.industry}</small></h1>
      <span className={`ft-badge ft-badge--${p.priority}`}>{priorityNames[p.priority]}</span>
      <PlainCard testId="trend-company-verdict" title={verdict.title} action={verdict.action} tone={verdict.tone} rows={verdict.rows}
        note={newer
          ? <>这是 {monthDay(newer.date)}按最新财报重看的结果，<ReviewLink review={newer}>点这里看新结论</ReviewLink>。下面是 {monthDay(summary.asOf)}的旧研究，和它不一样时以新的为准。</>
          : `这页是 ${monthDay(summary.asOf)}的旧研究。报价每天更新，估价没有跟着重算。`} />
      <p><strong>当时为什么看它：</strong>{plain(p.reason)}</p><p><strong>要等什么：</strong>{plain(p.watch)}</p>
    </header>
    {error && <p role="alert">{error} <button className="ft-export" type="button" onClick={() => setAttempt(x => x+1)}>重新加载</button></p>}{!d && !error && <p role="status">正在加载公司分析…</p>}
    {d && metrics && <>
      <PlainFold id="ft-business" title="做什么生意" plain={firstSentence(d.profile)}>
        <Part n={1} title="做什么、靠什么赚钱"><p>{plain(d.profile)}</p><p>{plain(d.mechanism)}</p></Part>
        <Part n={2} title="分几块业务"><List items={d.segments} /><h4>赚多赚少看什么</h4><List items={d.drivers} /></Part>
        <Part n={4} title="这个行业怎么样"><List items={d.industry} /></Part>
      </PlainFold>
      <PlainFold id="ft-good-bad" title="好在哪、差在哪" plain={`好：${firstSentence(d.pros[0], 30) || '没查到'}`}>
        <Part n={3} title="好处和坏处"><h4>好处</h4><List items={d.pros} /><h4>坏处</h4><List items={d.cons} /></Part>
        <Part n={7} title="能不能一直赚下去"><h4>增长靠什么</h4><List items={d.growth} /><h4>别人抢不抢得走</h4><List items={d.moatAnalysis} /></Part>
        <Part n={11} title="看好和看坏的人各怎么说"><p>两边的话都出自同一次研究，不是几位专家投票。</p>{d.debate.map(v => <div key={v.perspective}><h4>{v.perspective} · {v.stance}</h4><p>支持：{plain(v.evidence)}</p><p>反对：{plain(v.counter)}</p></div>)}<p><strong>合起来看：</strong>{plain(d.verdict)}</p></Part>
      </PlainFold>
      <PlainFold id="ft-risk" title="最怕什么" plain={firstSentence(d.concern)}>
        <Part n={10} title="最怕什么、出现什么就放弃"><p>{plain(d.concern)}</p><List items={d.falsification} /></Part>
        <Part n={13} title="接下来看哪几天"><List items={d.calendar} /></Part>
      </PlainFold>
      <PlainFold id="ft-conclusion" title="财报数字" plain={metrics.missing.length ? `有 ${metrics.missing.length} 项没查到。` : '主要数字都查到了。'}>
        <Part n={6} title="查到的数字">{!metrics.known.some(([, v]) => v === plain(d.headline)) && <p>{plain(d.headline)}</p>}<MetricList rows={metrics.known} />
          {metrics.missing.length > 0 && <p><strong>没查到：</strong>{metrics.missing.join('、')}。</p>}
          {metrics.old.length > 0 && <details><summary>更早的旧资料（没再核，{metrics.old.length} 项）</summary><MetricList rows={metrics.old} /></details>}
          <details><summary>旧判断和这次改了什么</summary><List items={d.prior} /></details></Part>
      </PlainFold>
      <PlainFold id="ft-value" title="便宜价怎么算的" plain={hasModel ? '按最差、一般、最好三种情况估的，还没核实。' : '还没估过价。'}>
        <Part n={8} title="三种情况各值多少">
          <p>{plain(d.modelNote)}</p>
          {hasModel && <><dl className="ft-metrics">{d.scenarios.map(s => <div key={s.name}><dt>{s.name}</dt><dd><strong>{money(s.price)}</strong>{d.price && s.price ? `，比现价 ${percentLabel(s.price / d.price - 1)}` : ''}{s.probability === null ? '' : `，猜的可能性 ${Math.round(s.probability * 100)}%`}<small>{plain(s.assumption)}</small></dd></div>)}</dl>
            <MetricList rows={[
              ['按该报价计算的情景盈亏比', d.ratio === null ? '不适用' : `${d.ratio.toFixed(2)} : 1`],
              ['便宜价', money(d.threshold)],
              ['概率和平均收益', `${displayText(d.winRate)}${d.expected === null ? '' : `；按这些概率平均下来 ${percentLabel(d.expected)}`}`],
              ['不亏钱至少要猜对几成', percent(d.breakEven)],
            ]} />
            {d.ratio === null && d.price !== null && d.scenarios[1].price !== null && d.price >= d.scenarios[1].price && <p>现在的价已经到了或超过一般情况的价，没有往上的空间。</p>}
            {d.price !== null && d.scenarios[0].price !== null && d.price <= d.scenarios[0].price && <p>现在的价比最差情况还低，最差情况要重新算。</p>}
            <details><summary>改一点假设会差多少、概率怎么来的</summary><List items={d.sensitivity} /><p>{displayText(d.probabilityNote)}</p></details></>}
          <p>{plain(d.secondMethod)}</p></Part>
        <Part n={9} title="买之前记住"><List items={d.discipline} /></Part>
      </PlainFold>
      <PlainFold id="ft-sources" note title="资料从哪来、还缺什么" plain={`还缺 ${d.missing.length} 样东西没查到。`}>
        <Part n={12} title="还缺什么"><List items={d.missing} /><h4>容易看错的地方</h4><List items={d.pitfalls.filter(x => !x.startsWith('[MISSING]'))} /></Part>
        <Part n={14} title="资料来源"><p>来源只证明它写明的事实；判断和估价是研究的人自己做的，不保证赚钱。</p><ResearchSources sources={d.sources} /><a href={`${import.meta.env.BASE_URL}research/future-trends-2026-10-09/companies/${id}.json`} download>下载完整公司研究 JSON</a></Part>
        <Part n={0} title="研究信息"><p>{plain(d.period)}</p><p>{summary.depth}；{plain(d.valuationStatus)}。</p><p>相关主题：{d.trends.join('、')}。</p></Part>
      </PlainFold>
    </>}
  </Page>
}
