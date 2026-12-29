import { Details } from '../components/ui/Details'
import React from 'react'
import { Link } from 'react-router-dom'
import CompanyComparison from '../components/future-trends/CompanyComparison'
import PlainCard from '../components/PlainCard'
import PlainFold from '../components/PlainFold'
import FutureCompanyLink from '../components/FutureCompanyLink'
import { CORE } from '../data/futureTrendsCore'
import { downloadJson } from '../data/futureTrendsPool'
import { RESEARCH_ASOF, RESEARCH_BY_KEY, RESEARCH_INDEX } from '../data/futureTrendsResearch'
import { byPriority, presentation, SELECTION } from '../data/futureTrendsPresentation'
import { NewerReview } from '../features/research/ReviewNotes'
import { findReviewed, notCheap, supersededBy, useReviewedGateState, type ReviewedGate } from '../features/research/reviewedGates'
import '../styles/future-trends.css'

const rows = CORE.map(x => x.research).sort(byPriority)
const first = rows.filter(x => presentation(x).priority === 1)
const second = rows.filter(x => presentation(x).priority === 2)

export function CoreIntro(): JSX.Element {
  return <p className="ftx-lead">{rows.length ? <>这份名单用来跟踪公司。先看 <span className="nowrap-unit">{first.length} 家</span>，另有 <span className="nowrap-unit">{second.length} 家</span>备选。上了名单不等于可以买，看下面这句。</> : '核心名单还没有数据。'}</p>
}

/** 页顶结论：只有每一家都有「还不便宜」的新结论时，才说现在都不急着买。list：undefined 在读，null 没读到 */
export function coreVerdict(codes: string[], list: ReviewedGate[] | null | undefined): string {
  const total = codes.length
  if (list === undefined) return `${total} 家公司，正在读最新结论。`
  if (list === null) return `${total} 家公司的最新结论这次没读到。`
  const newer = codes.map(code => findReviewed(list, code)).filter((r): r is ReviewedGate => !!r && r.date > RESEARCH_ASOF)
  if (!newer.length) return `${total} 家公司都还没按最新财报重看过。`
  const held = newer.filter(notCheap).length
  if (held === total) return `${total} 家现在都不急着买。`
  const arrived = newer.length - held, missing = total - newer.length
  return `${total} 家里 ${held} 家现在不急着买${arrived ? `，${arrived} 家到了便宜价` : ''}${missing ? `，${missing} 家还没重看` : ''}。`
}

export default function FutureTrendsCore(): JSX.Element {
  const state = useReviewedGateState()
  const reviewed = state ?? null
  // 旧研究之后又按最新财报重看过的：在公司名下面写新结论，旧盈亏比不再算数
  const newer = rows.filter(r => (findReviewed(reviewed, r.code)?.date ?? '') > RESEARCH_ASOF)
  const twice = rows.filter(r => r.ratio != null && r.ratio >= 2 && !supersededBy(reviewed, r.code, RESEARCH_ASOF)).length
  const note = (r: (typeof rows)[number]) => (newer.includes(r) ? <NewerReview review={findReviewed(reviewed, r.code)} after={RESEARCH_ASOF} /> : null)
  const groups = Object.entries(rows.reduce<Record<string,number>>((m,r) => { const sector=presentation(r).sector; m[sector]=(m[sector] ?? 0)+1; return m },{}))
  const max = Math.max(...groups.map(([,n]) => n))
  const waiting = SELECTION.filter(x => x.priority === 3).map(x => ({ x, r: RESEARCH_BY_KEY.get(x.key)! }))
  const modeled = waiting.filter(({r}) => r.depth.startsWith('公司证据')).length
  const latestQuoteCheck = RESEARCH_INDEX.map(r => r.priceCheckedAt).filter(Boolean).sort().at(-1)
  const exportName = `未来趋势核心名单-研究模型-${RESEARCH_ASOF}.json`
  const checked = latestQuoteCheck?.slice(0, 10) ?? '待核实'
  return <div className="ft">
    <PlainCard testId="ft-core-plain"
      title={rows.length ? coreVerdict(rows.map(r => r.code), state) : '核心名单还没有数据。'}
      action="想了解哪家，就点开看理由。"
      rows={rows.length ? [
        { id: 'asof', label: '估价是哪天做的', word: `${RESEARCH_ASOF}${newer.length ? '' : '，没按最新财报重算'}`, tone: 'mid' },
        ...(newer.length ? [{ id: 'newer', label: '后来按最新财报重看过的', word: `${newer.length} 家，以新结论为准`, tone: 'mid' as const }] : []),
        { id: 'twice', label: '按旧估价，能涨的够能跌的 2 倍', word: twice ? `${twice} 家` : '没有', tone: 'mid' },
        { id: 'price', label: '最近一次核对报价', word: checked, tone: 'mid' },
      ] : []} />
    <header className="ft-heading"><div><div className="ft-eyebrow">精选 {rows.length} 家 · 覆盖 {groups.length} 个赛道 · 单一赛道最多 {max} 家</div><h2>优先跟踪</h2></div><button className="ft-export" type="button" onClick={() => downloadJson(exportName,rows)}>导出核心 JSON</button></header>
    <div className="ft-section-head"><h3>优先候选</h3><p>业务质量优先，价格条件逐家比较</p></div><CompanyComparison rows={first} note={note} fold />
    <div className="ft-section-head"><h3>备选</h3><p>保留跟踪，等待更好的价格或经营证据</p></div><CompanyComparison rows={second} note={note} fold />
    <PlainFold id="ft-core-why" note title="名单怎么来的，数字怎么算的" plain={`按旧研究挑了 ${rows.length} 家；另有 ${waiting.length} 家没进名单。`}>
    <p className="ft-method">{first.map(r => r.name).join('、')}优先跟踪；其余 {second.length} 家作为备选。此名单沿用{RESEARCH_ASOF}研究的经营壁垒、现金质量与赛道分散判断；本轮更新行情及条件算术，未重新认证核心排序或估值。</p>
    <div className="ft-distribution" aria-label="核心赛道分布">{groups.map(([name,count]) => <span key={name}><strong>{name}</strong>{count} 家</span>)}</div>
    <p className="ft-method">当前情景估值均为待复核草稿；优先跟踪不等于现价买入。2:1 条件价仅说明给定假设下的赔率门槛，本页 {twice} 家旧情景相对新价达到 2:1，仅为条件算术。假设胜率是情景概率（悲观/基准/乐观的主观取值）中价格高出现价 10% 以上的合计，不是历史回测胜率。最近核验行情的日期为 {latestQuoteCheck?.slice(0, 10) ?? '待核实'}，每家公司的报价日见各行；原研究及情景假设仍为 {RESEARCH_ASOF}，刷新价不等于重估。</p>
    <p className="ft-method"><Link to="/future-trends?tab=solid-state#solid-review">固态电池那几家公司排在哪一档，看固态电池页的最新复核 →</Link></p>
    <details className="ft-method"><summary>入围但未进核心的 {waiting.length} 家（共分析 {CORE.length + waiting.length} 家，其中 {modeled + CORE.length} 家已建情景）</summary><ul>{waiting.map(({x,r}) => <li key={x.key}><strong><FutureCompanyLink name={r.name} code={r.code} /></strong>（{x.sector}）：{x.reason} {x.watch}</li>)}</ul></details>
    <Details foldId="shared-risk" className="ft-method"><summary>赛道分散之后，还要看哪些共同风险？</summary><p>单一赛道最多 {max} / {rows.length} 家（按公司数量计算，并非持仓权重）。赛道是检索分类，不是互斥的风险因子，下面几组公司仍共享同一风险。</p><p>AI 资本开支：博通与腾讯的 AI 变现都取决于云和平台的投入回报。药价与医保：阿斯利康与礼来共享美国和中国的定价政策。汽车年降：舜宇与恩智浦共享整车需求与降价传导。航空供应链：TransDigm 与候选中的空客、GE 共享发动机与飞机交付节奏。利率：NextEra 与林德的估值同时受利率影响。</p></Details>
    </PlainFold>
  </div>
}
