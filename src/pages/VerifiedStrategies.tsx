import React, { useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { LeadText, Page, TableWrap } from '../components/ui'
import { PageTabs } from '../components/ui/PageTabs'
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
import { VERIFIED_OVERVIEW } from '../features/strategy-lab/verified-overview'
import { VERIFIED as verifiedItems, type VerifiedItem, type VerifiedTab } from './VerifiedStrategies.data'
import { VerifiedObjectiveCard, VerifiedObjectiveLead, VfObjPill, VfTierPill, byTier, shortDelta, verifiedObjective, type VfGroup } from './VerifiedStrategies.objective'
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
  `这 ${VERIFIED.length} 项当初按各自的门槛通过了检验。按现在的标准，${groupCount('keep')} 项仍值得看、${groupCount('watch')} 项证据待补、${groupCount('skip')} 项不建议照做。` +
  '通过检验不等于写进仓位：它们都没有加入综合策略。每个页签先给按新标准的读数，再讲这是什么、优缺点、当时的建议和回测，完整研究放在最后。'

const isTab = (v: string | null): v is VerifiedTab => VERIFIED.some(x => x.id === v)

function Overview({ item }: { item: VerifiedItem }): JSX.Element {
  const o = VERIFIED_OVERVIEW[item.id]()
  return (
    <section className="ss-section vf-step" aria-labelledby="verified-overview-title" data-testid="verified-overview">
      <h2 id="verified-overview-title"><span className="vf-step__no">4</span>回测总览</h2>
      <p className="vf-muted">{o.window}</p>
      <TableWrap label={`${item.label}回测总览`}>
        <table className="cs-table vf-table">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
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
  const tab: VerifiedTab = isTab(paramTab) ? paramTab : DEFAULT_TAB
  const item = VERIFIED.find(x => x.id === tab) ?? VERIFIED[0]
  // 详情默认收起；带锚点进来（页内链接）时展开，方便定位
  const [openTab, setOpenTab] = useState<VerifiedTab | null>(location.hash ? tab : null)
  const detailsOpen = openTab === tab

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
        <LeadText className="cs-head__lead" data-testid="verified-lead">
          {VERIFIED_LEAD}{' '}
          <Link to="/invest/strategy-lab" data-testid="verified-lead-library">三篮怎么分，看研究库总览</Link>
        </LeadText>
        <TrioNav />
      </header>

      <VerifiedObjectiveLead items={VERIFIED} onPick={selectTab} />

      <section className="vf-glance" aria-labelledby="verified-glance-title" data-testid="verified-glance">
        <h2 id="verified-glance-title" className="vf-glance__title">{VERIFIED.length} 项一览</h2>
        <TableWrap label="通过检验的策略一览">
          <table className="cs-table vf-table">
            <thead>
              <tr><th scope="col">策略</th><th scope="col">按新目标</th><th scope="col">综合排名</th><th scope="col">解决什么</th><th scope="col">原来的建议</th></tr>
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
                  <td><span className={`vf-tag vf-tag--${x.id === 'refill' ? 'go' : x.id === 'mf' || x.id === 'etf-rotation' ? 'no' : 'wait'}`}>{x.adviceTag}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </section>

      <PageTabs<VerifiedTab>
        label="通过检验的策略"
        value={tab}
        onChange={selectTab}
        items={VERIFIED.map(x => ({ id: x.id, label: x.label }))}
      />

      <div className="ss-body lab-panel" role="tabpanel" aria-label={item.label} data-testid={`verified-panel-${tab}`}>
        <VerifiedObjectiveCard o={item.obj} />

        <section className="ss-section vf-step" aria-labelledby="verified-explain-title" data-testid="verified-explain">
          <h2 id="verified-explain-title"><span className="vf-step__no">1</span>这是什么</h2>
          <p className="ss-p">{item.explain}</p>
          <p className="vf-muted">登记编号 {item.ledger} · 解决：{item.role}</p>
        </section>

        <section className="ss-section vf-step" aria-labelledby="verified-pc-title">
          <h2 id="verified-pc-title"><span className="vf-step__no">2</span>优点与缺点</h2>
          <div className="vf-pc">
            <div className="vf-pc__col vf-pc__col--pro" data-testid="verified-pros">
              <h3>优点</h3>
              <ul className="ss-list">{item.pros.map(r => <li key={r}>{r}</li>)}</ul>
            </div>
            <div className="vf-pc__col vf-pc__col--con" data-testid="verified-why">
              <h3>缺点，也是没有加入综合策略的原因</h3>
              <ul className="ss-list">{item.reasons.map(r => <li key={r}>{r}</li>)}</ul>
            </div>
          </div>
        </section>

        <section className="ss-section vf-step" aria-labelledby="verified-advice-title" data-testid="verified-advice">
          <h2 id="verified-advice-title"><span className="vf-step__no">3</span>建议</h2>
          <div className="vf-advice">
            <p className="vf-advice__head"><span className={`vf-tag vf-tag--${item.id === 'refill' ? 'go' : item.id === 'mf' || item.id === 'etf-rotation' ? 'no' : 'wait'}`}>{item.adviceTag}</span></p>
            <p className="ss-p">{item.advice}</p>
            <p className="ss-p"><strong>影子记录：</strong>{item.shadow}</p>
            {item.id === 'refill' && <RefillShadowRecord />}
            <p className="vf-muted">现行仓位仍只按宏观攻守的档位定，股票部分仍买宽基。</p>
          </div>
        </section>

        <Overview item={item} />

        <details className="vf-details" open={detailsOpen} data-testid="verified-details"
          onToggle={e => { const open = (e.currentTarget as HTMLDetailsElement).open; setOpenTab(open ? tab : null) }}>
          <summary>
            <span className="vf-step__no">5</span>
            <span className="vf-details__title">完整研究与各项检验</span>
            <span className="vf-muted">{detailsOpen ? '收起' : '展开：每道门槛、分段、危机表与原始说明'}</span>
          </summary>
          <div className="vf-details__body">
            {(item.id === 'sector' || item.id === 'tilt') && <DailyRecheck tab={item.id} />}
            <item.Component />
          </div>
        </details>
      </div>

      <footer className="cs-footer" role="note">
        <p>
          每项都先写预注册、再计算，并有独立第二实现核对；没通过或结论不确定的研究见 <Link to="/invest/strategy-lab">研究中</Link>，现行规则见 <Link to="/invest/strategy/spec">策略说明书</Link>；多市场因子挖掘见 <Link to="/invest/factor-lab">因子实验室</Link>。
        </p>
        <p>历史统计，不构成买卖建议。</p>
      </footer>
    </Page>
  )
}
