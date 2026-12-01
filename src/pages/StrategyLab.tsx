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
import '../styles/combined-strategy.css'
import '../styles/strategy-spec.css'
import '../styles/strategy-lab.css'
import '../styles/strategy-lab-tabs.css'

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

export type LabTab = 'overview' | 'summary' | 'rank' | 'audit' | 'late' | 'trend' | 'vol' | 'rotate' | 'cn' | 'map' | 'monitor'
type Status = 'pass' | 'partial' | 'fail' | 'note'

type StudyTab = Exclude<LabTab, 'overview' | 'monitor' | 'map' | 'summary' | 'rank'>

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

export interface LabStudy {
  id: string
  tab: StudyTab
  /** LAB_GROUPS[tab] 里的分组 id */
  group: string
  title: string
  date: string
  status: Status
  statusText: string
  summary: string
  Component: () => JSX.Element
}

/** 全部研究，按页签分组；同一页签内的顺序就是页面上的顺序 */
export const LAB_STUDIES: LabStudy[] = [
  { id: 'lab-overfit-audit', tab: 'audit', group: 'rules', title: '现行规则的过拟合审计', date: '2026-11-26', status: 'note', statusText: '审计', summary: '算上试过的 86 种写法，不能排除优势来自挑选；参数过拟合风险高；整类宏观写法仍有显著好于恒定仓位的。规则不变，预期打折。', Component: OverfitAuditStudy },
  { id: 'lab-offense-defense-rerank', tab: 'audit', group: 'rules', title: '按「攻守二选一」重新排一遍已经算过的策略', date: '2026-11-30', status: 'note', statusText: '描述（不判定）', summary: '把 135 行已经算过的候选和探索按新口径（进攻或防守一边明显占优、另一边差不多）重新比了一遍，不重算收益、不改任何原判定。不借钱的写法里进攻型够格 29 行、防守型 14 行、两边都够 5 行；美股进攻型大多用到同一个模块（现金放管理期货）。挑出 3 条值得建前推记录的线索：管理期货补位、A 股跌停潮半仓、A 股红利低波替代。', Component: OffenseDefenseRerankStudy },
  { id: 'lab-recent-health', tab: 'audit', group: 'rules', title: '在用规则近期体检：最近还管不管用？', date: '2026-11-30', status: 'note', statusText: '描述（不判定）', summary: '12 条正在用或正在跟踪的规则，用 2015、2020、2023 年起的数据各和自己的对照比一遍：仍有效 7 条、减弱 2 条、已失效 3 条。现行综合策略防守还在但每年少赚 3.7 个百分点；谷底回补对现行仍多 2 个百分点；管理期货补位只剩零头；M13、板块轮动、防守倾斜最近都不管用了。不改任何原结论。', Component: RecentHealthStudy },
  { id: 'lab-etf-adjust-audit', tab: 'audit', group: 'rules', title: 'ETF 复权口径审计：前复权算错的收益要不要紧？', date: '2026-11-30', status: 'note', statusText: '审计（描述）', summary: '东财、腾讯的前复权是「减分红」，早年和分红多的 ETF 收益被放大；后复权是「加分红」，后期收益被压小。按分红比例复权重算：没有结论翻转；朋友择时分时段的规则年化中位约低 1 个百分点，Train 长历史 2021 年起约高 2 个百分点、单只 ETF 普遍要重算；影子运行今天的读数完全不受影响。', Component: EtfAdjustAuditStudy },
  { id: 'lab-execution-audit-cn', tab: 'audit', group: 'rules', title: 'A 股前推规则实盘能不能照做：涨跌停、停牌、费用、冲击要打多少折？', date: '2026-11-30', status: 'note', statusText: '审计（描述）', summary: 'ETF 择时、可转债双低、跌停潮半仓、五月卖出按实盘成交重算（涨跌停和停牌顺延、佣金万 2.5 最低 5 元、按成交额估冲击、指数换成沪深 300 ETF）：相对对照的方向都没有变坏，折扣每年不超过 0.7 个百分点；转债双低成本比原假设低，但停牌债会卖不掉（2025 年普利转债少 3.6 个百分点）。资金放大 10 倍后 ETF 择时和转债双低每年少 3 个百分点以上。', Component: ExecutionAuditCnStudy },
  { id: 'lab-heat-more', tab: 'late', group: 'heat', title: '更多过热读数：小盘、港股、A 股、能源、金融与 49 个行业', date: '2026-11-26', status: 'fail', statusText: '没有预测力', summary: '罗素 2000、恒生、上证远高于均线，能源、金融占比偏高，之后一年都不更差；49 个行业一起看也不显著。作为展示指标加入雷达。', Component: HeatMoreStudy },
  { id: 'lab-nasdaq-semis', tab: 'late', group: 'heat', title: '纳斯达克与半导体的超配 / 过热读数', date: '2026-11-26', status: 'fail', statusText: '没有预测力', summary: '纳指、半导体过热或拥挤之后一年并没有更差；四种口径都没有预测力，作为展示指标加入雷达。', Component: NasdaqSemisHeatStudy },
  { id: 'lab-liquidity', tab: 'late', group: 'signal', title: '流动性能不能加进宏观攻守', date: '2026-11-26', status: 'fail', statusText: '不采用', summary: '政策流动性已在规则里；再加实际 M2 或美联储净流动性，规则反而变差。', Component: LiquidityStudy },
  { id: 'lab-predictor-zoo-us', tab: 'late', group: 'signal', title: '几十个预测变量合起来，能不能帮综合策略升降一档（美股）', date: '2026-11-30', status: 'fail', statusText: '不通过', summary: '把估值、利率、利差、通胀与均线等 22 个读数各自预测下个月收益再取平均（文献里最稳的「组合预测」）：1950–2014 年确实比历史平均准一点，2015–2025 年也失效了。偏高时升一档年化 10.79%（现行 9.94%），只多 0.85 个百分点、回撤还深 3.61 个百分点；偏低时降一档回撤只浅 1.27 个百分点，晚一个月就没效果。两个都不通过，综合策略不改。', Component: PredictorZooUsStudy },
  { id: 'lab-late-warning', tab: 'late', group: 'signal', title: '牛市后期多维预警', date: '2026-11-26', status: 'fail', statusText: '不通过', summary: '利差走阔、VIX 放大、新高变少、防守轮动、大盘停滞，7 种写法都不通过：这些现象多在回调开始后才凑齐。', Component: LateWarningStudy },
  { id: 'lab-divergent-late-cycle', tab: 'late', group: 'signal', title: '牛市后期 / 过热 / 预警反过来用：发散再研究', date: '2026-11-30', status: 'fail', statusText: '不通过', summary: '把预警反过来用：裂缝不亮、趋势向上时满仓，年化 10.55%；再加「破位且裂缝 ≥ 3 时降到三成」10.25%；都没超过持有标普的 11.09%（回撤 −25.3% 对 −49.0%），8 道门槛都只过 1 道。不看裂缝、只看趋势反而 11.29%：裂缝连当「全清确认」都在帮倒忙，跌破均线且裂缝凑齐时多是恐慌底部。试了 9 个新点子、22 个探索写法，没有找到更好的；不改仓位规则。', Component: DivergentLateCycleStudy },
  { id: 'lab-radar-vix', tab: 'late', group: 'signal', title: '雷达加企业利差与 VIX 变化趋势', date: '2026-11-26', status: 'fail', statusText: '不通过', summary: '两种计分写法验证期都更差；VIX 变化趋势改为只展示。', Component: RadarVixStudy },
  { id: 'lab-stale-scoring', tab: 'late', group: 'signal', title: '数据过期了还算不算分：低频指标超期不计分', date: '2026-12-01', status: 'fail', statusText: '不采用', summary: '正常发布节奏下 1973–2026 年一个月都不会超期，回测完全相同；模拟数据源停更 12 个月，「过期就不计分」热度判错 18.8%，沿用旧值只有 7.1%。雷达计分不改，过期只在页面写清楚。', Component: StaleScoringStudy },
  { id: 'lab-druckenmiller', tab: 'late', group: 'case', title: '德鲁肯米勒「逃顶」核查', date: '2026-11-26', status: 'note', statusText: '核查', summary: '只对了一半：公开说不做多股票时，标普已从高点回落约 6%。', Component: DruckenmillerNote },
  { id: 'lab-divergent-trend', tab: 'trend', group: 'ma', title: '趋势 / 防下跌族发散再研究：均线改成「管杠杆」、快速回场、只在擅长环境启用等 12 个新点子', date: '2026-11-30', status: 'fail', statusText: '不通过（不稳定）', summary: '按预注册没有找到比现行规则更好的写法。最接近的是「趋势管杠杆」（站上十个月均线 1.3 倍、跌破 0.5 倍）：1973–2026 年年化 12.15%，持有标普 11.09%，M13 11.54%；回撤 −32.4%，持有 −49.0%，M13 −26.0%。七道门槛过六道，只差时点安慰剂（Holm p 0.119），记为不稳定。「M13 + 快速回场」比 M13 更差，随机解除破位都比它好（p 0.994）。探索里「只在宏观偏防守时才听均线」最好看，但只能探索。不改仓位规则。', Component: DivergentTrendStudy },
  { id: 'lab-trend-14', tab: 'trend', group: 'ma', title: '十个月均线：14 国确认检验', date: '2026-11-26', status: 'fail', statusText: '不通过', summary: '14 国全部少跌、时机显著，但只少跌约 3.5%，全周期一半赚一半亏，晚一个月执行就亏；退路改为只保留上限。', Component: Trend14Study },
  { id: 'lab-option-hedge', tab: 'trend', group: 'hedge', title: '期权保护能否更便宜地防急跌', date: '2026-11-26', status: 'partial', statusText: '部分成立', summary: '每月买看跌急跌里少亏约 23%，但同等少亏下和直接降仓一样贵；零成本领口不起作用。', Component: OptionHedgeStudy },
  { id: 'lab-trend', tab: 'trend', group: 'ma', title: '趋势防下跌：1872–1934 年确认检验', date: '2026-11-26', status: 'partial', statusText: '部分成立', summary: '现行十个月均线和破位封顶 50% 在 8 次大跌里都全部少跌，统计上不显著；规则不变，破位封顶进影子记录。', Component: TrendStudy },
  { id: 'lab-weekly-decision', tab: 'trend', group: 'speed', title: '综合策略每周定档，对比现行按月', date: '2026-11-28', status: 'note', statusText: '只描述', summary: '1959–1972 年按周换档更多、反复更多，收益与回撤和按月只差零点几个百分点；缺周度数据、检验力低，不构成证据，维持按月。', Component: WeeklyDecisionStudy },
  { id: 'lab-late-cycle', tab: 'trend', group: 'speed', title: '牛市后段到回调：月中刹车', date: '2026-11-25', status: 'fail', statusText: '不通过', summary: '策略只对宏观先转差的下跌有用；4 种按日刹车都不通过。', Component: LateCycleStudy },
  { id: 'lab-daily-execution', tab: 'trend', group: 'speed', title: '宏观攻守能不能按日执行', date: '2026-11-25', status: 'fail', statusText: '不通过', summary: '按日执行更差，维持按月。', Component: DailyExecutionStudy },
  { id: 'lab-tier-buffer', tab: 'trend', group: 'speed', title: '档位缓冲带：让仓位档位少来回翻，值不值得', date: '2026-12-01', status: 'fail', statusText: '不通过', summary: '综合分加 0.10 的缓冲，每年调档从 3.91 次降到 2.81 次，但 1987 年股灾前没及时降档，最大回撤从 −20.06% 变成 −24.57%；省下的成本每年约 2 个基点。不通过，综合策略不改。', Component: TierBufferStudy },
  { id: 'lab-hk-short-south', tab: 'cn', group: 'timing', title: '港股卖空持仓急升时降仓（盈富基金）：历史核对', date: '2026-11-28', status: 'fail', statusText: '不通过', summary: '不通过：证监会淡仓 4 周急升就把盈富降到半仓 8 周，波动比同平均仓位低 5%（0.947，门槛 0.97）但夏普更低；回撤更浅几乎全部来自 2021–2022 年一段，2023-11 以后反而波动更大、回撤更深。预注册等级为「不稳定」，按要求归不通过、不建前推记录；不改仓位规则。', Component: HkShortSouthStudy },
  { id: 'lab-crypto-l039', tab: 'trend', group: 'other', title: 'BTC 单币择时研究（L-039）', date: '2026-11-27', status: 'fail', statusText: '旧史不通过', summary: '趋势择时比同波动固定仓位的回撤浅约 9 个百分点，但 2012–2017 年牛市里多数时间满仓，波动只比持有低约 8%，未达到预定的 15%，美股规则保持现行口径。', Component: CryptoL039Study },
  { id: 'lab-defensive-trend', tab: 'vol', group: 'assets', title: '防守部分放趋势过滤的债券（14 国）', date: '2026-11-26', status: 'fail', statusText: '不通过', summary: '债券趋势择时有价值（14 国全改善、安慰剂 p 0.006），但利率上行期仍比现金每年少 1.4 个百分点；防守部分继续放现金。', Component: DefensiveTrendStudy },
  { id: 'lab-vol-confirm', tab: 'vol', group: 'cap', title: '降低波动（旧目标）：确认检验与决定', date: '2026-11-25', status: 'partial', statusText: '部分成立', summary: '波动率目标不纳入规则；最可靠的是美股上限取 80%。', Component: VolConfirmStudy },
  { id: 'lab-calendar-us', tab: 'vol', group: 'cap', title: '日历效应：「五月卖出」能不能加进综合策略（美股）', date: '2026-11-30', status: 'fail', statusText: '不通过', summary: '现行档位上 5–10 月降一档，1973–2026 回撤只从 −20.06% 变成 −19.17%（要求浅 3 个百分点）；11–4 月升一档年化只多 0.75 个百分点、回撤深到 −24.23%。两个都不通过。但「夏天少持股票」在 1871–1972 年的老数据里八道门槛全过；叠加不上去是因为现行第二深的回撤（2020 年 1–3 月）在冬天。综合策略不改。', Component: CalendarUsStudy },
  { id: 'lab-sell-in-may-intl', tab: 'vol', group: 'cap', title: '「五月卖出半仓」换 20 个没用过的市场再测一次', date: '2026-11-30', status: 'partial', statusText: '普遍成立（逐市场历史通过，等权组合部分成立）', summary: '在韩国、台湾、新加坡、巴西等 20 个本站从没用过的市场，5–10 月只拿一半：19 个市场同时做到回撤浅 10 个百分点以上、年化不少、还胜过一直拿 75% 仓位，随便换 6 个月平均只有 2 个市场做到。20 个市场等权一起做年化 9.74%、回撤 −43.8%，持有 9.17% / −60.5%；但按回撤比，5–10 月在 924 种挑法里只排第 149。好处是「夏天本来不怎么赚钱」，2020 年起略输持有。不改仓位规则，不改 A 股那条的结论。', Component: SellInMayIntlStudy },
  { id: 'lab-strategy-optimize', tab: 'vol', group: 'assets', title: '综合策略组合优化：把通过检验的模块组合进现行策略', date: '2026-11-30', status: 'fail', statusText: '不通过（回撤超限）', summary: '档位不变、股票部分换成板块轮动，1987–2026 年化 12.10%；再把空着的现金放一部分管理期货 13.30%（现行 10.26%、持有标普 11.41%）。但最大回撤比现行深 1.7–2.2 个百分点（1987、2020 年急跌），超过 1 个百分点的容差，两个都不通过；2010 年后都跑不赢持有标普，能买的板块 ETF 版几乎没有增量。另附 14 种探索写法。综合策略不改。', Component: StrategyOptimizeStudy },
  { id: 'lab-factor-sleeve-us', tab: 'vol', group: 'assets', title: '综合策略的股票部分换成「动量股 / 高盈利股」：能不能明显多赚？', date: '2026-11-30', status: 'fail', statusText: '不通过（增量不足）', summary: '现行档位和现金不变，只把股票部分从大盘换成只做多的大市值因子组合。1973–2023 年全放动量股年化 10.16%，一半动量一半高盈利 10.10%，现行 9.50%；回撤几乎一样（−20.4% 对 −20.1%）、夏普略高，但没达到事先要求的「至少多 1 个百分点」。好处集中在 1998 年以前，2010 年后动量版反而落后，成本翻倍后优势消失；2009 年动量崩溃时动量股只涨 14% 对大盘 29%。ETF 版的超额几乎全来自最近三年。两个都不通过，综合策略不改。', Component: FactorSleeveUsStudy },
  { id: 'lab-defensive-sleeve', tab: 'vol', group: 'assets', title: '非股票部分放什么：按股债相关性或通胀选国债、黄金、管理期货', date: '2026-11-30', status: 'fail', statusText: '不通过', summary: '股票比例照现行不变，没放股票的部分在国债还在对冲（股债负相关）或通胀不高时放 5 年期国债，否则一半管理期货一半黄金。1987–2026 年化 10.81%（看相关）/ 11.01%（看通胀），现行 10.26%，回撤略浅（−19.22% 对 −20.06%），但没到多 1 个百分点；把状态随机挪年份反而更好（p 0.98 / 0.84），不择时的固定混合 11.46%。好处来自不全放现金，不来自看准状态。防守型在股票比例不变时做不到。综合策略不改。', Component: DefensiveSleeveStudy },
  { id: 'lab-canary-taa', tab: 'vol', group: 'assets', title: '「金丝雀」战术资产配置：看新兴市场和债券的动量决定股票多少', date: '2026-11-30', status: 'fail', statusText: '不通过', summary: 'Keller 2018 年 DAA 规则：新兴市场（VWO）或综合债（BND）的短期动量转负，就把现行的股票砍一半到全部，换成短中期债券。1995–2026 最大回撤从 −19.17% 降到 −11.29%，五次大跌每次都少亏、时点显著，但年化从 10.26% 降到 9.28%；发表前 10.77% 对现行 10.60%，发表后（2018 年 8 月起）只有 5.19% 对 9.31%。反过来金丝雀全绿时补满股票年化 11.51%，但 2000–2002 年回撤到 −30.33%。8 个原文策略（VAA、DAA、BAA、HAA、双动量、GTAA）发表后全部跑输持有标普。综合策略不改。', Component: CanaryTaaStudy },
  { id: 'lab-option-sentiment-us', tab: 'vol', group: 'assets', title: '期权市场读数当仓位信号：方差风险溢价、VIX 期限结构、SKEW', date: '2026-11-30', status: 'fail', statusText: '不通过（回撤超限）', summary: '期权隐含波动减实际波动（方差风险溢价）是文献里最强的期权读数。补偿处于历史高位时把现金补满到 100% 股票 3 个月：1990–2026 年化 12.20%，现行 10.10%、持有标普 11.25%，时点检验显著；但 2022 年缓跌熊市里期权一直贵、规则一直加仓，最大回撤 −22.90% 比现行深 3.73 个百分点，超过 3 个百分点容差，不通过；再加「补偿为负时降仓」更差。读数的预测力在论文发表后（2008 年起）基本消失；SKEW、期限结构没有预测力，期限结构倒挂降仓只靠 2020 年一次，只作线索。综合策略不改。', Component: OptionSentimentUsStudy },
  { id: 'lab-sentiment-us', tab: 'vol', group: 'assets', title: '美股投资者过度乐观时减仓，能少亏吗？', date: '2026-11-30', status: 'fail', statusText: '不通过（回撤未改善）', summary: '两种情绪过热减仓写法在 2022 年都亏 8.48%，现行亏 11.29%。两者错过了 1987 年和 2020 年急跌，全期最大回撤与现行相同，都是 −20.06%。2015 年起以及各自论文发表后，最大回撤也未改善。', Component: SentimentUsStudy },
  { id: 'lab-option-income-us', tab: 'vol', group: 'assets', title: '卖期权收权利金当股票部分：能不能少跌、又不少赚太多？', date: '2026-11-30', status: 'fail', statusText: '不通过（少赚太多）', summary: '把综合策略的股票部分换成「国库券 + 每月卖标普平值看跌」（CBOE PUT 指数），1986–2026 年化 7.97% 对现行 10.02%，回撤 −19.99% 对 −20.06% 几乎没变；单独持有 PUT 回撤 −32.9% 比标普 −50.3% 浅得多，但年化 9.22% 对 11.06%。好成绩集中在指数发布前的 1986–2006 年回测，2007 年后每年落后股票 4 个百分点以上，2015、2020、2023 年起都一样；2020 年急跌 PUT 跌得和标普一样多。同样的波动，直接少持股票回撤更浅。两个都不通过，综合策略不改。', Component: OptionIncomeUsStudy },
  { id: 'lab-multi-asset', tab: 'vol', group: 'assets', title: '多资产降波动（股、债、金）', date: '2026-11-25', status: 'fail', statusText: '不通过', summary: '两个候选都不通过；降波动继续用调低上限。', Component: MultiAssetStudy },
  { id: 'lab-vol-target', tab: 'vol', group: 'cap', title: '波动率目标：市场越乱，仓位越低', date: '2026-11-25', status: 'fail', statusText: '不通过', summary: '回撤明显更浅，但训练期夏普差 0.002 没到门槛，夏普提高也不显著（校正后 p 1.00），不通过。', Component: VolTargetStudy },
  { id: 'lab-drawdown-control', tab: 'vol', group: 'cap', title: '按自己账户回撤减仓：止损与组合保险（CPPI）', date: '2026-11-30', status: 'fail', statusText: '不通过 · 不是新证据', summary: '在现行策略上加「账户跌 10% 降到三成」或经典组合保险（保护线 = 高点的 80%），1973–2026 年化 8.15% / 8.95%，现行 9.99%；最大回撤 −20.56% / −18.06%，现行 −20.06%——一个更深，一个只浅 2 个百分点（门槛 3），还跑输同平均仓位的恒定组合。少跌的部分全部来自趋势、波动信号已经在减仓的月份；1987、2009、2020 年反弹少赚 4–15 个百分点。不改任何规则。', Component: DrawdownControlStudy },
  { id: 'lab-sector-rotation', tab: 'rotate', group: 'sector', title: '美股板块轮动：每月持有最强的 3 个板块（纯动量）', date: '2026-11-26', status: 'note', statusText: '通过检验', summary: '1927–2026 年比等权、比大盘都好，六道门槛全过，ETF 也确认；2011 年后按夏普已不如大盘。仓位不变，影子记录 2026-12 起；「通过检验」页有同款说明。', Component: SectorRotationStudy },
  { id: 'lab-sector-early-climb', tab: 'rotate', group: 'sector', title: '启动型板块：从后面往上爬（位置不高 + 趋势刚转强）', date: '2026-11-29', status: 'note', statusText: '探索', summary: '避开已最强、改选刚转强：全样本对等权 ΔS −0.02，对纯动量约 −0.11；E2 在 2011 年后略好看但池太窄、ETF 未确认。题材逻辑未进回测，不判定、不改仓位。', Component: SectorEarlyClimbStudy },
  { id: 'lab-divergent-rotation', tab: 'rotate', group: 'sector', title: '轮动族发散再研究：按擅长点择时，能不能比纯动量更好？', date: '2026-11-30', status: 'fail', statusText: '不通过（证伪）', summary: '熊市后暂停动量（C1）年化 12.77%，低于纯动量的 12.84%，回撤 −84.5% 比大盘还深；大盘走弱才轮动（C2）年化 10.13%、回撤 −73.9%，字面胜过大盘，但夏普 0.461 远低于纯动量 0.569。两者都被证伪。探索里「双动量放现金」回撤减到 −51%，但 2011 年后 ETF 跑输 SPY，只能算探索。纯动量仍是这一族最好的写法，仓位不变。', Component: DivergentRotationStudy },
  { id: 'lab-tier-switch', tab: 'rotate', group: 'industry', title: '按宏观档位切换行业：偏防守买防守行业，偏进攻买进攻行业', date: '2026-11-28', status: 'fail', statusText: '不通过', summary: '防守侧换防守行业方向对，进攻侧换进攻行业在每段历史都拖后腿；合起来几乎没有好处，还不如一直放防守行业。股票部分维持全买宽基。', Component: TierSwitchStudy },
  { id: 'lab-divergent-vol', tab: 'vol', group: 'lever', title: '发散再研究：恐慌消退后再加仓（1.3 倍标普或满仓纳指）', date: '2026-11-30', status: 'fail', statusText: '不通过', summary: '重看波动率目标、加杠杆、白银替代后，改成恐慌和深跌之后等波动回落 40%、站回十个月均线再加仓半年。1.3 倍标普年化 11.67%、回撤 −35.86%，满仓纳指 11.60% / −36.49%，都胜过持有标普（11.09% / −48.95%），但 2002 年假底让回撤比现行 v2.2（−19.99%）深约 16 个百分点，按事先规则不通过。探索：金银比双高 + 等消退 12.06% / −21.37%，只是线索；只在波动上升时降仓收回波动目标一半的收益代价。', Component: DivergentVolStudy },
  { id: 'lab-gsr-silver-forward', tab: 'vol', group: 'panic', title: '金银比 + VIX 双高：全部买白银，固定拿两个月（用户选定）', date: '2026-11-30', status: 'partial', statusText: '前推中 · 待确认', summary: '信号出现后全部买 SLV，拿满两个月换回标普。历史 12 笔平均 +7.08%，标普 +3.21%，白银赢 7 笔；回撤也最深（平均 −12.36%，2008 年最深 −33.71%）。看过结果后选定，2026-12-01 起自动记录新事件，满 5 笔判定；不改综合策略仓位规则。卡片内归纳了之前的加杠杆（L-060）、全买白银对比（L-066）、一半一半（L-068）三轮研究。', Component: GsrSilverForwardStudy },
  { id: 'lab-bofa-css', tab: 'vol', group: 'panic', title: '美银「临界压力信号」复刻：16 次里 15 次在底部附近，算不算准？', date: '2026-12-01', status: 'note', statusText: '探索：底部说法不超基准率', summary: '美银说 2013 年以来 16 次信号有 15 次在全球股市低点 5% 以内，但同样长的窗口随便放平均也有 14.2 次（p 0.45）。用 23 个免费分项复刻，对上美银 31 次里 17 次：触发后一个月平均比平时多涨 2–3 个百分点，3 个月以上不稳定；逆向加仓、触发避险都不比同平均仓位好。现在复刻 38%，差一点到 40% 门槛。不进综合策略。', Component: BofaCssStudy },
  { id: 'lab-spx-qqq-tilt', tab: 'vol', group: 'lever', title: '股票部分 30% 大盘成长倾斜，与深度回调后有限加杠杆（1.3 倍）', date: '2026-11-28', status: 'fail', statusText: '不通过', summary: '成长倾斜的波动、回撤几乎和大盘一样（17.95% 对 17.96%，−83.7% 对 −84.1%），没降波动；回调后加到 1.3 倍回撤更深、风险调整后更差。代用品比纳指 100 温和，不能直接外推。两个都不通过，不改仓位规则。', Component: SpxQqqTiltStudy },
  { id: 'lab-trend-momentum', tab: 'rotate', group: 'multi', title: '多资产趋势 + 动量轮动（美股、海外股、国债、黄金）', date: '2026-11-26', status: 'fail', statusText: '不通过（不稳定）', summary: '大熊市里明显少亏、时机显著；但趋势 + 动量晚一个月执行就变差，只看趋势 2010 年后一直落后。不新开页签，方案不变。', Component: TrendMomentumStudy },
  { id: 'lab-country-momentum', tab: 'rotate', group: 'country', title: '跨国动量轮动：美国与海外之间切换', date: '2026-11-26', status: 'fail', statusText: '不通过', summary: '美国 / 海外二选一和各持一半打平；挑最强 5 个市场 2001 年后反而更差；2014 年后只持有美国最好。方案不轮动。', Component: CountryMomentumStudy },
  { id: 'lab-cross-market-combo', tab: 'rotate', group: 'country', title: 'A 股、港股、美股各拿一块已检验过的策略合在一起，能不能明显少亏？', date: '2026-11-30', status: 'fail', statusText: '不通过（少亏不够明显）', summary: '人民币计，2014-12 至 2026-10 美股 v2.2、港股高股息、A 股五月卖出三块等分年化 9.92%、回撤 −19.59%；按波动分配 9.58% / −15.06%；三个市场指数等分 7.68% / −23.59%。多赚又少亏，但回撤只浅 4.0 / 8.5 个百分点（门槛 10），不通过；一直持有标普人民币 13.09% / −18.44% 仍更好。少亏的部分约一半来自跨市场分散，多赚几乎全靠港股高股息，v2.2 这 12 年是拖累；2020 年 3 月急跌三地一起跌，组合没帮上忙。', Component: CrossMarketComboStudy },
  { id: 'lab-range-compression', tab: 'cn', group: 'timing', title: '缩量横盘突破：「横有多长，竖有多高」', date: '2026-11-28', status: 'fail', statusText: '不通过', summary: '严格口径（40 日窄幅+缩量再突破）在 15 个中证指数上几乎无信号；「横越久涨越多」相关为负。放宽后全期好看但 2019 起踏空。不改规则。', Component: RangeCompressionStudy },
  { id: 'lab-liquidity-defense', tab: 'cn', group: 'timing', title: 'A 股流动性踩踏防守：跌停潮、冲击成本飙升时减仓', date: '2026-11-28', status: 'partial', statusText: '部分成立', summary: '跌停潮出现就减到半仓一个月：夏普 0.485 → 0.549、最大回撤 −72% → −59%，两段都有效，但时机检验不显著；冲击成本写法不稳定。不改仓位规则。', Component: LiquidityDefenseStudy },
  { id: 'lab-divergent-cn-timing', tab: 'cn', group: 'timing', title: 'A 股择时按专长分工：急跌、慢熊、泡沫各交给擅长的信号', date: '2026-11-30', status: 'fail', statusText: '不通过', summary: '发散后没有找到更好的：跌停潮 + 12 个月动量 + 成交额翻倍合成后，沪深 300 全收益 2006–2023 年夏普 0.411 / 0.427，低于满仓 0.430，更低于跌停潮单项 0.514；动量和成交额两条腿在 A 股本身是负贡献。C1 不通过、C2 部分成立。探索里只有「高波动减仓」看起来有用（事后拆出，待前推）。不改仓位规则。', Component: DivergentCnTimingStudy },
  { id: 'lab-money-credit-cn', tab: 'cn', group: 'timing', title: 'A 股货币与信用择时：M2、信贷缺口、M1−M2 剪刀差、两融', date: '2026-11-30', status: 'fail', statusText: '不通过', summary: '没有比一直持有沪深 300 更好的写法：M2 增速近 6 个月下降就半仓，2005–2023 年回撤 −72.0% → −59.9%，但年化 9.19% → 8.02%，还不如同平均仓位恒定持有；BIS 信贷缺口 > 10 就半仓，2008 年满仓、回撤与持有相同。M1−M2 剪刀差看起来最好（10.20% / −51.2%），但时机安慰剂 p 0.31、好处几乎全来自 2008 年、2023 年后跑输，只是探索。两融余额被标的扩容污染，原定写法从未触发。不改仓位规则。', Component: MoneyCreditCnStudy },
  { id: 'lab-hk-timing', tab: 'cn', group: 'timing', title: '港股趋势择时：恒指跌破均线就换现金，能不能少跌又不少赚？', date: '2026-11-30', status: 'fail', statusText: '不通过', summary: '10 个月均线、12 个月动量在恒指上 1988–2026 年最大回撤从 −57.5% 降到约 −39%，但年化 7.46% / 6.62% 比持有 9.56% 少 2–3 个百分点，还不如一直只拿六成仓位（7.72%、回撤 −38.6%）；时点安慰剂不显著。按「防守型」门槛两个都不通过。探索里「五月卖出半仓」最接近持有收益，但文献中香港是例外，只能前推。不改任何规则。', Component: HkTimingStudy },
  { id: 'lab-ah-rotation', tab: 'cn', group: 'timing', title: 'A 股、H 股同股不同价：哪边便宜买哪边，能不能多赚？', date: '2026-11-30', status: 'fail', statusText: '不通过', summary: '同一批 A+H 公司，溢价高时持 H 篮子、低时持 A 篮子：2008–2026 年化 4.14%，两篮中较好的 H 篮子 3.08%，只多约 1 个百分点（门槛 2 个），而且主要靠 2014 年一年，安慰剂不显著。恒生 AH 精明指数（逐家挑便宜的一类）发布后年化 10.37% 对 A 篮子 9.75%，只多 0.6；发布前回溯段却多 7.5 个百分点——一公开就缩水。两个都不通过，不建前推。', Component: AhRotationStudy },
  { id: 'lab-cn-us-allocation', tab: 'cn', group: 'timing', title: 'A 股和美股各拿一半，按谁便宜、谁更强调到七三开，能不能更好？', date: '2026-11-30', status: 'fail', statusText: '不通过', summary: '人民币计、含股息，2007-04 至 2026-10 一直各半年化 7.20%、回撤 −57.91%。按相对市盈率调（防守型）回撤只浅 1.5 个百分点（门槛 3），而且几乎全靠 2007–2008 年；按 12 个月谁更强调（进攻型）多 0.9 个百分点（门槛 1），回撤却深 5.7 个百分点，2015 年股灾吃亏。时机安慰剂都不显著，两个都不通过，不建前推。', Component: CnUsAllocationStudy },
  { id: 'lab-dead-cat-bounce', tab: 'cn', group: 'select', title: 'A 股暴跌后反弹（死猫跳）回避', date: '2026-11-28', status: 'fail', statusText: '不晋级', summary: '反弹股之后 60 日确实跑输，但剔除它们回撤反而更深（−48.4% → −50.6%）、扣成本不赚，两个写法都不晋级；威科夫完整形态只出现 7 次，结案；截图里「做空胜率 77%」在原始资料中不存在。', Component: DeadCatBounceStudy },
  { id: 'lab-theme-pe-cn', tab: 'cn', group: 'select', title: 'A 股主线行业 + 估值过滤', date: '2026-11-28', status: 'fail', statusText: '不通过', summary: '检验的是申万一级行业，不是概念题材。持续主线波动 26.0%（行业等权 22.8%）、夏普 0.11（0.24）；每月主线夏普 −0.02；估值过滤增量不稳健。两个都不通过。', Component: ThemePeCnStudy },
  { id: 'lab-etf-timing-confirm', tab: 'cn', group: 'timing', title: '朋友 ETF「择时 + 只认金叉」：2005–2010 年确认检验', date: '2026-11-28', status: 'fail', statusText: '不通过', summary: '不通过：收益与回撤都过关的只有 5/15 个指数（确认需 9 个）。预注册等级为「部分确认」：同样平均仓位下 2008 年回撤更浅（13/15 收益和回撤都不差，时机检验 p 0.0008），但同仓位下波动没有降低（0/15），11/15 为回填指数、相对一直持有收益代价仍在。不改仓位规则，影子运行照常以同仓位静态组合为对照。', Component: EtfTimingConfirmStudy },
  { id: 'lab-etf-timing-lowvol', tab: 'cn', group: 'timing', title: '朋友 ETF「择时 + 只认金叉」空仓时改持红利低波', date: '2026-11-29', status: 'note', statusText: '探索', summary: '这是在看过的数据上的探索，不能据此采用。不持有标的时把现金换成红利低波，长期收益更高，但大跌时原版的防守大多消失，整体表现接近一直持有红利低波。', Component: EtfTimingLowvolStudy },
  { id: 'lab-trend-offense-cn', tab: 'cn', group: 'timing', title: '朋友 ETF 规则换到创业板：进攻能不能更强、回撤差不多？', date: '2026-11-30', status: 'fail', statusText: '不通过', summary: '同一条「择时 + 只认金叉」规则，只把买卖对象从沪深 300 换成创业板指：2011–2026 年年化 6.21%，一直持有沪深 300 3.95%，回撤 −45.7% 对 −46.1%，三条进攻门槛全过；但好处几乎全来自 2015 年泡沫，去掉那一年反而落后，成本翻倍只多 1.07 个百分点，时点检验校正后不显著，判「部分成立（历史）」。「平时守沪深 300、大牛市才换创业板」比现行写法还差，不通过。中证 1000 / 500 换装不够；科创 50、半导体好看但属事后挑出。不改影子运行。', Component: TrendOffenseCnStudy },
  { id: 'lab-rotation-generalize', tab: 'cn', group: 'timing', title: '「ETF 动量轮动」换一组资产还灵吗？规则一个参数不改，换到事先定好的池子上', date: '2026-11-30', status: 'fail', statusText: '不通过（不能推广）', summary: 'L-092 的「每天挑 25 日最强、都弱持国债」原样搬到美国 SPY / QQQ / EFA / GLD 上年化 7.70%，不如持有 SPY 的 10.72%；搬到按「每类上市最早」机械选出的 A 股池（上证 50 / 恒生 / 黄金）上 9.71% 对持有沪深 300 9.03%，2015 年起反而落后。21 只人民币资产的全部 5,985 种 4 只组合里，L-092 原池排第 1；2015 年起多数组合连自己池子的等权都跑不赢。L-092 的成绩主要来自池子挑得好，不改任何规则。', Component: RotationGeneralizeStudy },
  { id: 'lab-etf-timing-periods', tab: 'cn', group: 'timing', title: '朋友 ETF「择时 + 只认金叉」：分时段回测汇总', date: '2026-11-29', status: 'note', statusText: '只描述', summary: '同一条规则在不同年代的表现汇总，只描述、不判定：回撤每个时期都明显更浅；收益看行情——有涨有跌时不输甚至更好（2011–2018 年 15 个指数里 10 个更高），2005–2010 年只有 5 个指数年化更高，2019 年起只有 3 个；2019–2021 年 ETF 牛市里也只有 2/12 较高。2011–2026 年连起来年化中位数 3.7% 对一直持有 3.9%，最大回撤 −31.3% 对 −60.0%。2019 年以后是规则设计期，不能据此采用。', Component: EtfTimingPeriodsStudy },
  { id: 'lab-dividend-spread-variants', tab: 'cn', group: 'timing', title: '股息差 / 股债息差 + 影子择时：多种写法与红利低波底仓', date: '2026-11-30', status: 'note', statusText: '探索 · 前推中', summary: '股息差或股债息差定底仓、其余交给「择时 + 只认金叉」：2011 年后都打不过不看息差的「半仓底仓 + 半仓影子」，息差没有稳定增量。底仓换成红利低波后 2014 年起年化 9.09%、回撤 −20.2%（持有沪深 300 6.62% / −46.1%），但前半段跑输、优势来自红利行情；2026-12-01 起作为 L-110 前推，满 36 个月判定。', Component: DividendSpreadVariantsStudy },
  { id: 'lab-dividend-spread-cycle', tab: 'cn', group: 'timing', title: '股息差大周期 + 高位「择时 + 只认金叉」防守', date: '2026-11-29', status: 'note', statusText: '探索 · 不晋级', summary: '拉长到 2008–2026 年：年化 1.62% 对一直持有 0.40%，最大回撤 −65.77% 对 −71.37%。七项历史通过门槛过六项，但 2008 压力段回撤仍达持有的 92%，未达到不超过 70% 的必要条件；继续留在研究中，不改仓位。', Component: DividendSpreadCycleStudy },
  { id: 'lab-erp-timing-cn', tab: 'cn', group: 'timing', title: 'A 股股债性价比（ERP）三档仓位：历史核对', date: '2026-11-28', status: 'fail', statusText: '不通过', summary: '不通过：六道判定条件全部未过（波动比同平均仓位只低 0.8%，0.992，门槛 0.95），好处主要来自 2015 年股灾一段（去掉它就不再少亏）；只用盈利收益率不比它差，减国债没有增量。预注册等级为「不稳定」。已建的前推记录在后台自动继续，不影响仓位；ERP 只作展示。', Component: ErpTimingCnStudy },
  { id: 'lab-lowvol-core-cn', tab: 'cn', group: 'select', title: 'A 股防守核心：红利低波替代或 30% 倾斜沪深 300', date: '2026-11-28', status: 'fail', statusText: '不通过', summary: '不通过：满仓换成红利低波，波动只比沪深 300 低 5.8%（门槛 15%），回撤浅 3.5 个百分点（门槛 5）；大跌时少亏几乎全部来自 2021–2023 一段，去掉它就比「少买宽基」还多跌。预注册等级为「不稳定」，按要求归不通过、不建前推记录；A 股核心持仓不变。', Component: LowvolCoreCnStudy },
  { id: 'lab-insider-buyback-cn', tab: 'cn', group: 'select', title: 'A 股高管集体买入与回购完成：跟着买能不能跑赢市场、回撤还更小', date: '2026-11-29', status: 'fail', statusText: '不通过', summary: '不通过：高管集体买入后持有 6 个月，扣费年化 7.8%（市场 3.2%），但最大回撤 −60.0% 比市场的 −51.5% 更深；在留出验证的 30% 股票上，每月只比同类股票多 0.25%，不能排除是碰巧（p 0.27）。回购完成后持有 12 个月，留出股票上每月反而少 0.19%。「不通过」是没看到证据，不是证明无效；不建前推记录，不改仓位规则。', Component: InsiderBuybackCnStudy },
  { id: 'lab-divergent-cn-select', tab: 'cn', group: 'select', title: 'A 股选股与防守资产的发散再研究：把高管买入从「买哪只」挪到「什么时候买」', date: '2026-11-30', status: 'fail', statusText: '不通过', summary: '不通过：全市场董监高净买入广度做三档仓位，同平均仓位下夏普 0.164 对 0.198、最大回撤 −36.1% 对 −34.7%；高管集体买入扎堆后满仓半年，夏普 0.149 对 0.198。七道门槛都没过，方向还相反：高管集体买入后的几个月沪深 300 平均下跌（买得太早）。红利低波的风格动量、大盘趋势、股债性价比择时都没超过一直持有红利低波。不建前推记录，不改仓位规则。', Component: DivergentCnSelectStudy },
  { id: 'lab-cbond-double-low', tab: 'cn', group: 'select', title: '可转债「双低」轮动：挑又便宜、溢价又低的转债，能不能明显跑赢转债指数？', date: '2026-11-30', status: 'fail', statusText: '部分成立（历史）· 未过 R1，不通过', summary: '把退市、强赎、违约的转债都算进去，扣成本、晚一天成交：双低原样 2018–2026 年化 12.40%、最大回撤 −22.53%，加风险过滤 10.66% / −21.60%，持有中证转债 4.78% / −21.85%。多赚、回撤差不多、夏普更高都过，和随机挑债比也显著；但 2020 年底到 2021 年初低价券踩踏时回撤比指数深 8 个百分点（允许 6），按门槛不算通过。2022 年交易新规之后每年仍多约 4.7 个百分点。风险过滤少赚没少跌。不改任何规则。', Component: CbondDoubleLowStudy },
  { id: 'lab-cn-cta', tab: 'cn', group: 'select', title: '国内商品期货趋势跟踪：能不能代替国债，做 A 股组合的分散腿？', date: '2026-11-30', status: 'fail', statusText: '不通过', summary: '把「70% 沪深 300 + 30% 国债」里的国债换成南华商品指数 12 个月趋势：多空版 2005–2026 年化 8.42%、回撤 −55.4%，股债组合 8.56% / −56.6%，回撤只浅 1.2 个百分点；只做多版年化只多 0.56 个百分点，晚一个月就没了。趋势腿本身 2016 年以后是负收益，国债稳定 3.8%。只看过去 1 个月的写法最好看但只是探索。不改任何规则。', Component: CnCtaStudy },
  { id: 'lab-cn-gold-leg', tab: 'cn', group: 'select', title: '人民币组合里放黄金：能不能让「股票 + 国债」少跌一些？', date: '2026-11-30', status: 'fail', statusText: '部分成立（历史）· 未过安慰剂，不通过', summary: '「股 60 / 国债 25 / 黄金 15」2005–2026 年化 8.50%、最大回撤 −52.19%，比 70/30 股债的 8.07% / −56.55% 多赚一点、少跌 4.36 个百分点，三条主门槛都过；但少跌全部来自少放 10% 股票——同样 60% 股票、黄金换成国债回撤只有 −50.04%，把黄金涨跌时间随机错开回撤照样浅（p 0.93），判「部分成立（历史）」。股债金现金各 25 的永久组合回撤只有 −27.65%，但年化少 1.13 个百分点，不通过。A 股大跌月份黄金平均是跌的，能对冲 A 股的是国债。不改任何规则。', Component: CnGoldLegStudy },
  { id: 'lab-etf-volume', tab: 'cn', group: 'timing', title: 'A 股 ETF 择时加成交量', date: '2026-11-25', status: 'fail', statusText: '不通过', summary: '三种成交量条件都没有帮助。', Component: EtfVolumeStudy },
  { id: 'lab-dead-cat-bounce-us', tab: 'vol', group: 'stock', title: '美股暴跌后反弹（死猫跳）回避', date: '2026-11-30', status: 'fail', statusText: '不通过', summary: '美股上无效：反弹股之后 60 日只小幅跑输且不显著（验证段 −0.37%，t −0.33），按事件平均反而多赚 3.1%，回避扣成本每笔少赚 3.4%；剔除后等权池波动 21.57% → 20.51%，市值加权几乎无差别。数据不含退市股，偏向「反弹」，两个写法都不支持。', Component: DeadCatBounceUsStudy },
]

const TAB_LABEL: Record<LabTab, string> = { overview: '总览', summary: '全部汇总', rank: '综合排名', audit: '规则可信度', late: '牛市后期', trend: '防下跌', vol: '仓位与分散', rotate: '轮动', cn: 'A 股 / 港股', map: '研究地图', monitor: '监控' }
const TAB_ORDER: LabTab[] = ['overview', 'summary', 'rank', 'audit', 'late', 'trend', 'vol', 'rotate', 'cn', 'map', 'monitor']
const isTab = (v: string | null): v is LabTab => v != null && (TAB_ORDER as string[]).includes(v)
/** 已合并进其他卡片的旧锚点 → 现在所在的卡片（锚点仍落在卡片内对应的那一行） */
const MERGED: Record<string, string> = {
  'lab-gsr-vix': 'lab-gsr-silver-forward',
  'lab-gsr-vix-event': 'lab-gsr-silver-forward',
  'lab-gsr-half-silver': 'lab-gsr-silver-forward',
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
            <section className="lab-overview" aria-labelledby="lab-start-title" data-testid="lab-start">
              <h2 id="lab-start-title" className="lab-overview__title">先看这两页</h2>
              <p className="lab-overview__hint">研究有上百项，拿来投资时最有用的是这两页：哪些策略靠得住，以及正在前推的记录走到哪了。</p>
              <ol className="lab-rcards">
                <li className="lab-rcard">
                  <button type="button" className="lab-rcard__btn" onClick={() => go('rank')} data-testid="lab-start-rank">
                    <span className="lab-rcard__title">综合排名</span>
                    <span className="lab-rcard__summary">全部策略按稳健、逻辑、回测、可执行排成基准 / A / B / C / D 五档，每行附关键数字与出处，并给出只留一层降仓的示例组合。</span>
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
