// PlanDocument：唯一领域契约（docs/reviews/2026-11-14-my-plan-spec.md §3）。
// v2（2026-12）：配置类别与研究持仓加 exposure（定价币种 / 市场），研究持仓 candidateRef 可指向候选池全部五个市场。
// v1 文档在 parsePlanDocument 里无损升级（exposure 补 null），本机键名不变；下次保存时写成 v2。
// Day / Answers / Route 复用 invest-start，不另定义冲突名。
import type { Answers, Day, Route } from '../invest-start/types'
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
  intervalMonths: 3 | 6
  completedDates: Day[]
  calendarSequence: number
  mode: 'calendar-check-band-act' | 'calendar-rebalance'
}

/** 定价币种：资产价格由哪种货币决定（不是用什么币买）。XAU = 黄金，按美元定价计入外币 */
export type ExposureCurrency = 'CNY' | 'USD' | 'HKD' | 'XAU' | 'OTHER'
/** 市场：标的所在 / 跟踪的市场 */
export type ExposureMarket = 'cn' | 'hk' | 'us' | 'other'
/** 本人标注；null 表示没标，页面按候选代码或类别名推断并注明「推断」 */
export type Exposure = { currency: ExposureCurrency | null; market: ExposureMarket | null }

export const EXPOSURE_CURRENCIES: readonly ExposureCurrency[] = ['CNY', 'USD', 'HKD', 'XAU', 'OTHER']
export const EXPOSURE_MARKETS: readonly ExposureMarket[] = ['cn', 'hk', 'us', 'other']
export const emptyExposure = (): Exposure => ({ currency: null, market: null })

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
}

export type AnnualReview = {
  id: string
  year: number
  at: Instant
  followedRules: string
  changedNeeds: string
  nextVerification: string
}

export const PLAN_SCHEMA_VERSION = 2

export interface PlanDocument {
  schemaVersion: 2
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
