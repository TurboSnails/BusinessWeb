import React from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import FutureCompanyLink from '../components/FutureCompanyLink'
import { RESEARCH_ASOF, RESEARCH_INDEX, researchForCompany } from '../data/futureTrendsResearch'
import { PageTitle } from '../components/ui/PageTabs'
import GroupedPageTabs from '../components/invest-trail/GroupedPageTabs'
import { TREND_GROUP_OF, TREND_GROUP_ORDER, groupTabItems } from '../features/invest-depth/groups'
import RelatedLinks from '../features/invest-depth/RelatedLinks'
import { relatedForTrend } from '../features/invest-depth/relations'
import { PageDataFreshness } from '../components/ui/PageDataFreshness'
import { ADAS_LEVELS, ADAS_PICKS, ADAS_RISK_RULES } from '../data/futureTrendsAdasPicks'
import { AI_LEVELS, AI_PICKS, AI_RISK_RULES } from '../data/futureTrendsAiPicks'
import type { AiLevel, AiPick } from '../data/futureTrendsAiPicks'
import { CATALOG_UPDATED_AT, FUTURE_TRENDS_ASOF, TRENDS, trendCoverage, TrendCompany } from '../data/futureTrends'
import { dateLabel, priceLabel } from '../data/futureTrendsPresentation'
import { plainResearchText } from '../features/future-trends/companyPlain'
import FutureTrendsCore, { CoreIntro } from './FutureTrendsCore'
import FutureTrendsSolidState from './FutureTrendsSolidState'
import { NewerReview } from '../features/research/ReviewNotes'
import { findReviewed, useReviewedGates } from '../features/research/reviewedGates'
import { NOTE_OVERRIDE_CODES, NOTE_OVERRIDES_ASOF, SECTOR_PICKS, SECTOR_PICKS_ASOF, US_PICKS, US_PICKS_ASOF } from '../data/futureTrendsSectorPicks'
import { Page, TableWrap } from '../components/ui'
import PlainCard from '../components/PlainCard'
import PlainFold from '../components/PlainFold'
import { CORE_ID, SOLID_ID, TREND_TABS } from './FutureTrends.data'

/** 12 个入口按产业方向分组：核心是总览；页签 id 即 ?tab= 的值，不随分组改变 */
const GROUPED_TABS = groupTabItems(TREND_TABS, TREND_GROUP_OF, TREND_GROUP_ORDER)

function Companies({ title, list }: { title: string; list: TrendCompany[] }): JSX.Element {
  return (
    <div>
      <h4 className="ftx-companies__title">{title}</h4>
      {list.length === 0 ? <p className="ftx-empty">暂无</p> : (
        <ul className="ftx-companies">
          {list.map(c => (
            <li key={c.name + c.code}>
              <strong><FutureCompanyLink name={c.name} code={c.code} /></strong>
              <span className="ftx-code">{c.code}</span>
              <div className="ftx-muted">{c.role}</div>
              <div className="ftx-muted ftx-xs"><strong>{c.exposure}</strong> · {c.evidence}</div>
              <div className="ftx-xs">
                <span className="ftx-muted">{c.sourceKind === 'report' ? '一手报告' : c.sourceKind === 'reference' ? '核对资料' : '已查阅'} · </span>
                <a href={c.sourceUrl} target="_blank" rel="noopener noreferrer">{c.sourceTitle}</a>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Bullets({ title, items }: { title: string; items: string[] }): JSX.Element {
  return (
    <div className="ftx-bullets">
      <h3>{title}</h3>
      <ul>
        {items.map(i => <li key={i}>{i}</li>)}
      </ul>
    </div>
  )
}

interface PicksSectionProps {
  id: string
  title: string
  intro: string
  picks: AiPick[]
  levels: AiLevel[]
  rules: string[]
  footer: string
}

/** 专题研究笔记覆盖过的公司：评级与 2:1 门槛按笔记显示（其余公司维持 2026-10-09 撤回程序化评级的做法） */
export const fromNote = (p: AiPick): boolean => NOTE_OVERRIDE_CODES.includes(p.code) || /(研究|专题)笔记/.test(p.note)

function rosterIntro(rosterAsOf: string, noteHint: string): string {
  return `名单整理于 ${rosterAsOf}，不是买入推荐。估价是 ${RESEARCH_ASOF} 的旧估价，没按最新财报重算。${noteHint}笔记里的倍数按整理名单时的价格算。`
}

function noteOddsCell(p: AiPick): JSX.Element {
  return <td>{p.ratio}<div>{p.upDown}</div>
    {/:1$/.test(p.ratio) && <small className="ftx-block">计算用价 {p.price}（名单快照）</small>}
  </td>
}

function PicksSection({ id, title, intro, picks, levels, rules, footer }: PicksSectionProps): JSX.Element {
  const levelOf = new Map(levels.map(l => [l.code, l]))
  const reviewed = useReviewedGates()
  const noted = picks.filter(fromNote).length
  return <PlainFold id={id} title={title} plain={`列了 ${picks.length} 家公司，${noted ? `其中 ${noted} 家有评级` : '都还没评级'}。不是买入推荐。`}>
    <p className="ftx-text">{intro}</p>
    <TableWrap label={title} stickyFirst><table className="ui-table ftx-table">
      <thead><tr>{['公司', '报价', '评级', '往上空间是往下的几倍', '好在哪', '最怕什么'].map(t => <th key={t} scope="col">{t}</th>)}</tr></thead>
      <tbody>{picks.map(p => { const r = researchForCompany(p.name, p.code); const review = findReviewed(reviewed, p.code); return <tr key={p.code}>
        <td><FutureCompanyLink name={p.name} code={p.code} /><div className="ftx-code">{p.code}</div><NewerReview review={review} after={NOTE_OVERRIDES_ASOF} /></td>
        <td>{r ? priceLabel(r.price, r.currency) : '没有报价'}<small className="ftx-block">{r?.price == null ? '' : dateLabel(r.priceDate)}</small></td>
        {fromNote(p)
          ? <td>{p.tier}<small className="ftx-block">专题笔记 {NOTE_OVERRIDES_ASOF}{levelOf.get(p.code)?.buy ? `：${levelOf.get(p.code)!.buy}` : ''}</small></td>
          : <td>只在名单里，没评级</td>}
        {fromNote(p)
          ? noteOddsCell(p)
          : <td>{review && review.date > RESEARCH_ASOF ? '看新结论' : r?.ratio == null ? '还没估过价' : `${r.ratio.toFixed(2)} 倍（旧估价，没核实）`}</td>}
        <td>{plainResearchText(r?.moat ?? '没查到')}</td><td>{plainResearchText(r?.concern ?? '没查到')}</td>
      </tr> })}</tbody>
    </table></TableWrap>
    {rules.length > 0 && <div className="ftx-split ftx-note"><Bullets title="仓位与风险规则" items={rules} /></div>}
    <p className="ftx-muted ftx-small">{footer}</p>
  </PlainFold>
}

function AiPicks(): JSX.Element {
  return (
    <PicksSection id="ai-picks" title="AI 候选公司名单：壁垒、隐忧与研究门槛"
      intro={rosterIntro(SECTOR_PICKS_ASOF, `中芯国际、寒武纪、海光信息按 ${NOTE_OVERRIDES_ASOF} 半导体研究笔记显示评级与门槛。`)}
      picks={AI_PICKS} levels={AI_LEVELS} rules={AI_RISK_RULES}
      footer="名单顺序不代表推荐顺序。仅供研究参考，不构成个人投资建议。" />
  )
}

function AdasPicks(): JSX.Element {
  return (
    <PicksSection id="adas-picks" title="智能驾驶中国公司名单：壁垒、隐忧与研究门槛"
      intro={rosterIntro(SECTOR_PICKS_ASOF, `伯特利、德赛西威、地平线、Momenta、速腾聚创、禾赛、小马、文远、百度、小鹏、经纬恒润按 ${NOTE_OVERRIDES_ASOF} 智能驾驶研究笔记；拓普按智能机器人研究笔记。`)}
      picks={ADAS_PICKS} levels={ADAS_LEVELS} rules={ADAS_RISK_RULES}
      footer="名单顺序不代表推荐顺序。仅供研究参考，不构成个人投资建议。" />
  )
}

function SectorPicksSection({ id }: { id: string }): JSX.Element | null {
  const s = SECTOR_PICKS[id]
  if (!s) return null
  return (
    <PicksSection id={`${id}-picks`} title={`${s.title}中国公司研究：壁垒、隐忧、情景与待核项`}
      intro={rosterIntro(SECTOR_PICKS_ASOF, `标有「专题笔记」的公司，评级与 2:1 门槛按 ${NOTE_OVERRIDES_ASOF} 笔记。`)}
      picks={s.picks} levels={s.levels} rules={s.rules} footer={s.footer} />
  )
}

function UsPicksSection({ id }: { id: string }): JSX.Element | null {
  const s = US_PICKS[id]
  if (!s) return null
  return (
    <PicksSection id={`${id}-us-picks`} title={`${s.title}海外公司研究（美股及其他市场）：壁垒、隐忧、情景与待核项`}
      intro={rosterIntro(US_PICKS_ASOF, `标有「专题笔记」的公司，评级与情景按 ${NOTE_OVERRIDES_ASOF} 笔记。`)}
      picks={s.picks} levels={s.levels} rules={s.rules} footer={s.footer} />
  )
}

export default function FutureTrends(): JSX.Element {
  const [searchParams, setSearchParams] = useSearchParams()
  const selected = searchParams.get('tab')
  const id = selected && TREND_TABS.some(tab => tab.id === selected) ? selected : CORE_ID
  const setId = (next: string): void => { setSearchParams({ tab: next }) }
  const trend = TRENDS.find(t => t.id === id) ?? TRENDS[0]
  const coverage = trendCoverage()
  const selectedCoverage = trendCoverage([trend])
  // 候选池已独立成页：旧链接 ?tab=pool 带着筛选条件跳过去
  if (selected === 'pool') {
    const rest = new URLSearchParams(searchParams); rest.delete('tab'); rest.set('tab', 'research')
    return <Navigate to={`/candidates?${rest}`} replace />
  }
  const dates = <PageDataFreshness checkedAt={RESEARCH_INDEX.map(r => r.priceCheckedAt).filter(Boolean).sort().at(-1)} dataLabel="行情日期" dataDates={RESEARCH_INDEX.map(r => r.priceDate)} researchAsOf={RESEARCH_ASOF} note="候选研究池汇总；不同公司行情日期可能不同。" />
  return (
    <Page>
      <PageTitle>主题研究</PageTitle>
      {id === CORE_ID && <CoreIntro />}
      <GroupedPageTabs label="主题研究赛道" value={id} onChange={setId} items={GROUPED_TABS} />
      {id === CORE_ID ? <details className="ft-method"><summary>名单和报价是哪天的</summary>{dates}</details> : dates}
      <div>

        {id === SOLID_ID ? <><RelatedLinks links={relatedForTrend(id)} /><FutureTrendsSolidState /></> : id === CORE_ID ? <FutureTrendsCore /> : (<>
        <PlainCard testId="ft-trend-plain"
          title={`这个赛道分 ${trend.chain.length} 个环节，列了 ${selectedCoverage.companies} 家公司`}
          action="只是产业名单，不是买入信号。先点开你关心的那个环节看。"
          rows={[
            { id: 'stage', label: '现在到哪一步', word: trend.stage, tone: 'mid' },
            { id: 'asof', label: '名单是哪天整理的', word: FUTURE_TRENDS_ASOF, tone: 'mid' },
          ]} />

        <PlainFold id={`${trend.id}-about`} title={trend.name} plain={trend.oneLine}>
          <p role="note" className="ftx-note">产业目录基于 {FUTURE_TRENDS_ASOF} 的名单，业务说明与来源更新于 {CATALOG_UPDATED_AT}。一手报告链接到发行人原件，页码按 PDF 文件计。核对资料供进一步阅读，已查阅的原件仅支持其中披露的事项。点击公司名查看研究，或前往<Link to="/candidates?tab=research">候选池</Link>。</p>
          <p className="ftx-note">十个赛道 · {coverage.segments} 个细分环节 · {coverage.companies} 个公司或主体 · {coverage.entries} 条业务关联（跨环节可重复）</p>
          <p className="ftx-muted ftx-small">{selectedCoverage.segments} 个环节 · {selectedCoverage.companies} 个公司或主体。直接业务、多元业务、研发验证、间接配套说明业务关联程度，不代表已核实收入占比或收益排名。</p>
          <p className="ftx-text"><strong>阶段：</strong>{trend.stage}</p>
          <p className="ftx-text"><strong>谁受益：</strong>{trend.why}</p>
          <p className="ftx-muted ftx-small">对应书中：{trend.book}</p>
          <RelatedLinks links={relatedForTrend(trend.id)} />
          <nav aria-label="产业链环节索引" className="ui-link-chips">
            {trend.chain.map((l, index) => <a key={l.link} href={`#${trend.id}-chain-${index}`}>{l.link}</a>)}
          </nav>
        </PlainFold>
        {trend.chain.map((l, index) => (
          <PlainFold key={l.link} id={`${trend.id}-chain-${index}`} title={l.link} plain={`中国 ${l.cn.length} 家、海外 ${l.us.length} 家公司。`}>
            <p className="ftx-lead">{l.desc}</p>
            <p className="ftx-small"><strong>本环节验证：</strong>{l.verify}</p>
            <div className="ftx-two">
              <Companies title="中国（含港股、中概）" list={l.cn} />
              <Companies title="海外（美股、ADR 及其他市场）" list={l.us} />
            </div>
          </PlainFold>
        ))}

        <PlainFold id={`${trend.id}-checks`} title="该查什么、有什么风险" plain={`${trend.verify.length} 个要盯的指标，${trend.risks.length} 条风险。`}>
          <div className="ftx-split">
            <Bullets title="该查什么（验证指标）" items={trend.verify} />
            <Bullets title="主要风险" items={trend.risks} />
          </div>
        </PlainFold>
        {trend.id === 'ai' && <AiPicks />}
        {trend.id === 'adas' && <AdasPicks />}
        <SectorPicksSection id={trend.id} />
        <UsPicksSection id={trend.id} />
        </>)}
      </div>
    </Page>
  )
}
