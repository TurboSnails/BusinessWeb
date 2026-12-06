import React, { useEffect, useRef } from 'react'
import { Link, Navigate, useLocation, useNavigate, useNavigationType, useSearchParams } from 'react-router-dom'
import { LeadText, Page } from '../components/ui'
import { PageTabs } from '../components/ui/PageTabs'
import CryptoL039Study from '../features/strategy-lab/CryptoL039Study'
import DailyExecutionStudy from '../features/strategy-lab/DailyExecutionStudy'
import DefensiveTrendStudy from '../features/strategy-lab/DefensiveTrendStudy'
import DruckenmillerNote from '../features/strategy-lab/DruckenmillerNote'
import EffectiveStrategies from '../features/strategy-lab/EffectiveStrategies'
import EtfVolumeStudy from '../features/strategy-lab/EtfVolumeStudy'
import { LiquidityStudy, NasdaqSemisHeatStudy } from '../features/strategy-lab/HeatLiquidityStudies'
import LateCycleStudy from '../features/strategy-lab/LateCycleStudy'
import LateWarningStudy from '../features/strategy-lab/LateWarningStudy'
import MultiAssetStudy from '../features/strategy-lab/MultiAssetStudy'
import OptionHedgeStudy from '../features/strategy-lab/OptionHedgeStudy'
import OverfitAuditStudy from '../features/strategy-lab/OverfitAuditStudy'
import RadarVixStudy from '../features/strategy-lab/RadarVixStudy'
import { CountryMomentumStudy, HeatMoreStudy } from '../features/strategy-lab/RotationHeatStudies'
import Trend14Study from '../features/strategy-lab/Trend14Study'
import TrendMomentumStudy from '../features/strategy-lab/TrendMomentumStudy'
import TierSwitchStudy from '../features/strategy-lab/TierSwitchStudy'
import LiquidityDefenseStudy from '../features/strategy-lab/LiquidityDefenseStudy'
import RangeCompressionStudy from '../features/strategy-lab/RangeCompressionStudy'
import ResearchMap from '../features/strategy-lab/ResearchMap'
import StrategySummary from '../features/strategy-lab/StrategySummary'
import ObjectiveOverview from '../features/strategy-lab/ObjectiveOverview'
import StrategyRanking from '../features/strategy-lab/StrategyRanking'
import SpxQqqTiltStudy from '../features/strategy-lab/SpxQqqTiltStudy'
import StrategyMonitor, { MONITOR_RECORD_COUNT } from '../features/strategy-lab/StrategyMonitor'
import DeadCatBounceStudy from '../features/strategy-lab/DeadCatBounceStudy'
import DeadCatBounceUsStudy from '../features/strategy-lab/DeadCatBounceUsStudy'
import ThemePeCnStudy from '../features/strategy-lab/ThemePeCnStudy'
import EtfTimingConfirmStudy from '../features/strategy-lab/EtfTimingConfirmStudy'
import EtfTimingLowvolStudy from '../features/strategy-lab/EtfTimingLowvolStudy'
import EtfTimingPeriodsStudy from '../features/strategy-lab/EtfTimingPeriodsStudy'
import ErpTimingCnStudy from '../features/strategy-lab/ErpTimingCnStudy'
import DividendSpreadCycleStudy from '../features/strategy-lab/DividendSpreadCycleStudy'
import DividendSpreadVariantsStudy from '../features/strategy-lab/DividendSpreadVariantsStudy'
import LowvolCoreCnStudy from '../features/strategy-lab/LowvolCoreCnStudy'
import InsiderBuybackCnStudy from '../features/strategy-lab/InsiderBuybackCnStudy'
import HkShortSouthStudy from '../features/strategy-lab/HkShortSouthStudy'
import SectorRotationStudy from '../features/strategy-lab/SectorRotationStudy'
import SectorEarlyClimbStudy from '../features/strategy-lab/SectorEarlyClimbStudy'
import TrendStudy from '../features/strategy-lab/TrendStudy'
import VolConfirmStudy from '../features/strategy-lab/VolConfirmStudy'
import VolTargetStudy from '../features/strategy-lab/VolTargetStudy'
import WeeklyDecisionStudy from '../features/strategy-lab/WeeklyDecisionStudy'
import GsrSilverForwardStudy from '../features/strategy-lab/GsrSilverForwardStudy'
import StrategyOptimizeStudy from '../features/strategy-lab/StrategyOptimizeStudy'
import OptionsCalendarFrontierStudy from '../features/strategy-lab/OptionsCalendarFrontierStudy'
import CnSelectFrontierStudy from '../features/strategy-lab/CnSelectFrontierStudy'
import EtfHkCrossFrontierStudy from '../features/strategy-lab/EtfHkCrossFrontierStudy'
import CnTimingFrontierStudy from '../features/strategy-lab/CnTimingFrontierStudy'
import RotationFrontierStudy from '../features/strategy-lab/RotationFrontierStudy'
import VolDefenseFrontierStudy from '../features/strategy-lab/VolDefenseFrontierStudy'
import TrendFrontierStudy from '../features/strategy-lab/TrendFrontierStudy'
import LateCycleFrontierStudy from '../features/strategy-lab/LateCycleFrontierStudy'
import StaleScoringStudy from '../features/strategy-lab/StaleScoringStudy'
import BofaCssStudy from '../features/strategy-lab/BofaCssStudy'
import TierBufferStudy from '../features/strategy-lab/TierBufferStudy'
import ExecutionAuditCnStudy from '../features/strategy-lab/ExecutionAuditCnStudy'
import CrossMarketComboStudy from '../features/strategy-lab/CrossMarketComboStudy'
import DrawdownControlStudy from '../features/strategy-lab/DrawdownControlStudy'
import SellInMayIntlStudy from '../features/strategy-lab/SellInMayIntlStudy'
import CnUsAllocationStudy from '../features/strategy-lab/CnUsAllocationStudy'
import CnGoldLegStudy from '../features/strategy-lab/CnGoldLegStudy'
import SentimentUsStudy from '../features/strategy-lab/SentimentUsStudy'
import RotationGeneralizeStudy from '../features/strategy-lab/RotationGeneralizeStudy'
import AhRotationStudy from '../features/strategy-lab/AhRotationStudy'
import CnCtaStudy from '../features/strategy-lab/CnCtaStudy'
import EtfAdjustAuditStudy from '../features/strategy-lab/EtfAdjustAuditStudy'
import CbondDoubleLowStudy from '../features/strategy-lab/CbondDoubleLowStudy'
import PredictorZooUsStudy from '../features/strategy-lab/PredictorZooUsStudy'
import OptionIncomeUsStudy from '../features/strategy-lab/OptionIncomeUsStudy'
import RecentHealthStudy from '../features/strategy-lab/RecentHealthStudy'
import CanaryTaaStudy from '../features/strategy-lab/CanaryTaaStudy'
import TrendOffenseCnStudy from '../features/strategy-lab/TrendOffenseCnStudy'
import CalendarUsStudy from '../features/strategy-lab/CalendarUsStudy'
import OptionSentimentUsStudy from '../features/strategy-lab/OptionSentimentUsStudy'
import FactorSleeveUsStudy from '../features/strategy-lab/FactorSleeveUsStudy'
import MoneyCreditCnStudy from '../features/strategy-lab/MoneyCreditCnStudy'
import HkTimingStudy from '../features/strategy-lab/HkTimingStudy'
import OffenseDefenseRerankStudy from '../features/strategy-lab/OffenseDefenseRerankStudy'
import DefensiveSleeveStudy from '../features/strategy-lab/DefensiveSleeveStudy'
import DivergentCnSelectStudy from '../features/strategy-lab/DivergentCnSelectStudy'
import DivergentCnTimingStudy from '../features/strategy-lab/DivergentCnTimingStudy'
import DivergentVolStudy from '../features/strategy-lab/DivergentVolStudy'
import DivergentRotationStudy from '../features/strategy-lab/DivergentRotationStudy'
import DivergentLateCycleStudy from '../features/strategy-lab/DivergentLateCycleStudy'
import DivergentTrendStudy from '../features/strategy-lab/DivergentTrendStudy'
import TrioNav from '../features/combined-strategy/TrioNav'
import { labCardObjectives } from '../features/strategy-lab/data/lab-card-objective'
import { OBJ_STATUS_LABEL, pp } from '../features/strategy-lab/data/objective-rescore'
import { LAB_STUDIES as labStudies, TAB_LABEL, TAB_ORDER, type LabStudy as LabStudyData, type LabTab, type Status, type StudyTab } from './StrategyLab.data'
import '../styles/combined-strategy.css'
import '../styles/strategy-spec.css'
import '../styles/strategy-lab.css'
import '../styles/strategy-lab-tabs.css'

export type { LabTab } from './StrategyLab.data'

export const STRATEGY_LAB_LEAD =
  '每一项研究的完整记录都在这里：分类页签里是结论不确定、没通过或部分成立的研究；通过检验的策略单独放在「通过检验」页；「全部汇总」把所有研究（含已采用、已通过）按能不能用列在一起，「研究地图」看哪些方向做过、哪些还空着。这一页不影响仓位，仓位以综合策略和策略说明书为准。文中「L-0xx」是本站研究登记簿的编号，同一编号在说明书、研究中、通过检验三页指同一次检验。'

/** 已移到「通过检验」页的研究：旧锚点跳过去。板块轮动已同时放回「研究中 · 轮动」，不再从这里跳走。 */
const MOVED: Record<string, string> = {
  'lab-defensive-tilt': '/invest/verified?tab=tilt',
  'lab-strategy-optimize-r2': '/invest/verified?tab=refill',
  'lab-etf-rotation-cn': '/invest/verified?tab=etf-rotation',
  'lab-calendar-cn': '/invest/verified?tab=calendar-cn',
  'lab-hk-dividend': '/invest/verified?tab=hk-dividend',
  'lab-three-market-sizing': '/invest/verified?tab=three-market',
}

export interface LabGroup {
  id: string
  label: string
  /** 可选的一句话说明，显示在分组标题下 */
  note?: string
}

/** 每个页签内的子分组；页面按这里的顺序分组显示，组内按 LAB_STUDIES 的顺序 */
export const LAB_GROUPS: Record<StudyTab, LabGroup[]> = {
  audit: [{ id: 'rules', label: '现行规则审计' }],
  late: [
    { id: 'heat', label: '过热与拥挤读数' },
    { id: 'signal', label: '预警信号与新指标' },
    { id: 'case', label: '案例核查' },
  ],
  trend: [
    { id: 'ma', label: '均线破位' },
    { id: 'speed', label: '执行频率与刹车' },
    { id: 'hedge', label: '期权保护' },
    { id: 'other', label: '其他资产', note: '单独研究其他资产自身的择时，与美股仓位规则无关。' },
  ],
  vol: [
    { id: 'cap', label: '调低上限与波动目标' },
    { id: 'lever', label: '加仓与杠杆', note: '什么时候把美股加到 1 倍以上（最多 1.3 倍）。' },
    { id: 'panic', label: '恐慌择时' },
    { id: 'assets', label: '多资产与防守部分' },
    { id: 'stock', label: '个股回避', note: '美股个股池：剔除特定股票能否降低股票池的波动；数据只含现在仍上市的股票。' },
  ],
  rotate: [
    { id: 'sector', label: '板块动量' },
    { id: 'industry', label: '按档位切换行业' },
    { id: 'multi', label: '多资产轮动' },
    { id: 'country', label: '跨国轮动' },
  ],
  cn: [
    { id: 'timing', label: '择时与仓位' },
    { id: 'select', label: '选股、行业与防守资产' },
  ],
}

export interface LabStudy extends LabStudyData {
  Component: () => JSX.Element
}

const studyComponents = {
  'lab-overfit-audit': OverfitAuditStudy,
  'lab-offense-defense-rerank': OffenseDefenseRerankStudy,
  'lab-recent-health': RecentHealthStudy,
  'lab-etf-adjust-audit': EtfAdjustAuditStudy,
  'lab-execution-audit-cn': ExecutionAuditCnStudy,
  'lab-heat-more': HeatMoreStudy,
  'lab-nasdaq-semis': NasdaqSemisHeatStudy,
  'lab-liquidity': LiquidityStudy,
  'lab-predictor-zoo-us': PredictorZooUsStudy,
  'lab-late-cycle-frontier': LateCycleFrontierStudy,
  'lab-late-warning': LateWarningStudy,
  'lab-divergent-late-cycle': DivergentLateCycleStudy,
  'lab-radar-vix': RadarVixStudy,
  'lab-stale-scoring': StaleScoringStudy,
  'lab-druckenmiller': DruckenmillerNote,
  'lab-trend-frontier': TrendFrontierStudy,
  'lab-divergent-trend': DivergentTrendStudy,
  'lab-trend-14': Trend14Study,
  'lab-option-hedge': OptionHedgeStudy,
  'lab-trend': TrendStudy,
  'lab-weekly-decision': WeeklyDecisionStudy,
  'lab-late-cycle': LateCycleStudy,
  'lab-daily-execution': DailyExecutionStudy,
  'lab-tier-buffer': TierBufferStudy,
  'lab-hk-short-south': HkShortSouthStudy,
  'lab-crypto-l039': CryptoL039Study,
  'lab-defensive-trend': DefensiveTrendStudy,
  'lab-vol-confirm': VolConfirmStudy,
  'lab-calendar-us': CalendarUsStudy,
  'lab-sell-in-may-intl': SellInMayIntlStudy,
  'lab-options-calendar-frontier': OptionsCalendarFrontierStudy,
  'lab-strategy-optimize': StrategyOptimizeStudy,
  'lab-factor-sleeve-us': FactorSleeveUsStudy,
  'lab-defensive-sleeve': DefensiveSleeveStudy,
  'lab-canary-taa': CanaryTaaStudy,
  'lab-vol-defense-frontier': VolDefenseFrontierStudy,
  'lab-option-sentiment-us': OptionSentimentUsStudy,
  'lab-sentiment-us': SentimentUsStudy,
  'lab-option-income-us': OptionIncomeUsStudy,
  'lab-multi-asset': MultiAssetStudy,
  'lab-vol-target': VolTargetStudy,
  'lab-drawdown-control': DrawdownControlStudy,
  'lab-sector-rotation': SectorRotationStudy,
  'lab-sector-early-climb': SectorEarlyClimbStudy,
  'lab-divergent-rotation': DivergentRotationStudy,
  'lab-rotation-frontier': RotationFrontierStudy,
  'lab-tier-switch': TierSwitchStudy,
  'lab-divergent-vol': DivergentVolStudy,
  'lab-gsr-silver-forward': GsrSilverForwardStudy,
  'lab-bofa-css': BofaCssStudy,
  'lab-spx-qqq-tilt': SpxQqqTiltStudy,
  'lab-trend-momentum': TrendMomentumStudy,
  'lab-country-momentum': CountryMomentumStudy,
  'lab-cross-market-combo': CrossMarketComboStudy,
  'lab-range-compression': RangeCompressionStudy,
  'lab-liquidity-defense': LiquidityDefenseStudy,
  'lab-divergent-cn-timing': DivergentCnTimingStudy,
  'lab-money-credit-cn': MoneyCreditCnStudy,
  'lab-cn-timing-frontier': CnTimingFrontierStudy,
  'lab-hk-timing': HkTimingStudy,
  'lab-ah-rotation': AhRotationStudy,
  'lab-cn-us-allocation': CnUsAllocationStudy,
  'lab-dead-cat-bounce': DeadCatBounceStudy,
  'lab-theme-pe-cn': ThemePeCnStudy,
  'lab-etf-timing-confirm': EtfTimingConfirmStudy,
  'lab-etf-timing-lowvol': EtfTimingLowvolStudy,
  'lab-trend-offense-cn': TrendOffenseCnStudy,
  'lab-rotation-generalize': RotationGeneralizeStudy,
  'lab-etf-hk-cross-frontier': EtfHkCrossFrontierStudy,
  'lab-etf-timing-periods': EtfTimingPeriodsStudy,
  'lab-dividend-spread-variants': DividendSpreadVariantsStudy,
  'lab-dividend-spread-cycle': DividendSpreadCycleStudy,
  'lab-erp-timing-cn': ErpTimingCnStudy,
  'lab-lowvol-core-cn': LowvolCoreCnStudy,
  'lab-insider-buyback-cn': InsiderBuybackCnStudy,
  'lab-divergent-cn-select': DivergentCnSelectStudy,
  'lab-cbond-double-low': CbondDoubleLowStudy,
  'lab-cn-cta': CnCtaStudy,
  'lab-cn-gold-leg': CnGoldLegStudy,
  'lab-cn-select-frontier': CnSelectFrontierStudy,
  'lab-etf-volume': EtfVolumeStudy,
  'lab-dead-cat-bounce-us': DeadCatBounceUsStudy,
} satisfies Record<(typeof labStudies)[number]['id'], LabStudy['Component']>

export const LAB_STUDIES: LabStudy[] = labStudies.map(study => ({ ...study, Component: studyComponents[study.id] }))

const isTab = (v: string | null): v is LabTab => v != null && (TAB_ORDER as string[]).includes(v)
/** 已合并进其他卡片的旧锚点 → 现在所在的卡片（锚点仍落在卡片内对应的那一行） */
const MERGED: Record<string, string> = {
  'lab-gsr-vix': 'lab-gsr-silver-forward',
  'lab-gsr-vix-event': 'lab-gsr-silver-forward',
  'lab-gsr-half-silver': 'lab-gsr-silver-forward',
}
/** 按新目标（2026-12-06 复算）：有可打分候选的卡片 → 最好的候选与候选数 */
export const CARD_OBJECTIVE = labCardObjectives(MERGED)

/** 卡片上的「按新目标」小标：只给有可打分候选的研究；原来的状态标签不变 */
function ObjChip({ id }: { id: string }): JSX.Element | null {
  const o = CARD_OBJECTIVE.get(id)
  if (!o) return null
  const c = o.best
  return (
    <span
      className="lab-obj"
      data-obj={c.status}
      data-testid={`lab-obj-${id}`}
      title={`按新目标复算（只是描述，不改原结论）：${o.total > 1 ? `最好的 ${c.key}，` : ''}对${c.hold.label} Δ年化 ${pp(c.dR)}、Δ回撤 ${pp(c.dD)} 个百分点`}
    >
      按新目标 {OBJ_STATUS_LABEL[c.status]}{o.total > 1 ? ` · ${o.total} 个候选` : ''}
    </span>
  )
}

const studyTab = (id: string): LabTab | null => (id === 'lab-v01' ? 'overview' : LAB_STUDIES.find(s => s.id === (MERGED[id] ?? id))?.tab ?? null)
const groupLabel = (s: LabStudy): string => LAB_GROUPS[s.tab].find(g => g.id === s.group)?.label ?? ''

/** 有效的排前面：通过 → 部分成立 → 审计 / 核查 → 不通过 */
const STATUS_RANK: Record<Status, number> = { pass: 0, partial: 1, note: 2, fail: 3 }
export const isFailed = (s: LabStudy): boolean => s.status === 'fail'
const byStatus = (a: LabStudy, b: LabStudy): number => STATUS_RANK[a.status] - STATUS_RANK[b.status]

/** 页签内按子分组排好的研究；空分组不出现。组内有效的在前；有有效研究的分组排在全是不通过的分组前面 */
export function groupedStudies(tab: StudyTab): Array<LabGroup & { studies: LabStudy[] }> {
  const groups = LAB_GROUPS[tab]
    .map(g => ({ ...g, studies: LAB_STUDIES.filter(s => s.tab === tab && s.group === g.id).sort(byStatus) }))
    .filter(g => g.studies.length > 0)
  return [...groups.filter(g => g.studies.some(s => !isFailed(s))), ...groups.filter(g => g.studies.every(isFailed))]
}

function FailedStudies({ id, count, children }: {
  id: string; count: number; children: React.ReactNode
}): JSX.Element {
  return (
    <section id={id} className="lab-fails" aria-labelledby={`${id}-title`} data-testid={id}>
      <h3 id={`${id}-title`} className="lab-fails__summary lab-fails__title">
        <span className="lab-pill" data-status="fail">不通过</span>{' '}
        {count} 项
      </h3>
      <div className="lab-fails__body">{children}</div>
    </section>
  )
}

function StudyCard({ study, onOpen }: { study: LabStudy; onOpen(): void }): JSX.Element {
  return (
    <li className="lab-rcard" data-status={study.status}>
      <button type="button" className="lab-rcard__btn" onClick={onOpen} data-testid={`lab-card-${study.id}`}>
        <span className="lab-rcard__meta">
          <span className="lab-pill" data-status={study.status}>{study.statusText}</span>
          <ObjChip id={study.id} />
          <span className="lab-rcard__date">{study.date}</span>
          <span className="lab-rcard__tab">{TAB_LABEL[study.tab]} · {groupLabel(study)}</span>
        </span>
        <span className="lab-rcard__title">{study.title}</span>
        <span className="lab-rcard__summary">{study.summary}</span>
        <span className="lab-rcard__go" aria-hidden="true">查看 →</span>
      </button>
    </li>
  )
}

export default function StrategyLab(): JSX.Element {
  const [params] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  const navType = useNavigationType()
  const panelRef = useRef<HTMLDivElement | null>(null)
  const hashId = decodeURIComponent(location.hash.slice(1))
  // 指向具体研究的锚点（旧链接 #lab-xxx）优先，其次 ?tab=，默认总览
  const paramTab = params.get('tab')
  const tab: LabTab = studyTab(hashId) ?? (isTab(paramTab) ? paramTab : 'overview')

  // 切页签、点卡片、页内跳转都新增历史条目，返回键回到上一个页签；只有旧链接跳转（下方 MOVED）用 replace
  const go = (next: LabTab, id?: string): void => {
    const search = next === 'overview' ? '' : `?tab=${next}`
    const hash = id ? `#${id}` : ''
    const same = search === location.search && hash === location.hash
    navigate({ search, hash }, { replace: same })
  }

  useEffect(() => {
    // 返回 / 前进时由 ScrollManager 恢复该条目原来的位置，这里不滚
    if (navType === 'POP') return
    // 有锚点就滚到那项研究；只切页签时，若页签已滚出视口，回到页签处
    const frame = requestAnimationFrame(() => {
      const target = hashId ? document.getElementById(hashId) : null
      if (target) { target.scrollIntoView?.({ behavior: 'smooth', block: 'start' }); return }
      const top = panelRef.current?.getBoundingClientRect().top ?? 0
      if (top < 0) window.scrollTo({ top: window.scrollY + top - 120, behavior: 'smooth' })
    })
    return () => cancelAnimationFrame(frame)
    // navType 随同一次导航变化，不单独触发
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, hashId])

  // 旧 ?tab=sector 链到轮动页的板块动量分组
  if (paramTab === 'sector' && !hashId) {
    return <Navigate to="/invest/strategy-lab?tab=rotate#lab-sector-rotation" replace />
  }
  const moved = MOVED[hashId] || null
  const groups = tab === 'overview' || tab === 'monitor' || tab === 'map' || tab === 'summary' || tab === 'rank' ? [] : groupedStudies(tab)
  const inTabCount = groups.reduce((n, g) => n + g.studies.length, 0)
  const latest = [...LAB_STUDIES].sort((a, b) => b.date.localeCompare(a.date))
  const latestKept = latest.filter(s => !isFailed(s))
  const latestFailed = latest.filter(isFailed)
  if (moved) return <Navigate to={moved} replace />

  return (
    <Page className="cs-page ss-page lab-page">
      <header className="page-head cs-head">
        <h1>研究中</h1>
        <LeadText className="cs-head__lead" data-testid="lab-lead">{STRATEGY_LAB_LEAD}</LeadText>
        <TrioNav />
      </header>

      <PageTabs<LabTab>
        label="研究分类"
        value={tab}
        onChange={next => go(next)}
        items={TAB_ORDER.map(id => {
          const n = id === 'monitor' ? MONITOR_RECORD_COUNT : LAB_STUDIES.filter(s => s.tab === id).length
          return { id, label: id === 'overview' || id === 'map' || id === 'summary' || id === 'rank' ? TAB_LABEL[id] : `${TAB_LABEL[id]} · ${n}` }
        })}
      />

      <div className="ss-body lab-panel" ref={panelRef} role="tabpanel" aria-label={TAB_LABEL[tab]} data-testid={`lab-panel-${tab}`}>
        {tab === 'monitor' ? <StrategyMonitor /> : tab === 'map' ? <ResearchMap /> : tab === 'summary' ? <StrategySummary /> : tab === 'rank' ? <StrategyRanking /> : tab === 'overview' ? (
          <>
            <ObjectiveOverview />
            <section className="lab-overview" aria-labelledby="lab-start-title" data-testid="lab-start">
              <h2 id="lab-start-title" className="lab-overview__title">先看这两页</h2>
              <p className="lab-overview__hint">研究有上百项，拿来投资时最有用的是这两页：哪些策略靠得住，以及正在前推的记录走到哪了。</p>
              <ol className="lab-rcards">
                <li className="lab-rcard">
                  <button type="button" className="lab-rcard__btn" onClick={() => go('rank')} data-testid="lab-start-rank">
                    <span className="lab-rcard__title">综合排名</span>
                    <span className="lab-rcard__summary">全部策略先按新目标是否过线、再按证据与能否照做排成基准 / A / B / C / D 五档，每行附按新目标的一句话、关键数字与出处，并给出股票 80% 的示例组合。</span>
                    <span className="lab-rcard__go" aria-hidden="true">查看 →</span>
                  </button>
                </li>
                <li className="lab-rcard">
                  <button type="button" className="lab-rcard__btn" onClick={() => go('monitor')} data-testid="lab-start-monitor">
                    <span className="lab-rcard__title">监控</span>
                    <span className="lab-rcard__summary">{MONITOR_RECORD_COUNT} 条影子 / 前推记录是否按时更新、离判定还差什么、哪天复核。历史只能证伪，是否成立看这里的新数据。</span>
                    <span className="lab-rcard__go" aria-hidden="true">查看 →</span>
                  </button>
                </li>
              </ol>
            </section>
            <section className="lab-overview" aria-labelledby="lab-all-title">
              <h2 id="lab-all-title" className="lab-overview__title">全部研究</h2>
              <p className="lab-overview__hint">通过、部分成立、审计与核查的在上，不通过的在下，各自按日期从新到旧。点卡片看完整研究。</p>
              <div data-testid="lab-cards">
                <ol className="lab-rcards">
                  {latestKept.map(s => <StudyCard key={s.id} study={s} onOpen={() => go(s.tab, s.id)} />)}
                </ol>
                {latestFailed.length > 0 ? (
                  <FailedStudies id="lab-fails-overview" count={latestFailed.length}>
                    <ol className="lab-rcards">
                      {latestFailed.map(s => <StudyCard key={s.id} study={s} onOpen={() => go(s.tab, s.id)} />)}
                    </ol>
                  </FailedStudies>
                ) : null}
              </div>
            </section>
            <EffectiveStrategies />
          </>
        ) : (
          <>
            {inTabCount > 1 ? (
              <nav className="lab-jump" aria-label="本页研究">
                {groups.map(g => (
                  <div key={g.id} className="lab-jump__group">
                    <span className="lab-jump__label">{g.label}</span>
                    {g.studies.map(s => (
                      <button key={s.id} type="button" className="lab-jump__btn" onClick={() => go(tab, s.id)}>
                        <span className="lab-pill" data-status={s.status}>{s.statusText}</span>{' '}
                        {s.title}
                        {CARD_OBJECTIVE.has(s.id) ? <>{' '}<ObjChip id={s.id} /></> : null}
                      </button>
                    ))}
                  </div>
                ))}
              </nav>
            ) : null}
            {groups.map(g => {
              const headId = `lab-group-${tab}-${g.id}`
              const failed = g.studies.filter(isFailed)
              return (
                <section key={g.id} className="lab-group" aria-labelledby={headId} data-testid={headId}>
                  <header className="lab-group__head">
                    <h2 id={headId} className="lab-group__title">
                      {g.label}
                      <span className="lab-group__count">{g.studies.length} 项</span>
                    </h2>
                    {g.note ? <p className="lab-group__note">{g.note}</p> : null}
                  </header>
                  {g.studies.filter(s => !isFailed(s)).map(({ id, Component }) => <Component key={id} />)}
                  {failed.length > 0 ? (
                    <FailedStudies id={`lab-fails-${tab}-${g.id}`} count={failed.length}>
                      {failed.map(({ id, Component }) => <Component key={id} />)}
                    </FailedStudies>
                  ) : null}
                </section>
              )
            })}
          </>
        )}
      </div>

      <footer className="cs-footer" role="note">
        <p>
          每项研究先写预注册、再计算；通过门槛的移到「通过检验」页，多数只进入影子跟踪（证据不够强的不建），写入正式规则要另行检验并由你决定。
          {' '}<Link to="/invest/strategy/spec">策略说明书</Link>{' · '}<Link to="/invest/factor-lab">因子实验室</Link>
        </p>
        <p>历史统计，不构成买卖建议。</p>
      </footer>
    </Page>
  )
}
