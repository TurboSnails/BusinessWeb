// PlanDocument：唯一领域契约（docs/reviews/2026-11-14-my-plan-spec.md §3）。
// v2（2026-12）：配置类别与研究持仓加 exposure（定价币种 / 市场），研究持仓 candidateRef 可指向候选池全部五个市场。
// v3（2026-12）：exposure 加 sector（行业，本人标注），配置类别与研究持仓加 holding（原币市值、成本、份额与折算汇率）。
// v1 / v2 文档在 parsePlanDocument 里逐级无损升级（新字段补 null），本机键名不变；下次保存时写成 v3。
// Day / Answers / Route 复用 invest-start，不另定义冲突名。
import type { Answers, Day, Route } from '../invest-start/types'
import type { ReviewSimulation } from './reviewSimulation'
import type { Money, Yuan } from './money'

export type { Answers, Day, Route, Money, Yuan }
export type Instant = string // YYYY-MM-DDTHH:mm:ss.sssZ

export type Mark = {
  value: Money | null
  asOf: Day | null
  source: 'manual' | 'legacy'
  verifiedAt: Instant | null
}

export type Budget = {
  core: Money | null
  research: Money | null
  reserve: Money | null
  confirmedAt: Instant | null
}

export type PlanReview = {
  id: string
  anchor: Day
  /** 1 = 每月（2026-12-21 起），3 = 季度，6 = 半年 */
  intervalMonths: 1 | 3 | 6
  completedDates: Day[]
  calendarSequence: number
  mode: 'calendar-check-band-act' | 'calendar-rebalance'
}

/** 定价币种：资产价格由哪种货币决定（不是用什么币买）。XAU = 黄金，按美元定价计入外币 */
export type ExposureCurrency = 'CNY' | 'USD' | 'HKD' | 'XAU' | 'OTHER'
/** 市场：标的所在 / 跟踪的市场 */
export type ExposureMarket = 'cn' | 'hk' | 'us' | 'other'
/**
 * 本人标注；null 表示没标，页面按候选代码或类别名推断并注明「推断」。
 * sector（v3）：行业，自由文字（1–32 字）；没标时研究持仓按公司库行业推断，配置类别归「宽基 / 未分行业」或「非股票」。
 */
export type Exposure = { currency: ExposureCurrency | null; market: ExposureMarket | null; sector: string | null }

export const EXPOSURE_CURRENCIES: readonly ExposureCurrency[] = ['CNY', 'USD', 'HKD', 'XAU', 'OTHER']
export const EXPOSURE_MARKETS: readonly ExposureMarket[] = ['cn', 'hk', 'us', 'other']
export const emptyExposure = (): Exposure => ({ currency: null, market: null, sector: null })

/** 原币（交易币种）：三地市场的报价币种 */
export type HoldingCurrency = 'CNY' | 'USD' | 'HKD'
export const HOLDING_CURRENCIES: readonly HoldingCurrency[] = ['CNY', 'USD', 'HKD']
/** 十进制数字串（不用浮点）：原币金额两位小数（与 Yuan 同格式）、份额最多 4 位小数、汇率最多 8 位小数 */
export type DecimalString = string
/** 折算人民币用的汇率：1 单位原币 = rate 元；source 记汇率来源（统一汇率表的币种来源或本人填写） */
export type HoldingFx = { rate: DecimalString; asOf: Day; source: 'cfets-ccpr' | 'ecb' | 'yahoo' | 'manual' }

/**
 * 原币持仓明细（v3，可选）。人民币市值仍以 mark 为准（所有偏离、额度计算都用它）；
 * 「保存并折算」时 mark.value = amount × fx.rate（half-up 到分），两者同一估值日（mark.asOf）。
 * 人民币资产 fx 为 null、amount 等于 mark.value。
 */
export type Holding = {
  currency: HoldingCurrency
  /** 原币市值（与 mark 同一估值日） */
  amount: Yuan | null
  /** 原币总成本（含费用） */
  cost: Yuan | null
  /** 份额 / 股数（可选；有了才能算均价与现价） */
  shares: DecimalString | null
  fx: HoldingFx | null
}

/** 交易地（证券实际挂牌的市场） */
export type Venue = 'cn' | 'hk' | 'us'
/** 候选池市场：标普 us / 纳指 ndx / 美股非标普 adr 都在美股交易 */
export type CandidateRefMarket = 'cn' | 'hk' | 'us' | 'adr' | 'ndx'

export type Allocation = {
  id: string
  label: string
  targetBps: number | null
  relativeBandBps: number | null
  mark: Mark
  riskTags: string[]
  exposure: Exposure
  holding: Holding | null
}

export type ResearchPosition = {
  id: string
  label: string
  mark: Mark
  /** 实际持有的证券（交易地 + 代码） */
  instrument: { market: Venue; code: string } | null
  /** 关联的候选池条目（market:code 与候选池键一致），用来带出决策记录 */
  candidateRef: { market: CandidateRefMarket; code: string } | null
  riskTags: string[]
  exposure: Exposure
  holding: Holding | null
}

export type Contribution = {
  id: string
  label: string
  amount: Money
  intervalMonths: 1 | 3
  anchor: Day
  enabled: boolean
  acknowledgedDates: Day[]
}

export type CheckSnapshot = {
  funding: Budget
  core: Allocation[]
  coreTotalOnly: Mark | null
  research: ResearchPosition[]
  researchTotalOnly: Mark | null
  reserve: Mark
}

export type ReviewRecord = {
  id: string
  scheduleId: string | null
  scheduledDate: Day | null
  checkedAt: Instant
  asOf: Day
  outcome: 'no-action' | 'cashflow' | 'adjusted' | 'deferred'
  note: string
  snapshot: CheckSnapshot
  simulation?: ReviewSimulation
}

export type AnnualReview = {
  id: string
  year: number
  at: Instant
  followedRules: string
  changedNeeds: string
  nextVerification: string
}

export const PLAN_SCHEMA_VERSION = 3

export interface PlanDocument {
  schemaVersion: 3
  id: string
  localRevision: number
  createdAt: Instant
  updatedAt: Instant
  wizard: {
    nextStep: 1 | 2 | 3 | 4
    completed: boolean
    skippedSteps: (1 | 2 | 3 | 4)[]
  }
  assessment: {
    questionnaireVersion: number
    rulesVersion: number
    answers: Answers
    assessedAt: Instant | null
    selectedRoute: Route | null
    importedAt: Instant
  } | null
  funding: {
    monthlyNecessaryExpense: Money | null
    emergencyMonths: number | null
    recentNeedAmount: Money | null
    earliestUse: 'under-3y' | '3-to-5y' | '5y-plus' | null
    highInterestDebt: boolean | null
    budgets: Budget
    reserveActual: Mark
    legacyAnnualExpense: Money | null
  }
  limits: {
    researchCapBps: number | null
    singleStockCapBps: number | null
    confirmedAt: Instant | null
    increaseAcknowledgedAt: Instant | null
  }
  core: Allocation[]
  coreTotalOnly: Mark | null
  research: ResearchPosition[]
  researchTotalOnly: Mark | null
  researchCompleteAt: Instant | null
  review: PlanReview | null
  contributions: Contribution[]
  history: ReviewRecord[]
  annualReviews: AnnualReview[]
  migration: {
    confirmedAt: Instant
    legacy: { fingerprint: string; imported: boolean } | null
    start: { fingerprint: string; imported: boolean } | null
  } | null
  notifications: { ownerWeeklyEnabled: boolean }
}

export type ValidationIssue = { path: string; code: string }

export const PLAN_KEYS = {
  document: 'businessweb:investment-plan:v1',
  sync: 'businessweb:investment-plan:sync:v1',
  conflict: 'businessweb:investment-plan:conflict:v1',
  imports: 'businessweb:investment-plan:imports:v1',
} as const

export const MAX_PLAN_BYTES = 262144
// v1 升级为 v2 时，200 个顶层行与 100×200 个历史快照行各增加 43 字节空 exposure。
export const MAX_PLAN_V2_BYTES = MAX_PLAN_BYTES + (200 + 100 * 200) * 43
// v2 升级为 v3 时，每行再加 holding:null 与 exposure.sector:null，共 29 字节。
export const MAX_PLAN_V3_BYTES = MAX_PLAN_V2_BYTES + (200 + 100 * 200) * 29
export const DEFAULT_RELATIVE_BAND_BPS = 2500

export function createEmptyPlan(now: Instant, id: string): PlanDocument {
  const emptyMark: Mark = { value: null, asOf: null, source: 'manual', verifiedAt: null }
  return {
    schemaVersion: PLAN_SCHEMA_VERSION,
    id,
    localRevision: 1,
    createdAt: now,
    updatedAt: now,
    wizard: { nextStep: 1, completed: false, skippedSteps: [] },
    assessment: null,
    funding: {
      monthlyNecessaryExpense: null,
      emergencyMonths: null,
      recentNeedAmount: null,
      earliestUse: null,
      highInterestDebt: null,
      budgets: { core: null, research: null, reserve: null, confirmedAt: null },
      reserveActual: { ...emptyMark },
      legacyAnnualExpense: null,
    },
    limits: {
      researchCapBps: null,
      singleStockCapBps: null,
      confirmedAt: null,
      increaseAcknowledgedAt: null,
    },
    core: [],
    coreTotalOnly: null,
    research: [],
    researchTotalOnly: null,
    researchCompleteAt: null,
    review: null,
    contributions: [],
    history: [],
    annualReviews: [],
    migration: null,
    notifications: { ownerWeeklyEnabled: false },
  }
}
