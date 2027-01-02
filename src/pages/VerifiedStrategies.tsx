import { useWide } from '../hooks/useWide'
import { Details } from '../components/ui/Details'
import React, { useLayoutEffect, useRef } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { LeadText, Page, TableWrap } from '../components/ui'
import GroupedPageTabs from '../components/invest-trail/GroupedPageTabs'
import { useStickyTabOffset } from '../components/invest-trail/useStickyTabOffset'
import PlainCard from '../components/PlainCard'
import PlainFold from '../components/PlainFold'
import TrioNav from '../features/combined-strategy/TrioNav'
import DailyRecheck from '../features/strategy-lab/DailyRecheck'
import DefensiveTiltStudy from '../features/strategy-lab/DefensiveTiltStudy'
import SectorRotationStudy from '../features/strategy-lab/SectorRotationStudy'
import StyleRotationStudy from '../features/strategy-lab/StyleRotationStudy'
import ManagedFuturesStudy from '../features/strategy-lab/ManagedFuturesStudy'
import StrategyOptimizeR2Study from '../features/strategy-lab/StrategyOptimizeR2Study'
import EtfRotationCnStudy from '../features/strategy-lab/EtfRotationCnStudy'
import CalendarCnStudy from '../features/strategy-lab/CalendarCnStudy'
import HkDividendStudy from '../features/strategy-lab/HkDividendStudy'
import ThreeMarketSizingStudy from '../features/strategy-lab/ThreeMarketSizingStudy'
import RefillShadowRecord from '../features/strategy-lab/RefillShadowRecord'
import { registryProblem } from '../features/research-registry/model'
import { useRegistryList } from '../features/research-registry/useRegistry'
import { verifiedIssue } from '../features/strategy-lab/verified-evidence'
import { VERIFIED_OVERVIEW } from '../features/strategy-lab/verified-overview'
import { VERIFIED as verifiedItems, type VerifiedItem, type VerifiedTab } from './VerifiedStrategies.data'
import { VerifiedObjectiveCard, VfObjPill, VfTierPill, byTier, shortDelta, verifiedObjective, type VfGroup } from './VerifiedStrategies.objective'
import { VerifiedRules, VF_TAB_GROUP, adviceTone } from './VerifiedStrategies.rules'
import { planUse, planUseText } from '../features/strategy-lab/data/plan-use'
import RecheckNote from '../features/strategy-lab/RecheckNote'
import '../styles/combined-strategy.css'
import '../styles/strategy-spec.css'
import '../styles/strategy-lab.css'
import '../styles/strategy-lab-tabs.css'
import '../styles/verified.css'

export type { VerifiedTab } from './VerifiedStrategies.data'

const details: Record<VerifiedTab, () => JSX.Element> = {
  'sector': SectorRotationStudy,
  'tilt': DefensiveTiltStudy,
  'style': StyleRotationStudy,
  'mf': ManagedFuturesStudy,
  'refill': StrategyOptimizeR2Study,
  'etf-rotation': EtfRotationCnStudy,
  'calendar-cn': CalendarCnStudy,
  'hk-dividend': HkDividendStudy,
  'three-market': ThreeMarketSizingStudy,
}

/** 按综合排名的档位排：A 档在前、D 档在后（2026-12-06 起）；每项带按新目标的读数 */
export const VERIFIED = byTier(verifiedItems).map(item => ({ ...item, Component: details[item.id], obj: verifiedObjective(item) }))
/** 不带 ?tab= 时打开的页签：排在最前的那一项 */
export const DEFAULT_TAB: VerifiedTab = VERIFIED[0].id

const groupCount = (g: VfGroup): number => VERIFIED.filter(x => x.obj.group === g).length
/** 页头导语：先讲按现在的标准这几项怎么看（数字按档位数出来），再讲每个页签怎么读 */
export const VERIFIED_LEAD =
  `这 ${VERIFIED.length} 项当初按各自的门槛通过了检验。按现在的标准，${groupCount('keep')} 项仍值得看、${groupCount('watch')} 项证据待补、${groupCount('skip')} 项不建议照做。`

/** 这一项在分钱方案里的位置，从方案读，不另写 */
const inPlan = (item: VerifiedItem): boolean => planUse(item.rank).inPlan

/** 页面最上面的大白话结论：数字和名称都按页面数据数出来 */
type Issues = ReadonlyMap<VerifiedTab, string | null>

function VerifiedPlainCard({ issues, loading, retry }: { issues: Issues; loading: boolean; retry(): void }): JSX.Element {
  const paused = VERIFIED.filter(x => issues.get(x.id))
  if (paused.length) {
    const available = VERIFIED.filter(x => !issues.get(x.id))
    return (
      <PlainCard
        testId="verified-summary"
        title={loading ? '正在核对研究登记' : `${paused.length} 项建议暂停展示`}
        action={<>可查阅历史成绩，待核对项暂不提供建议。{!loading && <button type="button" className="vf-link" onClick={retry}>重新核对登记</button>}</>}
        rows={[
          { id: 'paused', label: '待核对', word: paused.map(x => x.label).join('、'), tone: 'missing' },
          { id: 'reviewed', label: '登记已核对', word: available.map(x => x.label).join('、') || '暂无', tone: 'mid' },
        ]}
        note="登记核对只检查原结论及其复核依据，历史成绩不代表以后。"
      />
    )
  }
  const names = (g: VfGroup): string => VERIFIED.filter(x => x.obj.group === g).map(x => x.label).join('、') || '没有'
  const used = VERIFIED.filter(inPlan).map(x =>
    `作者的模拟方案包含「${x.label}」。${x.obj.group === 'watch' ? '证据还不够，所以继续记录效果。' : ''}`,
  ).join('')
  return (
    <PlainCard
      testId="verified-summary"
      title={`${VERIFIED.length} 项通过了当初的检验，按现在的标准 ${groupCount('keep')} 项还值得看、${groupCount('watch')} 项证据不够、${groupCount('skip')} 项不建议照做`}
      action={`${used || '作者的模拟方案尚未纳入这些做法。'}你看这页不用操作。`}
      rows={[
        { id: 'keep', label: '还值得看', word: names('keep'), tone: 'good' },
        { id: 'watch', label: '证据不够，再等等', word: names('watch'), tone: 'mid' },
        { id: 'skip', label: '不建议照做', word: names('skip'), tone: 'bad' },
      ]}
      note="模拟方案无法说明实际持仓。历史成绩不代表以后，不构成买卖建议。"
    />
  )
}

const isTab = (v: string | null): v is VerifiedTab => VERIFIED.some(x => x.id === v)

/** 有效 tab 优先；缺失或无效时，才按精确 anchor 反查旧短链接所属策略。 */
function anchorId(hash: string): string {
  let id = hash.replace(/^#/, '')
  try { id = decodeURIComponent(id) } catch { /* 保留原文 */ }
  return id
}

export function resolveTab(paramTab: string | null, hash: string): VerifiedTab {
  if (isTab(paramTab)) return paramTab
  const id = anchorId(hash)
  return VERIFIED.find(x => x.anchor === id)?.id ?? DEFAULT_TAB
}

function Overview({ item }: { item: VerifiedItem }): JSX.Element {
  const o = VERIFIED_OVERVIEW[item.id]()
  return (
    <section className="ss-section vf-step" aria-labelledby="verified-overview-title" data-testid="verified-overview">
      <h2 id="verified-overview-title">以前的成绩</h2>
      <p className="vf-muted">{o.window}</p>
      <TableWrap label={`${item.label}回测总览`}>
        <table className="cs-table vf-table vf-ov">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">每年约赚</th>
              <th scope="col" className="num">最多跌过</th>
              <th scope="col" className="num">性价比（夏普）</th>
            </tr>
          </thead>
          <tbody>
            {o.rows.map(r => (
              <tr key={r.label} className={r.self ? 'vf-self' : undefined}>
                <th scope="row">{r.label}</th>
                <td className="num">{r.cagr}</td>
                <td className="num">{r.mdd}</td>
                <td className="num">{r.sharpe}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">{o.note}</p>
    </section>
  )
}

export default function VerifiedStrategies(): JSX.Element {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const location = useLocation()
  const paramTab = params.get('tab')
  const tab: VerifiedTab = resolveTab(paramTab, location.hash)
  const item = VERIFIED.find(x => x.id === tab) ?? VERIFIED[0]
  const { data, error, loading = false, retry } = useRegistryList()
  const issues = React.useMemo<Issues>(() => {
    // 刷新时即使还保留上次的列表，也等新一轮读完再恢复建议。
    const issue = loading ? '正在核对研究登记' : error || !data ? '登记簿暂时无法读取' : registryProblem(data)
    return new Map(VERIFIED.map(x => [x.id, issue ?? verifiedIssue(x.ledger, data?.rows ?? [])]))
  }, [data, error, loading])
  const paused = issues.get(item.id)
  // 切换到总表锚点后，仍保留从短链接反查出的策略。
  const comparisonParams = new URLSearchParams(params)
  if (!isTab(paramTab) && tab !== DEFAULT_TAB) comparisonParams.set('tab', tab)
  const panel = useRef<HTMLDivElement>(null)
  const glance = useRef<HTMLDetailsElement>(null)
  const wide = useWide()
  useStickyTabOffset(panel)
  // 在全站 ScrollToHash 定位前打开目标所在折叠区，避免旧书签展开无关的研究正文。
  useLayoutEffect(() => {
    const target = document.getElementById(anchorId(location.hash))
    const details = panel.current?.querySelector<HTMLDetailsElement>('.vf-details')
    if (details) details.open = details.contains(target)
    // 电脑上对照表本来就铺开，不收回去
    if (glance.current && (!wide || glance.current.contains(target))) glance.current.open = glance.current.contains(target)
    for (let fold = target?.closest('details'); fold; fold = fold.parentElement?.closest('details')) {
      fold.open = true
    }
  }, [tab, location.hash, location.key, wide])

  // 切页签新增历史条目（返回键回到上一个页签），并回到页首；挂载与返回时的滚动交给 ScrollManager
  const selectTab = (next: VerifiedTab): void => {
    if (next === tab) return
    navigate({ search: next === DEFAULT_TAB ? '' : `?tab=${next}` })
    window.scrollTo?.({ top: 0 })
  }

  return (
    <Page className="cs-page ss-page lab-page vf-page">
      <header className="page-head cs-head">
        <h1 className="visually-hidden">通过检验</h1>
        <TrioNav />
      </header>

      <VerifiedPlainCard issues={issues} loading={loading} retry={retry} />

      <PlainFold id="verified-standard" title="检验标准和怎么分的组" plain={`${VERIFIED.length} 项都过了当初定的门槛；过了门槛不等于放进分钱方案。`}>
        <LeadText className="cs-head__lead" data-testid="verified-lead">
          {VERIFIED.some(x => issues.get(x.id)) ? '以下为原研究的历史分组，建议以登记核对结果为准。' : VERIFIED_LEAD}{' '}
          <Link to="/invest/strategy-lab" data-testid="verified-lead-library">查看研究库总览</Link>
        </LeadText>
        <VerifiedRules items={VERIFIED} issues={issues} />
      </PlainFold>

      <GroupedPageTabs<VerifiedTab>
        label="通过检验的策略"
        value={tab}
        onChange={selectTab}
        items={VERIFIED.map(x => ({ id: x.id, label: x.label, group: issues.get(x.id) ? '待核对' : VF_TAB_GROUP[x.obj.group] }))}
      />

      <div ref={panel} className="ss-body lab-panel" role="tabpanel" aria-label={item.label} data-testid={`verified-panel-${tab}`}>
        <div className="vf-reading-head">
          <h2>{item.label}</h2>
          <Link to={{ search: comparisonParams.toString(), hash: '#verified-glance-title' }}>查看策略对照表</Link>
        </div>
        <section className="vf-plain" data-used={(!paused && inPlan(item)) || undefined} aria-label="先说结论" data-testid="verified-plain">
          <p className="vf-plain__verdict" role="status">{paused ? `${paused}，暂停建议。下列数据只供查阅历史。` : item.plain.verdict}</p>
          <dl>
            <div><dt>怎么做</dt><dd>{item.plain.does}</dd></div>
            <div><dt>好处</dt><dd>{item.plain.good}</dd></div>
            <div><dt>坏处</dt><dd>{item.plain.bad}</dd></div>
          </dl>
        </section>

        <Overview item={item} />

        <Details foldId="reasons" className="vf-more" data-testid="verified-more">
        <summary>详细理由：优点、局限和检验标准（比较专业）</summary>
        <VerifiedObjectiveCard o={item.obj} historicalOnly={!!paused} />
        <section className="ss-section vf-step" aria-labelledby="verified-advice-title" data-testid="verified-conclusion">
          <h2 id="verified-advice-title">结论与未采用原因</h2>
          <p className="vf-status" data-testid="verified-status">
            <span className="vf-status__item" data-on="">检验：通过当初的门槛</span>
            {!paused && <span className="vf-status__item" data-on={inPlan(item) ? '' : undefined}>{planUseText(item.rank)}</span>}
          </p>
          <div className="vf-advice" data-testid="verified-advice">
            {paused ? <p className="ss-p">{paused}，暂停建议与影子记录解读。</p> : (
              <>
                <p className="vf-advice__head"><span className={`vf-tag vf-tag--${adviceTone(item.id)}`}>{item.adviceTag}</span></p>
                <p className="ss-p">{item.advice}</p>
                <p className="ss-p"><strong>影子记录：</strong>{item.shadow}</p>
                {item.id === 'refill' && <RefillShadowRecord />}
                <p className="vf-muted">综合策略按宏观攻守的档位确定仓位，股票部分使用宽基指数。</p>
              </>
            )}
            {item.reports?.map(report => <p key={report.href} className="ss-p"><a href={report.href} className="vf-link">{report.label}</a></p>)}
          </div>
          <div className="vf-pc__col vf-pc__col--con" data-testid="verified-why">
            <h3>主要局限</h3>
            <ul className="ss-list">{item.reasons.map(r => <li key={r}>{r}</li>)}</ul>
          </div>
          <RecheckNote id={item.ledger} />
        </section>

        <section id="verified-pc-title" className="ss-section vf-step" aria-labelledby="verified-explain-title" data-testid="verified-explain">
          <h2 id="verified-explain-title">策略原理与优势</h2>
          <p className="ss-p">{item.explain}</p>
          <p className="vf-muted">登记编号 {item.ledger} · 解决：{item.role}</p>
          <div className="vf-pc__col vf-pc__col--pro" data-testid="verified-pros">
            <h3>优点</h3>
            <ul className="ss-list">{item.pros.map(r => <li key={r}>{r}</li>)}</ul>
          </div>
        </section>

        </Details>

        <details className="vf-details" data-testid="verified-details">
          <summary>
            <span className="vf-details__title">完整研究与各项检验</span>
            <span className="vf-muted">检验门槛、分段表现、危机表与原始说明</span>
          </summary>
          <div className="vf-details__body">
            {paused && <p className="vf-muted">以下为历史研究原文，仅供追溯当时的判定。</p>}
            {(item.id === 'sector' || item.id === 'tilt') && <DailyRecheck tab={item.id} />}
            <item.Component />
          </div>
        </details>
      </div>

      <Details foldId="glance" ref={glance} id="verified-glance-title" className="vf-glance" data-testid="verified-glance">
        <summary>
          <span className="vf-glance__title">完整对照表（{VERIFIED.length} 项）</span>
          <span className="vf-muted">用途、历史复算、历史排名及登记核对情况，逐项并排</span>
        </summary>
        <TableWrap label="通过检验的策略一览">
          <table className="cs-table vf-table">
            <thead>
              <tr><th scope="col">策略</th><th scope="col">按新目标</th><th scope="col">历史排名</th><th scope="col">解决什么</th><th scope="col">建议状态</th></tr>
            </thead>
            <tbody>
              {VERIFIED.map(x => (
                <tr key={x.id} className={x.id === tab ? 'vf-self' : undefined}>
                  <th scope="row">
                    <button type="button" className="vf-link" aria-current={x.id === tab ? 'true' : undefined} onClick={() => selectTab(x.id)}>{x.label}</button>
                    <span className="vf-muted"> {x.ledger}</span>
                  </th>
                  <td data-testid={`verified-glance-obj-${x.id}`}>
                    <VfObjPill status={x.obj.status} />
                    <span className="vf-muted-inline"> {shortDelta(x.obj)}</span>
                  </td>
                  <td><VfTierPill rank={x.obj.rank} /></td>
                  <td>{x.role}</td>
                  <td>{issues.get(x.id) ? <span className="vf-tag vf-tag--wait">暂停建议</span> : <span className={`vf-tag vf-tag--${adviceTone(x.id)}`}>{x.adviceTag}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </Details>

      <footer className="cs-footer" role="note">
        <p>
          每项都先写预注册、再计算，并有独立第二实现核对；没通过或结论不确定的研究见 <Link to="/invest/strategy-lab">研究中</Link>，现行规则见 <Link to="/invest/strategy/spec">策略说明书</Link>；多市场因子挖掘见 <Link to="/invest/factor-lab">因子实验室</Link>。
        </p>
        <p>历史统计，不构成买卖建议。</p>
      </footer>
    </Page>
  )
}
