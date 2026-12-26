import CryptoL039Study from './CryptoL039Study'
import DailyExecutionStudy from './DailyExecutionStudy'
import DefensiveTrendStudy from './DefensiveTrendStudy'
import DruckenmillerNote from './DruckenmillerNote'
import EtfVolumeStudy from './EtfVolumeStudy'
import { LiquidityStudy, NasdaqSemisHeatStudy } from './HeatLiquidityStudies'
import LateCycleStudy from './LateCycleStudy'
import LateWarningStudy from './LateWarningStudy'
import MultiAssetStudy from './MultiAssetStudy'
import OptionHedgeStudy from './OptionHedgeStudy'
import OverfitAuditStudy from './OverfitAuditStudy'
import RadarVixStudy from './RadarVixStudy'
import { CountryMomentumStudy, HeatMoreStudy } from './RotationHeatStudies'
import Trend14Study from './Trend14Study'
import TrendMomentumStudy from './TrendMomentumStudy'
import TierSwitchStudy from './TierSwitchStudy'
import LiquidityDefenseStudy from './LiquidityDefenseStudy'
import RangeCompressionStudy from './RangeCompressionStudy'
import SpxQqqTiltStudy from './SpxQqqTiltStudy'
import DeadCatBounceStudy from './DeadCatBounceStudy'
import DeadCatBounceUsStudy from './DeadCatBounceUsStudy'
import ThemePeCnStudy from './ThemePeCnStudy'
import EtfTimingConfirmStudy from './EtfTimingConfirmStudy'
import EtfTimingLowvolStudy from './EtfTimingLowvolStudy'
import EtfTimingPeriodsStudy from './EtfTimingPeriodsStudy'
import ErpTimingCnStudy from './ErpTimingCnStudy'
import DividendSpreadCycleStudy from './DividendSpreadCycleStudy'
import DividendSpreadVariantsStudy from './DividendSpreadVariantsStudy'
import LowvolCoreCnStudy from './LowvolCoreCnStudy'
import InsiderBuybackCnStudy from './InsiderBuybackCnStudy'
import ZhuliFootprintStudy from './ZhuliFootprintStudy'
import ZhuliOrderflowStudy from './ZhuliOrderflowStudy'
import HkShortSouthStudy from './HkShortSouthStudy'
import SectorRotationStudy from './SectorRotationStudy'
import SectorEarlyClimbStudy from './SectorEarlyClimbStudy'
import TrendStudy from './TrendStudy'
import VolConfirmStudy from './VolConfirmStudy'
import VolTargetStudy from './VolTargetStudy'
import WeeklyDecisionStudy from './WeeklyDecisionStudy'
import GsrSilverForwardStudy from './GsrSilverForwardStudy'
import StrategyOptimizeStudy from './StrategyOptimizeStudy'
import OptionsCalendarFrontierStudy from './OptionsCalendarFrontierStudy'
import CnSelectFrontierStudy from './CnSelectFrontierStudy'
import EtfHkCrossFrontierStudy from './EtfHkCrossFrontierStudy'
import CnTimingFrontierStudy from './CnTimingFrontierStudy'
import RotationFrontierStudy from './RotationFrontierStudy'
import VolDefenseFrontierStudy from './VolDefenseFrontierStudy'
import TrendFrontierStudy from './TrendFrontierStudy'
import LateCycleFrontierStudy from './LateCycleFrontierStudy'
import StaleScoringStudy from './StaleScoringStudy'
import BofaCssStudy from './BofaCssStudy'
import TierBufferStudy from './TierBufferStudy'
import ExecutionAuditCnStudy from './ExecutionAuditCnStudy'
import CrossMarketComboStudy from './CrossMarketComboStudy'
import DrawdownControlStudy from './DrawdownControlStudy'
import SellInMayIntlStudy from './SellInMayIntlStudy'
import CnUsAllocationStudy from './CnUsAllocationStudy'
import CnGoldLegStudy from './CnGoldLegStudy'
import SentimentUsStudy from './SentimentUsStudy'
import RotationGeneralizeStudy from './RotationGeneralizeStudy'
import AhRotationStudy from './AhRotationStudy'
import CnCtaStudy from './CnCtaStudy'
import EtfAdjustAuditStudy from './EtfAdjustAuditStudy'
import CbondDoubleLowStudy from './CbondDoubleLowStudy'
import PredictorZooUsStudy from './PredictorZooUsStudy'
import OptionIncomeUsStudy from './OptionIncomeUsStudy'
import RecentHealthStudy from './RecentHealthStudy'
import CanaryTaaStudy from './CanaryTaaStudy'
import TrendOffenseCnStudy from './TrendOffenseCnStudy'
import CalendarUsStudy from './CalendarUsStudy'
import OptionSentimentUsStudy from './OptionSentimentUsStudy'
import FactorSleeveUsStudy from './FactorSleeveUsStudy'
import MoneyCreditCnStudy from './MoneyCreditCnStudy'
import ShiborRotationCnStudy from './ShiborRotationCnStudy'
import { MultiFactorComboCnStudy, MultiFactorComboUsStudy } from './MultiFactorComboStudy'
import QqqSpyPeStudy from './QqqSpyPeStudy'
import OptimizationStudy from './OptimizationStudy'
import DividendLowvolStudy from './DividendLowvolStudy'
import ProfitCycleCnStudy from './ProfitCycleCnStudy'
import HkTimingStudy from './HkTimingStudy'
import OffenseDefenseRerankStudy from './OffenseDefenseRerankStudy'
import DefensiveSleeveStudy from './DefensiveSleeveStudy'
import DivergentCnSelectStudy from './DivergentCnSelectStudy'
import DivergentCnTimingStudy from './DivergentCnTimingStudy'
import DivergentVolStudy from './DivergentVolStudy'
import DivergentRotationStudy from './DivergentRotationStudy'
import DivergentLateCycleStudy from './DivergentLateCycleStudy'
import DivergentTrendStudy from './DivergentTrendStudy'
import type { LAB_STUDIES } from '../../pages/StrategyLab.data'

type StudyId = (typeof LAB_STUDIES)[number]['id']

const studies = {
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
  'lab-shibor-rotation-cn': ShiborRotationCnStudy,
  'lab-multi-factor-combo-us': MultiFactorComboUsStudy,
  'lab-multi-factor-combo-cn': MultiFactorComboCnStudy,
  'lab-qqq-spy-pe': QqqSpyPeStudy,
  'lab-optimization': OptimizationStudy,
  'lab-dividend-lowvol': DividendLowvolStudy,
  'lab-profit-cycle-cn': ProfitCycleCnStudy,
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
  'lab-zhuli-footprint': ZhuliFootprintStudy,
  'lab-zhuli-orderflow': ZhuliOrderflowStudy,
  'lab-divergent-cn-select': DivergentCnSelectStudy,
  'lab-cbond-double-low': CbondDoubleLowStudy,
  'lab-cn-cta': CnCtaStudy,
  'lab-cn-gold-leg': CnGoldLegStudy,
  'lab-cn-select-frontier': CnSelectFrontierStudy,
  'lab-etf-volume': EtfVolumeStudy,
  'lab-dead-cat-bounce-us': DeadCatBounceUsStudy,
} satisfies Record<StudyId, () => JSX.Element>

export default function StudyList({ ids }: { ids: readonly StudyId[] }) {
  return <>{ids.map(id => {
    const Study = studies[id]
    return <Study key={id} />
  })}</>
}
