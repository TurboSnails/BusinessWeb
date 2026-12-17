import React from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import FutureCompanyLink from '../components/FutureCompanyLink'
import { RESEARCH_ASOF, RESEARCH_INDEX, researchForCompany, researchPercent } from '../data/futureTrendsResearch'
import { PageTitle } from '../components/ui/PageTabs'
import GroupedPageTabs from '../components/invest-trail/GroupedPageTabs'
import { TREND_GROUP_OF, TREND_GROUP_ORDER, groupTabItems } from '../features/invest-depth/groups'
import RelatedLinks from '../features/invest-depth/RelatedLinks'
import { relatedForTrend } from '../features/invest-depth/relations'
import { PageDataFreshness } from '../components/ui/PageDataFreshness'
import { ADAS_LEVELS, ADAS_PICKS, ADAS_PICKS_ASOF, ADAS_RISK_RULES, ADAS_SUMMARY } from '../data/futureTrendsAdasPicks'
import { AI_LEVELS, AI_PICKS, AI_PICKS_ASOF, AI_RISK_RULES, AI_PICKS_SUMMARY } from '../data/futureTrendsAiPicks'
import type { AiLevel, AiPick } from '../data/futureTrendsAiPicks'
import { FUTURE_TRENDS_ASOF, TRENDS, trendCoverage, TrendCompany } from '../data/futureTrends'
import FutureTrendsCore from './FutureTrendsCore'
import FutureTrendsSolidState from './FutureTrendsSolidState'
import { ADAS_MODEL_MEDIAN, AI_MODEL_MEDIAN, NOTE_OVERRIDE_CODES, NOTE_OVERRIDES_ASOF, SECTOR_PICKS, SECTOR_PICKS_ASOF, SECTOR_PICKS_PERIOD, US_PICKS, US_PICKS_ASOF } from '../data/futureTrendsSectorPicks'
import { Page, TableWrap } from '../components/ui'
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
              <div className="ftx-xs">{c.sourceUrl
                ? <a href={c.sourceUrl} target="_blank" rel="noopener noreferrer">{c.sourceTitle}</a>
                : <span className="ftx-muted">{c.sourceTitle}</span>}</div>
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
  summary: { label: string; text: string }[]
  rules: string[]
  footer: string
}

/** 专题研究笔记覆盖过的公司：评级与 2:1 门槛按笔记显示（其余公司维持 2026-10-09 撤回程序化评级的做法） */
export const fromNote = (p: AiPick): boolean => NOTE_OVERRIDE_CODES.includes(p.code) || /(研究|专题)笔记/.test(p.note)

function PicksSection({ id, title, picks, levels, rules, footer }: PicksSectionProps): JSX.Element {
  const levelOf = new Map(levels.map(l => [l.code, l]))
  return <section className="ui-card ftx-card" aria-labelledby={id}>
    <h2 id={id} className="ftx-card__title">{title}</h2>
    <p className="ftx-text">2026-10-09 复核：下表链接至每家公司二级研究页。旧程序化买点、固定胜率与买入评级已撤回；情景草稿未经第二种独立估值认证。行情时点、事实、假设与缺项逐页标明。标「专题笔记」的公司按 {NOTE_OVERRIDES_ASOF} 研究笔记显示评级与 2:1 研究门槛，赔率按现价重算。</p>
    <TableWrap label={title} stickyFirst><table className="ui-table ftx-table">
      <thead><tr>{['公司 / 代码', '行情 / 时间', '综合结论', '条件盈亏比 / 保本所需胜率', '护城河', '隐忧'].map(t => <th key={t} scope="col">{t}</th>)}</tr></thead>
      <tbody>{picks.map(p => { const r = researchForCompany(p.name, p.code); return <tr key={p.code}>
        <td><FutureCompanyLink name={p.name} code={p.code} /><div className="ftx-code">{p.code}</div></td>
        <td>{r?.priceText ?? '[MISSING]'}<small className="ftx-block">{r?.priceDate}</small></td>
        {fromNote(p)
          ? <td>{p.tier}<small className="ftx-block">专题笔记 {NOTE_OVERRIDES_ASOF}{levelOf.get(p.code)?.buy ? `：${levelOf.get(p.code)!.buy}` : ''}</small></td>
          : <td>{r?.rating ?? '等待证据'}<small className="ftx-block">{r?.valuationStatus}</small></td>}
        {fromNote(p)
          ? <td>{/:1$/.test(p.ratio) ? `${p.ratio}（按现价）` : p.ratio}<div>{p.upDown}</div></td>
          : <td>{r?.ratio == null ? '待建模／不适用' : `${r.ratio.toFixed(4)}:1（假设）`}<div>保本所需 {researchPercent(r?.breakEven)}</div><div>实际胜率：未校准</div></td>}
        <td>{r?.moat}</td><td>{r?.concern}</td>
      </tr> })}</tbody>
    </table></TableWrap>
    {rules.length > 0 && <div className="ftx-split ftx-note"><Bullets title="仓位与风险规则" items={rules} /></div>}
    <p className="ftx-muted ftx-small">{footer}</p>
  </section>
}

function AiPicks(): JSX.Element {
  return (
    <PicksSection id="ai-picks" title="AI 候选公司综合排序：适合买吗？壁垒、增长、盈亏比 × 胜率"
      intro={`价格为 ${AI_PICKS_ASOF} 收盘（腾讯行情），财务为 ${SECTOR_PICKS_PERIOD}（港股、中概按最近一期）。基准、悲观价来自本站程序化倍数模型，口径与其他赛道相同：基准 EPS = TTM EPS × (1 + 0.7 × 最近一期营收同比，限 −5%~20%)，倍数取现 PE 与 AI 赛道中位 PE（${AI_MODEL_MEDIAN}×）的中点，不超过现 PE 的 1.25 倍，限 7–40×；悲观 EPS 打 15–30% 折扣，倍数取 min(现 PE, 0.6 × 中位)。中芯国际、寒武纪、海光信息按 ${NOTE_OVERRIDES_ASOF} 半导体研究笔记的情景与评级。盈亏比 R = (基准价 − 现价) ÷ (现价 − 悲观价)，期望 = 胜率 × 上行 − (1 − 胜率) × 下行。胜率是主观概率，不是回测胜率；壁垒、增长为研究者判断。基准价低于现价时不计算期望。仅供研究参考，不构成个人投资建议。`}
      picks={AI_PICKS} levels={AI_LEVELS} rules={AI_RISK_RULES}
      summary={[{ label: '适合买', text: AI_PICKS_SUMMARY.buy }, { label: '有壁垒', text: AI_PICKS_SUMMARY.moat }, { label: '增长空间', text: AI_PICKS_SUMMARY.growth }, { label: '回避', text: AI_PICKS_SUMMARY.avoid }]}
      footer={`全部公司按 ${SECTOR_PICKS_ASOF} 行情与 ${SECTOR_PICKS_PERIOD} 财报重算（PE 为腾讯行情 TTM，PEG = PE ÷ 最近一期归母同比），价位来自程序化倍数模型，未经公司级三情景认证。不建模：亏损（用友网络、拓尔思）、PE 超过 150（海天瑞声；寒武纪按笔记）、利润含一次性项或与收入背离（金山办公、阿里巴巴、百度、科大讯飞）；联发科行情与财报未取，证据不足。分部、FCF、一致预期多数 [MISSING]。本报告仅供研究参考，不构成个人投资建议。`} />
  )
}

function AdasPicks(): JSX.Element {
  return (
    <PicksSection id="adas-picks" title="智能驾驶中国公司综合排序：适合买吗？壁垒、增长、盈亏比 × 胜率"
      intro={`价格为 ${ADAS_PICKS_ASOF} 收盘（腾讯行情），财务为 ${SECTOR_PICKS_PERIOD}（港股、中概按最近一期）。伯特利、德赛西威、地平线、Momenta、速腾聚创、禾赛、小马、文远、百度、小鹏、经纬恒润的评级与三情景按 ${NOTE_OVERRIDES_ASOF} 智能驾驶研究笔记，拓普按智能机器人研究笔记；比亚迪、中科创达、均胜电子、保隆科技、亚太股份沿用公司研究页的库内三情景（2026-09-30 研究口径，库里没有重估），说明里附程序化模型按前三季度的对照；其余公司按本站程序化倍数模型（倍数中位取整个智能驾驶赛道 ${ADAS_MODEL_MEDIAN}×），与 AI 赛道同一规则算盈亏比、胜率和价位。仅含上市的中国公司（含港股、中概）；华为、九识智能未上市，不参与。胜率是主观概率，不是回测胜率。仅供研究参考，不构成个人投资建议。`}
      picks={ADAS_PICKS} levels={ADAS_LEVELS} rules={ADAS_RISK_RULES}
      summary={[{ label: '适合买', text: ADAS_SUMMARY.buy }, { label: '优先建模', text: ADAS_SUMMARY.pick }, { label: '有壁垒', text: ADAS_SUMMARY.moat }, { label: '增长空间', text: ADAS_SUMMARY.growth }, { label: '回避', text: ADAS_SUMMARY.avoid }]}
      footer={`亏损（黑芝麻智能、万集科技、四维图新、联创电子、理想汽车）或 PE 超过 150（赛力斯）的公司不建模；研究笔记覆盖的公司情景为笔记作者推算，分部、FCF、一致预期多数 [MISSING]。库内三情景来自公司研究页，cn.json 截至 ${SECTOR_PICKS_ASOF} 只刷新了行情、没有重估情景。全部公司的 PE、PEG、增速为 ${SECTOR_PICKS_ASOF} 行情与 ${SECTOR_PICKS_PERIOD} 财报：PE 为腾讯行情 TTM，PEG = PE ÷ 最近一期归母同比。本报告仅供研究参考，不构成个人投资建议。`} />
  )
}

function SectorPicksSection({ id }: { id: string }): JSX.Element | null {
  const s = SECTOR_PICKS[id]
  if (!s) return null
  return (
    <PicksSection id={`${id}-picks`} title={`${s.title}中国公司研究：壁垒、隐忧、情景与待核项`}
      intro={`价格为 ${SECTOR_PICKS_ASOF} 收盘（腾讯行情，A 股、港股、中概同日；报价日不同的公司在价格后单独标日期）。财务为 ${SECTOR_PICKS_PERIOD} 累计口径（港股、美股取最近一期，期别写在增速后面）；PE 为 TTM，PEG = PE ÷ 最近一期归母同比（利润低基数时参考性弱，不是远期 PEG）。基准、悲观价来自本站程序化倍数模型：基准 EPS = TTM EPS × (1 + 0.7 × 最近一期营收同比，限 −5%~20%)，倍数取现 PE 与赛道中位 PE（${s.median}×）的中点，不超过现 PE 的 1.25 倍，限 7–40×；悲观 EPS 打 15–30% 折扣，倍数取 min(现 PE, 0.6 × 中位)。亏损、PE 过高或利润含一次性项的公司不建模，不设买入价。说明里注明专题研究笔记的公司，评级、三情景与 2:1 门槛按 ${NOTE_OVERRIDES_ASOF} 笔记，赔率按现价重算。胜率是主观概率，不是回测胜率；壁垒、增长空间与风险为研究判断。仅供研究参考，不构成个人投资建议。`}
      picks={s.picks} levels={s.levels} rules={s.rules} summary={s.summary} footer={s.footer} />
  )
}

function UsPicksSection({ id }: { id: string }): JSX.Element | null {
  const s = US_PICKS[id]
  if (!s) return null
  return (
    <PicksSection id={`${id}-us-picks`} title={`${s.title}海外公司研究（美股及其他市场）：壁垒、隐忧、情景与待核项`}
      intro={`价格为 Yahoo Finance ${US_PICKS_ASOF} 收盘（各地交易所本币）。说明里注明专题研究笔记的公司，评级与情景按 ${NOTE_OVERRIDES_ASOF} 笔记。PE 为 TTM（括号内为远期 PE），增速为最近一季营收、盈利同比，PEG = TTM PE ÷ 最近季盈利同比（利润低基数时参考性弱）。基准、悲观价与中国公司同一程序化倍数模型，倍数中位取本赛道海外公司（${s.median}×）。亏损、PE 过高或利润含一次性项的公司不建模，不设买入价。胜率是主观概率，不是回测胜率；壁垒、增长空间与风险为研究判断。仅供研究参考，不构成个人投资建议。`}
      picks={s.picks} levels={s.levels} rules={s.rules} summary={s.summary} footer={s.footer} />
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
  return (
    <Page>
      <PageTitle>主题研究</PageTitle>
      <GroupedPageTabs label="主题研究赛道" value={id} onChange={setId} items={GROUPED_TABS} />
      <PageDataFreshness checkedAt={RESEARCH_INDEX.map(r => r.priceCheckedAt).filter(Boolean).sort().at(-1)} dataLabel="行情日期" dataDates={RESEARCH_INDEX.map(r => r.priceDate)} researchAsOf={RESEARCH_ASOF} note="候选研究池汇总；不同公司行情日期可能不同。" />
      <div>
        {id !== CORE_ID && id !== SOLID_ID && <p role="note" className="ftx-note">产业目录截至 {FUTURE_TRENDS_ASOF}。点击公司名称查看详细研究；查看推荐顺序请进入核心，或到<Link to="/candidates?tab=research">候选池</Link>看研究筛出的公司。</p>}

        {id === SOLID_ID ? <><RelatedLinks links={relatedForTrend(id)} /><FutureTrendsSolidState /></> : id === CORE_ID ? <FutureTrendsCore /> : (<>
        <p className="ftx-note">十个赛道 · {coverage.segments} 个细分环节 · {coverage.companies} 个公司或主体 · {coverage.entries} 条业务关联（跨环节可重复）</p>
        <section className="ui-card ftx-card" aria-labelledby="trend-name">
          <h2 id="trend-name" className="ftx-trend-title">{trend.name}</h2>
          <p className="ftx-lead">{trend.oneLine}</p>
          <p className="ftx-muted ftx-small">{selectedCoverage.segments} 个环节 · {selectedCoverage.companies} 个公司或主体。直接业务、多元业务、研发验证、间接配套说明业务关联程度，不代表已核实收入占比或收益排名。</p>
          <p className="ftx-text"><strong>阶段：</strong>{trend.stage}</p>
          <p className="ftx-text"><strong>谁受益：</strong>{trend.why}</p>
          <p className="ftx-muted ftx-small">对应书中：{trend.book}</p>
          <RelatedLinks links={relatedForTrend(trend.id)} />
        </section>

        <nav aria-label="产业链环节索引" className="ui-card ftx-card ui-link-chips">
          {trend.chain.map((l, index) => <a key={l.link} href={`#${trend.id}-chain-${index}`}>{l.link}</a>)}
        </nav>
        {trend.chain.map((l, index) => (
          <section key={l.link} id={`${trend.id}-chain-${index}`} className="ui-card ftx-card" aria-label={l.link}>
            <h3 className="ftx-card__title">{l.link}</h3>
            <p className="ftx-lead">{l.desc}</p>
            <p className="ftx-small"><strong>本环节验证：</strong>{l.verify}</p>
            <div className="ftx-two">
              <Companies title="中国（含港股、中概）" list={l.cn} />
              <Companies title="海外（美股、ADR 及其他市场）" list={l.us} />
            </div>
          </section>
        ))}

        <section className="ui-card ftx-card ftx-split">
          <Bullets title="该查什么（验证指标）" items={trend.verify} />
          <Bullets title="主要风险" items={trend.risks} />
        </section>
        {trend.id === 'ai' && <AiPicks />}
        {trend.id === 'adas' && <AdasPicks />}
        <SectorPicksSection id={trend.id} />
        <UsPicksSection id={trend.id} />
        </>)}
      </div>
    </Page>
  )
}
