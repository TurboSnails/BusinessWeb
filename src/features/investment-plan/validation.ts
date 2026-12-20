// PlanDocument 严格白名单校验；issue 只带路径+固定错误码，不带原值。
import { isAnchorDay, isDay } from '../invest-start/validation.js'
import { sanitizeAnswers } from '../invest-start/recommend.js'
import { addMonths } from '../invest-start/checks.js'
import type { Answers, Day, Route } from '../invest-start/types.js'
import { isReviewSimulation } from './reviewSimulation.js'
import { isYuan } from './money.js'
import type {
  Allocation,
  AnnualReview,
  CandidateRefMarket,
  Exposure,
  Holding,
  Budget,
  CheckSnapshot,
  Contribution,
  Instant,
  Mark,
  PlanDocument,
  PlanReview,
  ResearchPosition,
  ReviewRecord,
  ValidationIssue,
} from './types.js'
import {
  EXPOSURE_CURRENCIES,
  EXPOSURE_MARKETS,
  HOLDING_CURRENCIES,
  MAX_PLAN_BYTES,
  MAX_PLAN_V2_BYTES,
  MAX_PLAN_V3_BYTES,
  PLAN_SCHEMA_VERSION,
} from './types.js'

const ID_RE = /^[a-z0-9-]{1,64}$/
const CODE_RE = /^[A-Za-z0-9.-]{1,24}$/
const INSTANT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/
const ROUTES: Route[] = ['foundation', 'simple', 'combined', 'research']
const OUTCOMES = ['no-action', 'cashflow', 'adjusted', 'deferred'] as const
const EARLIEST = ['under-3y', '3-to-5y', '5y-plus'] as const
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const utf8Len = (s: string): number => new TextEncoder().encode(s).length

export function isInstant(v: unknown): v is Instant {
  if (typeof v !== 'string' || !INSTANT_RE.test(v)) return false
  const t = Date.parse(v)
  if (!Number.isFinite(t)) return false
  return new Date(t).toISOString() === v
}

function issue(path: string, code: string): ValidationIssue {
  return { path, code }
}

function expectKeys(obj: Record<string, unknown>, allowed: readonly string[], path: string, issues: ValidationIssue[]): boolean {
  for (const k of Object.keys(obj)) {
    if (!allowed.includes(k)) {
      issues.push(issue(`${path}.${k}`, 'unknown-field'))
      return false
    }
  }
  return true
}

function parseMoney(v: unknown, path: string, issues: ValidationIssue[]): { currency: 'CNY'; amount: string } | null {
  if (!isObj(v)) {
    issues.push(issue(path, 'invalid-money'))
    return null
  }
  if (!expectKeys(v, ['currency', 'amount'], path, issues)) return null
  if (v.currency !== 'CNY' || !isYuan(v.amount)) {
    issues.push(issue(path, 'invalid-money'))
    return null
  }
  return { currency: 'CNY', amount: v.amount }
}

function parseMark(v: unknown, path: string, issues: ValidationIssue[], today?: Day): Mark | null {
  if (!isObj(v)) {
    issues.push(issue(path, 'invalid-mark'))
    return null
  }
  if (!expectKeys(v, ['value', 'asOf', 'source', 'verifiedAt'], path, issues)) return null
  if (v.source !== 'manual' && v.source !== 'legacy') {
    issues.push(issue(`${path}.source`, 'invalid-enum'))
    return null
  }
  let value: Mark['value'] = null
  if (v.value !== null) {
    value = parseMoney(v.value, `${path}.value`, issues)
    if (!value) return null
  }
  if (v.asOf !== null && !isDay(v.asOf)) {
    issues.push(issue(`${path}.asOf`, 'invalid-day'))
    return null
  }
  if (v.verifiedAt !== null && !isInstant(v.verifiedAt)) {
    issues.push(issue(`${path}.verifiedAt`, 'invalid-instant'))
    return null
  }
  const asOf = v.asOf as Mark['asOf']
  const verifiedAt = v.verifiedAt as Mark['verifiedAt']
  if (today && asOf !== null && asOf > today) {
    issues.push(issue(`${path}.asOf`, 'asOf-future'))
    return null
  }
  if (value === null) {
    if (asOf !== null || verifiedAt !== null) {
      issues.push(issue(path, 'null-mark-fields'))
      return null
    }
  } else if (v.source === 'manual') {
    if (asOf === null || verifiedAt === null) {
      issues.push(issue(path, 'manual-mark-requires-dates'))
      return null
    }
  }
  // legacy 非空可无日期
  return { value, asOf, source: v.source, verifiedAt }
}

function parseBudget(v: unknown, path: string, issues: ValidationIssue[]): Budget | null {
  if (!isObj(v)) {
    issues.push(issue(path, 'invalid-budget'))
    return null
  }
  if (!expectKeys(v, ['core', 'research', 'reserve', 'confirmedAt'], path, issues)) return null
  const core = v.core === null ? null : parseMoney(v.core, `${path}.core`, issues)
  if (v.core !== null && !core) return null
  const research = v.research === null ? null : parseMoney(v.research, `${path}.research`, issues)
  if (v.research !== null && !research) return null
  const reserve = v.reserve === null ? null : parseMoney(v.reserve, `${path}.reserve`, issues)
  if (v.reserve !== null && !reserve) return null
  if (v.confirmedAt !== null && !isInstant(v.confirmedAt)) {
    issues.push(issue(`${path}.confirmedAt`, 'invalid-instant'))
    return null
  }
  return { core, research, reserve, confirmedAt: v.confirmedAt as Budget['confirmedAt'] }
}

function parseRiskTags(v: unknown, path: string, issues: ValidationIssue[]): string[] | null {
  if (!Array.isArray(v) || v.length > 8) {
    issues.push(issue(path, 'invalid-risk-tags'))
    return null
  }
  const out: string[] = []
  const seen = new Set<string>()
  for (let i = 0; i < v.length; i++) {
    const t = v[i]
    if (typeof t !== 'string' || t.length < 1 || t.length > 32) {
      issues.push(issue(`${path}[${i}]`, 'invalid-risk-tag'))
      return null
    }
    if (seen.has(t)) continue
    seen.add(t)
    out.push(t)
  }
  return out
}

const VENUES = ['cn', 'hk', 'us'] as const
const CANDIDATE_MARKETS = ['cn', 'hk', 'us', 'adr', 'ndx'] as const

function parseInstrument<M extends string>(
  v: unknown,
  path: string,
  issues: ValidationIssue[],
  markets: readonly M[],
): { market: M; code: string } | null | undefined {
  if (v === null) return null
  if (!isObj(v)) {
    issues.push(issue(path, 'invalid-instrument'))
    return undefined
  }
  if (!expectKeys(v, ['market', 'code'], path, issues)) return undefined
  if (typeof v.market !== 'string' || !(markets as readonly string[]).includes(v.market)) {
    issues.push(issue(`${path}.market`, 'invalid-enum'))
    return undefined
  }
  if (typeof v.code !== 'string' || !CODE_RE.test(v.code)) {
    issues.push(issue(`${path}.code`, 'invalid-code'))
    return undefined
  }
  return { market: v.market as M, code: v.code }
}

function parseExposure(v: unknown, path: string, issues: ValidationIssue[]): Exposure | null {
  if (!isObj(v)) {
    issues.push(issue(path, 'invalid-exposure'))
    return null
  }
  if (!expectKeys(v, ['currency', 'market', 'sector'], path, issues)) return null
  if (v.currency !== null && !(EXPOSURE_CURRENCIES as readonly unknown[]).includes(v.currency)) {
    issues.push(issue(`${path}.currency`, 'invalid-enum'))
    return null
  }
  if (v.market !== null && !(EXPOSURE_MARKETS as readonly unknown[]).includes(v.market)) {
    issues.push(issue(`${path}.market`, 'invalid-enum'))
    return null
  }
  if (!('sector' in v) || (v.sector !== null && !(typeof v.sector === 'string' && v.sector.trim().length >= 1 && v.sector.length <= 32))) {
    issues.push(issue(`${path}.sector`, 'invalid-sector'))
    return null
  }
  return { currency: v.currency as Exposure['currency'], market: v.market as Exposure['market'], sector: v.sector as string | null }
}

/** 份额：正数，最多 12 位整数、4 位小数 */
export const SHARES_RE = /^(0|[1-9]\d{0,11})(\.\d{1,4})?$/
/** 汇率：正数，最多 4 位整数、8 位小数（1 单位原币折合多少人民币） */
export const RATE_RE = /^(0|[1-9]\d{0,3})(\.\d{1,8})?$/
const positiveDecimal = (v: unknown, re: RegExp): v is string => typeof v === 'string' && re.test(v) && /[1-9]/.test(v)
const FX_SOURCES = ['cfets-ccpr', 'ecb', 'yahoo', 'manual'] as const

function parseHolding(v: unknown, path: string, issues: ValidationIssue[]): Holding | null | undefined {
  if (v === null) return null
  if (!isObj(v)) {
    issues.push(issue(path, 'invalid-holding'))
    return undefined
  }
  if (!expectKeys(v, ['currency', 'amount', 'cost', 'shares', 'fx'], path, issues)) return undefined
  if (!(HOLDING_CURRENCIES as readonly unknown[]).includes(v.currency)) {
    issues.push(issue(`${path}.currency`, 'invalid-enum'))
    return undefined
  }
  for (const k of ['amount', 'cost'] as const) {
    if (!(k in v) || (v[k] !== null && !isYuan(v[k]))) {
      issues.push(issue(`${path}.${k}`, 'invalid-amount'))
      return undefined
    }
  }
  if (!('shares' in v) || (v.shares !== null && !positiveDecimal(v.shares, SHARES_RE))) {
    issues.push(issue(`${path}.shares`, 'invalid-shares'))
    return undefined
  }
  let fx: Holding['fx'] = null
  if (!('fx' in v)) {
    issues.push(issue(`${path}.fx`, 'invalid-fx'))
    return undefined
  }
  if (v.fx !== null) {
    const f = v.fx
    if (!isObj(f)) {
      issues.push(issue(`${path}.fx`, 'invalid-fx'))
      return undefined
    }
    if (!expectKeys(f, ['rate', 'asOf', 'source'], `${path}.fx`, issues)) return undefined
    if (!positiveDecimal(f.rate, RATE_RE) || !isDay(f.asOf) || !(FX_SOURCES as readonly unknown[]).includes(f.source)) {
      issues.push(issue(`${path}.fx`, 'invalid-fx'))
      return undefined
    }
    fx = { rate: f.rate, asOf: f.asOf as Day, source: f.source as NonNullable<Holding['fx']>['source'] }
  }
  // 人民币资产不需要汇率；外币资产记了原币市值就得记折算汇率（否则说不清人民币市值从哪来）
  if (v.currency === 'CNY' && fx !== null) {
    issues.push(issue(`${path}.fx`, 'cny-with-fx'))
    return undefined
  }
  if (v.currency !== 'CNY' && v.amount !== null && fx === null) {
    issues.push(issue(`${path}.fx`, 'missing-fx'))
    return undefined
  }
  return {
    currency: v.currency as Holding['currency'],
    amount: v.amount as Holding['amount'],
    cost: v.cost as Holding['cost'],
    shares: v.shares as Holding['shares'],
    fx,
  }
}

function parseAllocation(v: unknown, path: string, issues: ValidationIssue[], today?: Day): Allocation | null {
  if (!isObj(v)) {
    issues.push(issue(path, 'invalid-allocation'))
    return null
  }
  if (!expectKeys(v, ['id', 'label', 'targetBps', 'relativeBandBps', 'mark', 'riskTags', 'exposure', 'holding'], path, issues)) return null
  if (typeof v.id !== 'string' || !ID_RE.test(v.id)) {
    issues.push(issue(`${path}.id`, 'invalid-id'))
    return null
  }
  if (typeof v.label !== 'string' || v.label.length < 1 || v.label.length > 80) {
    issues.push(issue(`${path}.label`, 'invalid-label'))
    return null
  }
  if (v.targetBps !== null && !(typeof v.targetBps === 'number' && Number.isInteger(v.targetBps) && v.targetBps >= 1 && v.targetBps <= 10000)) {
    issues.push(issue(`${path}.targetBps`, 'invalid-bps'))
    return null
  }
  if (
    v.relativeBandBps !== null &&
    !(typeof v.relativeBandBps === 'number' && Number.isInteger(v.relativeBandBps) && v.relativeBandBps >= 1 && v.relativeBandBps <= 10000)
  ) {
    issues.push(issue(`${path}.relativeBandBps`, 'invalid-bps'))
    return null
  }
  const mark = parseMark(v.mark, `${path}.mark`, issues, today)
  if (!mark) return null
  const riskTags = parseRiskTags(v.riskTags, `${path}.riskTags`, issues)
  if (!riskTags) return null
  const exposure = parseExposure(v.exposure, `${path}.exposure`, issues)
  if (!exposure) return null
  const holding = parseHolding(v.holding, `${path}.holding`, issues)
  if (holding === undefined) return null
  return {
    id: v.id,
    label: v.label,
    targetBps: v.targetBps as number | null,
    relativeBandBps: v.relativeBandBps as number | null,
    mark,
    riskTags,
    exposure,
    holding,
  }
}

function parseResearch(v: unknown, path: string, issues: ValidationIssue[], today?: Day): ResearchPosition | null {
  if (!isObj(v)) {
    issues.push(issue(path, 'invalid-research'))
    return null
  }
  if (!expectKeys(v, ['id', 'label', 'mark', 'instrument', 'candidateRef', 'riskTags', 'exposure', 'holding'], path, issues)) return null
  if (typeof v.id !== 'string' || !ID_RE.test(v.id)) {
    issues.push(issue(`${path}.id`, 'invalid-id'))
    return null
  }
  if (typeof v.label !== 'string' || v.label.length < 1 || v.label.length > 80) {
    issues.push(issue(`${path}.label`, 'invalid-label'))
    return null
  }
  const mark = parseMark(v.mark, `${path}.mark`, issues, today)
  if (!mark) return null
  const instrument = parseInstrument(v.instrument, `${path}.instrument`, issues, VENUES)
  if (instrument === undefined) return null
  const candidateRef = parseInstrument<CandidateRefMarket>(v.candidateRef, `${path}.candidateRef`, issues, CANDIDATE_MARKETS)
  if (candidateRef === undefined) return null
  const riskTags = parseRiskTags(v.riskTags, `${path}.riskTags`, issues)
  if (!riskTags) return null
  const exposure = parseExposure(v.exposure, `${path}.exposure`, issues)
  if (!exposure) return null
  const holding = parseHolding(v.holding, `${path}.holding`, issues)
  if (holding === undefined) return null
  return { id: v.id, label: v.label, mark, instrument, candidateRef, riskTags, exposure, holding }
}

function sequenceDates(anchor: string, intervalMonths: 1 | 3 | 6, dates: string[], path: string, issues: ValidationIssue[]): boolean {
  const allowed = new Set<string>()
  for (let k = 0; k < 2000; k++) allowed.add(addMonths(anchor, k * intervalMonths))
  for (const d of dates) {
    if (!allowed.has(d)) {
      issues.push(issue(path, 'date-not-on-sequence'))
      return false
    }
  }
  return true
}

function parsePlanReview(v: unknown, path: string, issues: ValidationIssue[]): PlanReview | null {
  if (!isObj(v)) {
    issues.push(issue(path, 'invalid-review'))
    return null
  }
  if (!expectKeys(v, ['id', 'anchor', 'intervalMonths', 'completedDates', 'calendarSequence', 'mode'], path, issues)) return null
  if (typeof v.id !== 'string' || !ID_RE.test(v.id)) {
    issues.push(issue(`${path}.id`, 'invalid-id'))
    return null
  }
  if (!isAnchorDay(v.anchor)) {
    issues.push(issue(`${path}.anchor`, 'invalid-anchor'))
    return null
  }
  if (v.intervalMonths !== 1 && v.intervalMonths !== 3 && v.intervalMonths !== 6) {
    issues.push(issue(`${path}.intervalMonths`, 'invalid-interval'))
    return null
  }
  if (!Array.isArray(v.completedDates) || v.completedDates.length > 200 || !v.completedDates.every(isDay)) {
    issues.push(issue(`${path}.completedDates`, 'invalid-dates'))
    return null
  }
  const completedDates = [...new Set(v.completedDates as string[])].sort()
  if (
    typeof v.calendarSequence !== 'number' ||
    !Number.isInteger(v.calendarSequence) ||
    v.calendarSequence < 0 ||
    v.calendarSequence > 10000
  ) {
    issues.push(issue(`${path}.calendarSequence`, 'invalid-sequence'))
    return null
  }
  if (v.mode !== 'calendar-check-band-act' && v.mode !== 'calendar-rebalance') {
    issues.push(issue(`${path}.mode`, 'invalid-enum'))
    return null
  }
  if (!sequenceDates(v.anchor, v.intervalMonths, completedDates, `${path}.completedDates`, issues)) return null
  return {
    id: v.id,
    anchor: v.anchor,
    intervalMonths: v.intervalMonths,
    completedDates,
    calendarSequence: v.calendarSequence,
    mode: v.mode,
  }
}

function parseContribution(v: unknown, path: string, issues: ValidationIssue[]): Contribution | null {
  if (!isObj(v)) {
    issues.push(issue(path, 'invalid-contribution'))
    return null
  }
  if (!expectKeys(v, ['id', 'label', 'amount', 'intervalMonths', 'anchor', 'enabled', 'acknowledgedDates'], path, issues)) return null
  if (typeof v.id !== 'string' || !ID_RE.test(v.id)) {
    issues.push(issue(`${path}.id`, 'invalid-id'))
    return null
  }
  if (typeof v.label !== 'string' || v.label.length < 1 || v.label.length > 80) {
    issues.push(issue(`${path}.label`, 'invalid-label'))
    return null
  }
  const amount = parseMoney(v.amount, `${path}.amount`, issues)
  if (!amount) return null
  if (v.intervalMonths !== 1 && v.intervalMonths !== 3) {
    issues.push(issue(`${path}.intervalMonths`, 'invalid-interval'))
    return null
  }
  if (!isAnchorDay(v.anchor)) {
    issues.push(issue(`${path}.anchor`, 'invalid-anchor'))
    return null
  }
  if (typeof v.enabled !== 'boolean') {
    issues.push(issue(`${path}.enabled`, 'invalid-boolean'))
    return null
  }
  if (!Array.isArray(v.acknowledgedDates) || v.acknowledgedDates.length > 200 || !v.acknowledgedDates.every(isDay)) {
    issues.push(issue(`${path}.acknowledgedDates`, 'invalid-dates'))
    return null
  }
  const acknowledgedDates = [...new Set(v.acknowledgedDates as string[])].sort()
  if (!sequenceDates(v.anchor, v.intervalMonths, acknowledgedDates, `${path}.acknowledgedDates`, issues)) return null
  return {
    id: v.id,
    label: v.label,
    amount,
    intervalMonths: v.intervalMonths,
    anchor: v.anchor,
    enabled: v.enabled,
    acknowledgedDates,
  }
}

function parseSnapshot(v: unknown, path: string, issues: ValidationIssue[], today?: Day): CheckSnapshot | null {
  if (!isObj(v)) {
    issues.push(issue(path, 'invalid-snapshot'))
    return null
  }
  if (!expectKeys(v, ['funding', 'core', 'coreTotalOnly', 'research', 'researchTotalOnly', 'reserve'], path, issues)) return null
  const funding = parseBudget(v.funding, `${path}.funding`, issues)
  if (!funding) return null
  if (!Array.isArray(v.core) || !Array.isArray(v.research)) {
    issues.push(issue(path, 'invalid-snapshot-arrays'))
    return null
  }
  if (v.core.length + v.research.length > 200) {
    issues.push(issue(path, 'too-many-rows'))
    return null
  }
  const core: Allocation[] = []
  for (let i = 0; i < v.core.length; i++) {
    const row = parseAllocation(v.core[i], `${path}.core[${i}]`, issues, today)
    if (!row) return null
    core.push(row)
  }
  const research: ResearchPosition[] = []
  for (let i = 0; i < v.research.length; i++) {
    const row = parseResearch(v.research[i], `${path}.research[${i}]`, issues, today)
    if (!row) return null
    research.push(row)
  }
  const coreTotalOnly = v.coreTotalOnly === null ? null : parseMark(v.coreTotalOnly, `${path}.coreTotalOnly`, issues, today)
  if (v.coreTotalOnly !== null && !coreTotalOnly) return null
  const researchTotalOnly = v.researchTotalOnly === null ? null : parseMark(v.researchTotalOnly, `${path}.researchTotalOnly`, issues, today)
  if (v.researchTotalOnly !== null && !researchTotalOnly) return null
  const reserve = parseMark(v.reserve, `${path}.reserve`, issues, today)
  if (!reserve) return null
  return { funding, core, coreTotalOnly, research, researchTotalOnly, reserve }
}

function parseHistory(v: unknown, path: string, issues: ValidationIssue[], today?: Day): ReviewRecord | null {
  if (!isObj(v)) {
    issues.push(issue(path, 'invalid-history'))
    return null
  }
  if (
    !expectKeys(
      v,
      ['id', 'scheduleId', 'scheduledDate', 'checkedAt', 'asOf', 'outcome', 'note', 'snapshot', 'simulation'],
      path,
      issues,
    )
  )
    return null
  if (typeof v.id !== 'string' || !ID_RE.test(v.id)) {
    issues.push(issue(`${path}.id`, 'invalid-id'))
    return null
  }
  if (v.scheduleId !== null && (typeof v.scheduleId !== 'string' || !ID_RE.test(v.scheduleId))) {
    issues.push(issue(`${path}.scheduleId`, 'invalid-id'))
    return null
  }
  if (v.scheduledDate !== null && !isDay(v.scheduledDate)) {
    issues.push(issue(`${path}.scheduledDate`, 'invalid-day'))
    return null
  }
  if (!isInstant(v.checkedAt)) {
    issues.push(issue(`${path}.checkedAt`, 'invalid-instant'))
    return null
  }
  if (!isDay(v.asOf)) {
    issues.push(issue(`${path}.asOf`, 'invalid-day'))
    return null
  }
  if (today && (v.asOf as string) > today) {
    issues.push(issue(`${path}.asOf`, 'asOf-future'))
    return null
  }
  if (!OUTCOMES.includes(v.outcome as (typeof OUTCOMES)[number])) {
    issues.push(issue(`${path}.outcome`, 'invalid-enum'))
    return null
  }
  if (typeof v.note !== 'string' || v.note.length > 1000) {
    issues.push(issue(`${path}.note`, 'invalid-note'))
    return null
  }
  const snapshot = parseSnapshot(v.snapshot, `${path}.snapshot`, issues, today)
  if (!snapshot) return null
  const simulation = v.simulation
  if (simulation !== undefined && (!isReviewSimulation(simulation) || simulation.asOf !== v.asOf)) {
    issues.push(issue(`${path}.simulation`, 'invalid-review-simulation'))
    return null
  }
  return {
    ...(simulation && { simulation }),
    id: v.id,
    scheduleId: v.scheduleId as string | null,
    scheduledDate: v.scheduledDate as string | null,
    checkedAt: v.checkedAt,
    asOf: v.asOf,
    outcome: v.outcome as ReviewRecord['outcome'],
    note: v.note,
    snapshot,
  }
}

function parseAnnual(v: unknown, path: string, issues: ValidationIssue[]): AnnualReview | null {
  if (!isObj(v)) {
    issues.push(issue(path, 'invalid-annual'))
    return null
  }
  if (!expectKeys(v, ['id', 'year', 'at', 'followedRules', 'changedNeeds', 'nextVerification'], path, issues)) return null
  if (typeof v.id !== 'string' || !ID_RE.test(v.id)) {
    issues.push(issue(`${path}.id`, 'invalid-id'))
    return null
  }
  if (typeof v.year !== 'number' || !Number.isInteger(v.year) || v.year < 1900 || v.year > 2200) {
    issues.push(issue(`${path}.year`, 'invalid-year'))
    return null
  }
  if (!isInstant(v.at)) {
    issues.push(issue(`${path}.at`, 'invalid-instant'))
    return null
  }
  for (const f of ['followedRules', 'changedNeeds', 'nextVerification'] as const) {
    if (typeof v[f] !== 'string' || (v[f] as string).length > 1000) {
      issues.push(issue(`${path}.${f}`, 'invalid-text'))
      return null
    }
  }
  return {
    id: v.id,
    year: v.year,
    at: v.at,
    followedRules: v.followedRules as string,
    changedNeeds: v.changedNeeds as string,
    nextVerification: v.nextVerification as string,
  }
}

function uniqueIds(ids: string[], path: string, issues: ValidationIssue[]): boolean {
  if (new Set(ids).size !== ids.length) {
    issues.push(issue(path, 'duplicate-id'))
    return false
  }
  return true
}

type Upgrade = { ok: true; value: Record<string, unknown> } | { ok: false; issue: ValidationIssue }

/**
 * 对文档里所有持仓行（core / research / history[].snapshot.core / research）做同一种行级升级。
 * rowFn 返回 { row: 升级后的行 }，或 { issue } 表示该行本来就带着新版本才有的键（旧合约里没有，按未知字段拒绝）。
 */
type RowUpgrade = { row: Record<string, unknown> } | { issue: ValidationIssue }
function upgradeRows(raw: Record<string, unknown>, version: number, rowFn: (row: Record<string, unknown>, path: string) => RowUpgrade): Upgrade {
  let bad: ValidationIssue | null = null
  const mapRows = (rows: unknown, path: string): unknown => {
    if (!Array.isArray(rows)) return rows
    return rows.map((row: unknown, i: number) => {
      if (!isObj(row)) return row
      const next = rowFn(row, `${path}[${i}]`)
      if ('issue' in next) {
        bad ??= next.issue
        return row
      }
      return next.row
    })
  }
  const value: Record<string, unknown> = {
    ...raw,
    schemaVersion: version,
    core: mapRows(raw.core, 'core'),
    research: mapRows(raw.research, 'research'),
  }
  if (Array.isArray(raw.history)) {
    value.history = raw.history.map((rec: unknown, i: number) => {
      if (!isObj(rec) || !isObj(rec.snapshot)) return rec
      return {
        ...rec,
        snapshot: {
          ...rec.snapshot,
          core: mapRows(rec.snapshot.core, `history[${i}].snapshot.core`),
          research: mapRows(rec.snapshot.research, `history[${i}].snapshot.research`),
        },
      }
    })
  }
  if (bad) return { ok: false, issue: bad }
  return { ok: true, value }
}

/**
 * v1 → v2 无损升级（只加字段，不改已有值）：
 * - core / research / history[].snapshot 里的每一行补 exposure: { currency: null, market: null }
 * - v1 的 candidateRef 只有 cn/hk/us，本身就是 v2 的子集，原样保留
 * v1 行里本来就有 exposure 视为未知字段拒绝（v1 合约里没有这个键）。只处理形状，其余仍走严格校验。
 */
function upgradeV1Raw(raw: Record<string, unknown>): Upgrade {
  return upgradeRows(raw, 2, (row, path) =>
    'exposure' in row ? { issue: issue(`${path}.exposure`, 'unknown-field') } : { row: { ...row, exposure: { currency: null, market: null } } },
  )
}

/**
 * v2 → v3 无损升级（只加字段，不改已有值）：
 * - 每一行的 exposure 补 sector: null；每一行补 holding: null
 * v2 行里本来就有 holding、exposure 里本来就有 sector 视为未知字段拒绝（v2 合约里没有）。
 * exposure 不是对象时原样留给严格校验报错。
 */
function upgradeV2Raw(raw: Record<string, unknown>): Upgrade {
  if (Array.isArray(raw.history) && raw.history.some(rec => isObj(rec) && 'simulation' in rec)) {
    return { ok: false, issue: issue('history.simulation', 'unknown-field') }
  }
  return upgradeRows(raw, 3, (row, path) => {
    if ('holding' in row) return { issue: issue(`${path}.holding`, 'unknown-field') }
    const exposure = row.exposure
    if (isObj(exposure) && 'sector' in exposure) return { issue: issue(`${path}.exposure.sector`, 'unknown-field') }
    return { row: { ...row, exposure: isObj(exposure) ? { ...exposure, sector: null } : exposure, holding: null } }
  })
}

export type DowngradePlanResult =
  | { ok: true; value: Record<string, unknown> }
  | { ok: false; reason: 'v2-only-data' | 'v3-only-data' | 'payload-too-large' }

/** 仅在 v3 新增信息都为空时生成 v2；否则明确拒绝，绝不静默删持仓或行业。 */
export function downgradePlanDocumentToV2(doc: PlanDocument): DowngradePlanResult {
  if (doc.history.some(record => record.simulation)) return { ok: false, reason: 'v3-only-data' }
  // 每月检查日（intervalMonths 1）是 2026-12-21 起新增，旧客户端只认 3 / 6
  if (doc.review?.intervalMonths === 1) return { ok: false, reason: 'v3-only-data' }
  let lossless = true
  const strip = (row: Allocation | ResearchPosition): Record<string, unknown> => {
    if (row.holding !== null || row.exposure.sector !== null) lossless = false
    const { holding: _holding, ...rest } = row
    return { ...rest, exposure: { currency: row.exposure.currency, market: row.exposure.market } }
  }
  const value = {
    ...doc,
    schemaVersion: 2,
    core: doc.core.map(strip),
    research: doc.research.map(strip),
    history: doc.history.map(record => ({
      ...record,
      snapshot: {
        ...record.snapshot,
        core: record.snapshot.core.map(strip),
        research: record.snapshot.research.map(strip),
      },
    })),
  }
  if (!lossless) return { ok: false, reason: 'v3-only-data' }
  if (utf8Len(JSON.stringify(value)) > MAX_PLAN_V2_BYTES) return { ok: false, reason: 'payload-too-large' }
  return { ok: true, value }
}

/** 仅在 v2 / v3 新增信息都为空时生成旧客户端可解析的 v1；否则明确拒绝。 */
export function downgradePlanDocumentToV1(doc: PlanDocument): DowngradePlanResult {
  if (doc.history.some(record => record.simulation)) return { ok: false, reason: 'v3-only-data' }
  if (doc.review?.intervalMonths === 1) return { ok: false, reason: 'v3-only-data' }
  // 用可变盒装，避免回调里赋值后 TS 仍把字面量收窄成 1
  const need = { v: 1 }
  const bump = (n: 2 | 3): void => {
    if (n > need.v) need.v = n
  }
  const strip = (row: Allocation | ResearchPosition): Record<string, unknown> => {
    if (row.holding !== null || row.exposure.sector !== null) bump(3)
    if (row.exposure.currency !== null || row.exposure.market !== null) bump(2)
    const { exposure: _exposure, holding: _holding, ...rest } = row
    return rest
  }
  const research = (row: ResearchPosition): Record<string, unknown> => {
    if (row.candidateRef !== null && !['cn', 'hk', 'us'].includes(row.candidateRef.market)) bump(2)
    return strip(row)
  }
  const value = {
    ...doc,
    schemaVersion: 1,
    core: doc.core.map(strip),
    research: doc.research.map(research),
    history: doc.history.map(record => ({
      ...record,
      snapshot: {
        ...record.snapshot,
        core: record.snapshot.core.map(strip),
        research: record.snapshot.research.map(research),
      },
    })),
  }
  if (need.v === 3) return { ok: false, reason: 'v3-only-data' }
  if (need.v === 2) return { ok: false, reason: 'v2-only-data' }
  if (utf8Len(JSON.stringify(value)) > MAX_PLAN_BYTES) return { ok: false, reason: 'payload-too-large' }
  return { ok: true, value }
}

export type ParsePlanResult = { ok: true; value: PlanDocument } | { ok: false; issues: ValidationIssue[] }

/**
 * 解析 PlanDocument。可接受 unknown 或原始 JSON 字符串（先限长再 parse）。
 * 未知 schema/字段拒绝；不 `as PlanDocument`。
 */
export function parsePlanDocument(input: unknown, today?: Day): ParsePlanResult {
  const issues: ValidationIssue[] = []

  let raw: unknown = input
  let inputBytes: number | null = null
  if (typeof input === 'string') {
    inputBytes = utf8Len(input)
    if (inputBytes > MAX_PLAN_V3_BYTES) {
      return { ok: false, issues: [issue('$', 'payload-too-large')] }
    }
    try {
      raw = JSON.parse(input) as unknown
    } catch {
      return { ok: false, issues: [issue('$', 'invalid-json')] }
    }
  } else if (isObj(input)) {
    // 对象已 parse：再查序列化体积
    try {
      const serialized = JSON.stringify(input)
      if (typeof serialized !== 'string') return { ok: false, issues: [issue('$', 'invalid-json')] }
      inputBytes = utf8Len(serialized)
      if (inputBytes > MAX_PLAN_V3_BYTES) {
        return { ok: false, issues: [issue('$', 'payload-too-large')] }
      }
    } catch {
      return { ok: false, issues: [issue('$', 'invalid-json')] }
    }
  }

  if (!isObj(raw)) return { ok: false, issues: [issue('$', 'not-object')] }
  let docRaw: Record<string, unknown> = raw
  // 逐级升级：v1 → v2 → v3；每一步只加字段（见 upgradeV1Raw / upgradeV2Raw）
  if (docRaw.schemaVersion === 1) {
    if (inputBytes !== null && inputBytes > MAX_PLAN_BYTES) {
      return { ok: false, issues: [issue('$', 'payload-too-large')] }
    }
    const upgraded = upgradeV1Raw(docRaw)
    if (!upgraded.ok) return { ok: false, issues: [upgraded.issue] }
    docRaw = upgraded.value
    if (utf8Len(JSON.stringify(docRaw)) > MAX_PLAN_V2_BYTES) {
      return { ok: false, issues: [issue('$', 'payload-too-large')] }
    }
  }
  if (docRaw.schemaVersion === 2) {
    if (inputBytes !== null && inputBytes > MAX_PLAN_V2_BYTES) {
      return { ok: false, issues: [issue('$', 'payload-too-large')] }
    }
    const upgraded = upgradeV2Raw(docRaw)
    if (!upgraded.ok) return { ok: false, issues: [upgraded.issue] }
    docRaw = upgraded.value
    if (utf8Len(JSON.stringify(docRaw)) > MAX_PLAN_V3_BYTES) {
      return { ok: false, issues: [issue('$', 'payload-too-large')] }
    }
  }
  if (docRaw.schemaVersion !== PLAN_SCHEMA_VERSION) {
    return { ok: false, issues: [issue('schemaVersion', 'unsupported-schema')] }
  }
  const parsedRaw = docRaw

  const topKeys = [
    'schemaVersion',
    'id',
    'localRevision',
    'createdAt',
    'updatedAt',
    'wizard',
    'assessment',
    'funding',
    'limits',
    'core',
    'coreTotalOnly',
    'research',
    'researchTotalOnly',
    'researchCompleteAt',
    'review',
    'contributions',
    'history',
    'annualReviews',
    'migration',
    'notifications',
  ] as const
  if (!expectKeys(parsedRaw, topKeys, '$', issues)) return { ok: false, issues }

  if (typeof parsedRaw.id !== 'string' || !ID_RE.test(parsedRaw.id)) issues.push(issue('id', 'invalid-id'))
  if (
    typeof parsedRaw.localRevision !== 'number' ||
    !Number.isInteger(parsedRaw.localRevision) ||
    parsedRaw.localRevision < 1 ||
    !Number.isSafeInteger(parsedRaw.localRevision)
  ) {
    issues.push(issue('localRevision', 'invalid-revision'))
  }
  if (!isInstant(parsedRaw.createdAt)) issues.push(issue('createdAt', 'invalid-instant'))
  if (!isInstant(parsedRaw.updatedAt)) issues.push(issue('updatedAt', 'invalid-instant'))

  if (!isObj(parsedRaw.wizard) || !expectKeys(parsedRaw.wizard, ['nextStep', 'completed', 'skippedSteps'], 'wizard', issues)) {
    return { ok: false, issues: issues.length ? issues : [issue('wizard', 'invalid')] }
  }
  const step = parsedRaw.wizard.nextStep
  if (step !== 1 && step !== 2 && step !== 3 && step !== 4) issues.push(issue('wizard.nextStep', 'invalid-step'))
  if (typeof parsedRaw.wizard.completed !== 'boolean') issues.push(issue('wizard.completed', 'invalid-boolean'))
  if (
    !Array.isArray(parsedRaw.wizard.skippedSteps) ||
    !parsedRaw.wizard.skippedSteps.every((s: unknown) => s === 1 || s === 2 || s === 3 || s === 4)
  ) {
    issues.push(issue('wizard.skippedSteps', 'invalid-steps'))
  }

  let assessment: PlanDocument['assessment'] = null
  if (parsedRaw.assessment !== null) {
    if (!isObj(parsedRaw.assessment) || !expectKeys(parsedRaw.assessment, ['questionnaireVersion', 'rulesVersion', 'answers', 'assessedAt', 'selectedRoute', 'importedAt'], 'assessment', issues)) {
      return { ok: false, issues }
    }
    const a = parsedRaw.assessment
    if (typeof a.questionnaireVersion !== 'number' || !Number.isInteger(a.questionnaireVersion) || a.questionnaireVersion < 1) {
      issues.push(issue('assessment.questionnaireVersion', 'invalid-version'))
    }
    if (typeof a.rulesVersion !== 'number' || !Number.isInteger(a.rulesVersion) || a.rulesVersion < 1) {
      issues.push(issue('assessment.rulesVersion', 'invalid-version'))
    }
    const answers: Answers = sanitizeAnswers(a.answers)
    if (a.assessedAt !== null && !isInstant(a.assessedAt)) issues.push(issue('assessment.assessedAt', 'invalid-instant'))
    if (a.selectedRoute !== null && !ROUTES.includes(a.selectedRoute as Route)) {
      issues.push(issue('assessment.selectedRoute', 'invalid-route'))
    }
    if (!isInstant(a.importedAt)) issues.push(issue('assessment.importedAt', 'invalid-instant'))
    if (issues.length === 0) {
      assessment = {
        questionnaireVersion: a.questionnaireVersion as number,
        rulesVersion: a.rulesVersion as number,
        answers,
        assessedAt: a.assessedAt as Instant | null,
        selectedRoute: a.selectedRoute as Route | null,
        importedAt: a.importedAt as Instant,
      }
    }
  }

  if (!isObj(parsedRaw.funding)) {
    issues.push(issue('funding', 'invalid'))
    return { ok: false, issues }
  }
  if (
    !expectKeys(
      parsedRaw.funding,
      [
        'monthlyNecessaryExpense',
        'emergencyMonths',
        'recentNeedAmount',
        'earliestUse',
        'highInterestDebt',
        'budgets',
        'reserveActual',
        'legacyAnnualExpense',
      ],
      'funding',
      issues,
    )
  ) {
    return { ok: false, issues }
  }
  const f = parsedRaw.funding
  const monthlyNecessaryExpense = f.monthlyNecessaryExpense === null ? null : parseMoney(f.monthlyNecessaryExpense, 'funding.monthlyNecessaryExpense', issues)
  if (f.monthlyNecessaryExpense !== null && !monthlyNecessaryExpense) return { ok: false, issues }
  if (
    f.emergencyMonths !== null &&
    !(typeof f.emergencyMonths === 'number' && Number.isInteger(f.emergencyMonths) && f.emergencyMonths >= 1 && f.emergencyMonths <= 60)
  ) {
    issues.push(issue('funding.emergencyMonths', 'invalid-months'))
  }
  const recentNeedAmount = f.recentNeedAmount === null ? null : parseMoney(f.recentNeedAmount, 'funding.recentNeedAmount', issues)
  if (f.recentNeedAmount !== null && !recentNeedAmount) return { ok: false, issues }
  if (f.earliestUse !== null && !EARLIEST.includes(f.earliestUse as (typeof EARLIEST)[number])) {
    issues.push(issue('funding.earliestUse', 'invalid-enum'))
  }
  if (f.highInterestDebt !== null && typeof f.highInterestDebt !== 'boolean') {
    issues.push(issue('funding.highInterestDebt', 'invalid-boolean'))
  }
  const budgets = parseBudget(f.budgets, 'funding.budgets', issues)
  if (!budgets) return { ok: false, issues }
  const reserveActual = parseMark(f.reserveActual, 'funding.reserveActual', issues, today)
  if (!reserveActual) return { ok: false, issues }
  const legacyAnnualExpense = f.legacyAnnualExpense === null ? null : parseMoney(f.legacyAnnualExpense, 'funding.legacyAnnualExpense', issues)
  if (f.legacyAnnualExpense !== null && !legacyAnnualExpense) return { ok: false, issues }

  if (!isObj(parsedRaw.limits) || !expectKeys(parsedRaw.limits, ['researchCapBps', 'singleStockCapBps', 'confirmedAt', 'increaseAcknowledgedAt'], 'limits', issues)) {
    return { ok: false, issues }
  }
  const lim = parsedRaw.limits
  if (
    lim.researchCapBps !== null &&
    !(typeof lim.researchCapBps === 'number' && Number.isInteger(lim.researchCapBps) && lim.researchCapBps >= 0 && lim.researchCapBps <= 2000)
  ) {
    issues.push(issue('limits.researchCapBps', 'invalid-bps'))
  }
  if (
    lim.singleStockCapBps !== null &&
    !(typeof lim.singleStockCapBps === 'number' && Number.isInteger(lim.singleStockCapBps) && lim.singleStockCapBps >= 1 && lim.singleStockCapBps <= 10000)
  ) {
    issues.push(issue('limits.singleStockCapBps', 'invalid-bps'))
  }
  if (lim.confirmedAt !== null && !isInstant(lim.confirmedAt)) issues.push(issue('limits.confirmedAt', 'invalid-instant'))
  if (lim.increaseAcknowledgedAt !== null && !isInstant(lim.increaseAcknowledgedAt)) {
    issues.push(issue('limits.increaseAcknowledgedAt', 'invalid-instant'))
  }
  if (
    typeof lim.researchCapBps === 'number' &&
    lim.researchCapBps > 500 &&
    lim.increaseAcknowledgedAt === null
  ) {
    // 提高主动上限至>500须两项本人声明并保存 increaseAcknowledgedAt——校验层要求有确认时刻
    issues.push(issue('limits.increaseAcknowledgedAt', 'required-for-high-cap'))
  }

  if (!Array.isArray(parsedRaw.core) || !Array.isArray(parsedRaw.research)) {
    issues.push(issue('core', 'invalid-array'))
    return { ok: false, issues }
  }
  if (parsedRaw.core.length + parsedRaw.research.length > 200) {
    issues.push(issue('core', 'too-many-rows'))
    return { ok: false, issues }
  }
  const core: Allocation[] = []
  for (let i = 0; i < parsedRaw.core.length; i++) {
    const row = parseAllocation(parsedRaw.core[i], `core[${i}]`, issues, today)
    if (!row) return { ok: false, issues }
    core.push(row)
  }
  const research: ResearchPosition[] = []
  for (let i = 0; i < parsedRaw.research.length; i++) {
    const row = parseResearch(parsedRaw.research[i], `research[${i}]`, issues, today)
    if (!row) return { ok: false, issues }
    research.push(row)
  }
  if (!uniqueIds(core.map(c => c.id), 'core', issues)) return { ok: false, issues }
  if (!uniqueIds(research.map(c => c.id), 'research', issues)) return { ok: false, issues }

  const coreTotalOnly = parsedRaw.coreTotalOnly === null ? null : parseMark(parsedRaw.coreTotalOnly, 'coreTotalOnly', issues, today)
  if (parsedRaw.coreTotalOnly !== null && !coreTotalOnly) return { ok: false, issues }
  if (core.length > 0 && coreTotalOnly !== null) {
    issues.push(issue('coreTotalOnly', 'mutex-with-core'))
    return { ok: false, issues }
  }
  const researchTotalOnly = parsedRaw.researchTotalOnly === null ? null : parseMark(parsedRaw.researchTotalOnly, 'researchTotalOnly', issues, today)
  if (parsedRaw.researchTotalOnly !== null && !researchTotalOnly) return { ok: false, issues }
  if (research.length > 0 && researchTotalOnly !== null) {
    issues.push(issue('researchTotalOnly', 'mutex-with-research'))
    return { ok: false, issues }
  }
  if (parsedRaw.researchCompleteAt !== null && !isInstant(parsedRaw.researchCompleteAt)) {
    issues.push(issue('researchCompleteAt', 'invalid-instant'))
  }

  const review = parsedRaw.review === null ? null : parsePlanReview(parsedRaw.review, 'review', issues)
  if (parsedRaw.review !== null && !review) return { ok: false, issues }

  if (!Array.isArray(parsedRaw.contributions) || parsedRaw.contributions.length > 30) {
    issues.push(issue('contributions', 'too-many'))
    return { ok: false, issues }
  }
  const contributions: Contribution[] = []
  for (let i = 0; i < parsedRaw.contributions.length; i++) {
    const row = parseContribution(parsedRaw.contributions[i], `contributions[${i}]`, issues)
    if (!row) return { ok: false, issues }
    contributions.push(row)
  }
  if (!uniqueIds(contributions.map(c => c.id), 'contributions', issues)) return { ok: false, issues }

  if (!Array.isArray(parsedRaw.history) || parsedRaw.history.length > 100) {
    issues.push(issue('history', 'too-many'))
    return { ok: false, issues }
  }
  const history: ReviewRecord[] = []
  for (let i = 0; i < parsedRaw.history.length; i++) {
    const row = parseHistory(parsedRaw.history[i], `history[${i}]`, issues, today)
    if (!row) return { ok: false, issues }
    history.push(row)
  }

  if (!Array.isArray(parsedRaw.annualReviews) || parsedRaw.annualReviews.length > 20) {
    issues.push(issue('annualReviews', 'too-many'))
    return { ok: false, issues }
  }
  const annualReviews: AnnualReview[] = []
  for (let i = 0; i < parsedRaw.annualReviews.length; i++) {
    const row = parseAnnual(parsedRaw.annualReviews[i], `annualReviews[${i}]`, issues)
    if (!row) return { ok: false, issues }
    annualReviews.push(row)
  }
  const allIds = [...history.map(h => h.id), ...annualReviews.map(a => a.id)]
  if (!uniqueIds(allIds, 'history+annualReviews', issues)) return { ok: false, issues }

  let migration: PlanDocument['migration'] = null
  if (parsedRaw.migration !== null) {
    if (!isObj(parsedRaw.migration) || !expectKeys(parsedRaw.migration, ['confirmedAt', 'legacy', 'start'], 'migration', issues)) {
      return { ok: false, issues }
    }
    const migrationRaw = parsedRaw.migration as Record<string, unknown>
    if (!isInstant(migrationRaw.confirmedAt)) issues.push(issue('migration.confirmedAt', 'invalid-instant'))
    const parseSrc = (key: 'legacy' | 'start'): { fingerprint: string; imported: boolean } | null => {
      const src = migrationRaw[key]
      if (src === null) return null
      if (!isObj(src) || !expectKeys(src, ['fingerprint', 'imported'], `migration.${key}`, issues)) return null
      if (typeof src.fingerprint !== 'string' || src.fingerprint.length < 1 || src.fingerprint.length > 128) {
        issues.push(issue(`migration.${key}.fingerprint`, 'invalid'))
        return null
      }
      if (typeof src.imported !== 'boolean') {
        issues.push(issue(`migration.${key}.imported`, 'invalid-boolean'))
        return null
      }
      return { fingerprint: src.fingerprint, imported: src.imported }
    }
    const legacy = parseSrc('legacy')
    const start = parseSrc('start')
    if (issues.some(i => i.path.startsWith('migration'))) return { ok: false, issues }
    migration = {
      confirmedAt: migrationRaw.confirmedAt as Instant,
      legacy,
      start,
    }
  }

  if (!isObj(parsedRaw.notifications) || !expectKeys(parsedRaw.notifications, ['ownerWeeklyEnabled'], 'notifications', issues)) {
    return { ok: false, issues }
  }
  if (typeof parsedRaw.notifications.ownerWeeklyEnabled !== 'boolean') {
    issues.push(issue('notifications.ownerWeeklyEnabled', 'invalid-boolean'))
  }

  if (issues.length) return { ok: false, issues }

  const value: PlanDocument = {
    schemaVersion: PLAN_SCHEMA_VERSION,
    id: parsedRaw.id as string,
    localRevision: parsedRaw.localRevision as number,
    createdAt: parsedRaw.createdAt as Instant,
    updatedAt: parsedRaw.updatedAt as Instant,
    wizard: {
      nextStep: parsedRaw.wizard.nextStep as 1 | 2 | 3 | 4,
      completed: parsedRaw.wizard.completed as boolean,
      skippedSteps: [...(parsedRaw.wizard.skippedSteps as (1 | 2 | 3 | 4)[])],
    },
    assessment,
    funding: {
      monthlyNecessaryExpense,
      emergencyMonths: f.emergencyMonths as number | null,
      recentNeedAmount,
      earliestUse: f.earliestUse as PlanDocument['funding']['earliestUse'],
      highInterestDebt: f.highInterestDebt as boolean | null,
      budgets,
      reserveActual,
      legacyAnnualExpense,
    },
    limits: {
      researchCapBps: lim.researchCapBps as number | null,
      singleStockCapBps: lim.singleStockCapBps as number | null,
      confirmedAt: lim.confirmedAt as Instant | null,
      increaseAcknowledgedAt: lim.increaseAcknowledgedAt as Instant | null,
    },
    core,
    coreTotalOnly,
    research,
    researchTotalOnly,
    researchCompleteAt: parsedRaw.researchCompleteAt as Instant | null,
    review,
    contributions,
    history,
    annualReviews,
    migration,
    notifications: { ownerWeeklyEnabled: parsedRaw.notifications.ownerWeeklyEnabled as boolean },
  }
  return { ok: true, value }
}
