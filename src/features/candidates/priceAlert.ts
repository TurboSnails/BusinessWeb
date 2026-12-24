// 候选池「触及条件价」规则：纯函数，不读 DOM / localStorage，日后服务端定时任务可直接复用。
// 只按收盘价判断；行情过期、币种不同、盘中价都不比较，并说明原因。这是复核提示，不是买卖信号。
import { autoDcfExclusion } from '../dcf/participation.js'
import { reconcileValuations, type Reconciliation } from '../valuation-reconcile/reconcile.js'
import { thresholdInRange, validAlertRule, ALERT_ANCHOR_LABEL } from './validation.js'
import type { AlertAnchor, AlertAnchorType, AlertCurrency, AlertDirection, CandidateAlertRule } from './validation.js'

/** 一条带日期的价格观测（收盘价） */
export interface PriceObservation {
  price: number
  currency: string
  /** 行情所属交易日 YYYY-MM-DD（不是抓取时间） */
  date: string
  /** 来源说明，如「自动 DCF 预填库」「公司页价格锚点」 */
  source: string
  /** 收盘前的盘中价：只按收盘价判断，所以跳过 */
  intraday?: boolean
}

export type SkipReason = 'disabled' | 'snoozed' | 'seen' | 'no-price' | 'stale' | 'currency-mismatch' | 'invalid' | 'valuation-unreliable'
export type PriceAlertEvaluation =
  | { status: 'hit'; observation: PriceObservation }
  | { status: 'clear'; observation: PriceObservation }
  | { status: 'skipped'; reason: SkipReason; observation?: PriceObservation }

export const SKIP_TEXT: Record<SkipReason, string> = {
  disabled: '提醒已关闭',
  snoozed: '已暂停',
  seen: '这一行情日已看过',
  'no-price': '没有可用的收盘价',
  stale: '行情未更新，暂停判断',
  'currency-mismatch': '条件价和行情币种不同，不比较',
  invalid: '提醒设置不完整或条件价不合理',
  'valuation-unreliable': '估值待核，暂停判断',
}

/** 行情日期超过这么多个交易日（按工作日计，不含节假日表）就不判断 */
export const STALE_TRADING_DAYS = 2
export const SNOOZE_DAYS = 7

const DAY = /^\d{4}-\d{2}-\d{2}$/
const utc = (day: string): number => Date.parse(`${day}T00:00:00Z`)
const validDay = (day: string): boolean => DAY.test(day) && Number.isFinite(utc(day))

/** (from, to] 之间的工作日数；节假日按交易日算，因此长假后会更早判为过期（宁可不判，也不误判） */
export function tradingDaysBetween(from: string, to: string): number {
  let n = 0
  for (let t = utc(from) + 86_400_000, end = utc(to); t <= end; t += 86_400_000) {
    const wd = new Date(t).getUTCDay()
    if (wd !== 0 && wd !== 6) n++
  }
  return n
}

export const addDays = (day: string, days: number): string => new Date(utc(day) + days * 86_400_000).toISOString().slice(0, 10)

const usable = (o: PriceObservation, today: string): boolean =>
  Number.isFinite(o.price) && o.price > 0 && validDay(o.date) && o.date <= today && !o.intraday

/** 同币种中行情日期最新的一条；同日先出现的优先（调用方按来源优先级排序） */
export function pickObservation(observations: PriceObservation[], currency: string, today: string): PriceObservation | undefined {
  return observations.filter(o => usable(o, today) && o.currency === currency)
    .reduce<PriceObservation | undefined>((best, o) => (!best || o.date > best.date ? o : best), undefined)
}

/** 比较规则：price-below 为 价格 ≤ 条件价，price-above 为 价格 ≥ 条件价；相等算触及 */
export const reached = (kind: AlertDirection, price: number, threshold: number): boolean =>
  kind === 'price-below' ? price <= threshold : price >= threshold

/**
 * 判断一条价位提醒。
 * @param today 判断日 YYYY-MM-DD（站内用本地日期，服务端用对应市场的交易日）
 */
export function evaluatePriceAlert(alert: CandidateAlertRule, observations: PriceObservation[], today: string, valuationReliable?: boolean): PriceAlertEvaluation {
  if (!validAlertRule(alert)) return { status: 'skipped', reason: 'invalid' }
  if (!alert.enabled) return { status: 'skipped', reason: 'disabled' }
  if (alert.snoozedUntil && today < alert.snoozedUntil) return { status: 'skipped', reason: 'snoozed' }
  if ((alert.anchor.type === 'research-bear' || alert.anchor.type === 'research-base') && valuationReliable === false)
    return { status: 'skipped', reason: 'valuation-unreliable' }
  const observation = pickObservation(observations, alert.currency, today)
  if (!observation) {
    const other = observations.some(o => usable(o, today))
    return { status: 'skipped', reason: other ? 'currency-mismatch' : 'no-price' }
  }
  if (tradingDaysBetween(observation.date, today) > STALE_TRADING_DAYS) return { status: 'skipped', reason: 'stale', observation }
  if (!reached(alert.kind, observation.price, alert.threshold)) return { status: 'clear', observation }
  if (alert.lastSeenAt && alert.lastSeenAt.slice(0, 10) >= observation.date) return { status: 'skipped', reason: 'seen', observation }
  return { status: 'hit', observation }
}

// ── 预填：条件价从研究数据来，每个候选都写明来源与日期；研究与自动 DCF 先对账再并排列出（TODO 4.1）──
export interface AnchorOption extends AlertAnchor { currency: AlertCurrency; label: string; note?: string }

/** 研究估值区间（CompanyValuation.value）与自动 DCF 的必要字段，避免本模块依赖页面数据层 */
export interface AnchorInputs {
  valuation?: { currency: string; asOf: string; value: null | { low: number; base: number; high?: number; kind?: string; date: string | null; primaryMethod: string } }
  valuationReliable?: boolean
  autoDcf?: {
    buyBelow: number | null
    currency: string
    credibility: string | null
    priceDate?: string | null
    /** 合理价：对账用（与 buyBelow 不同）；缺省时用 buyBelow 近似 */
    fair?: number | null
    current?: number | null
  }
  /** 现价（与估值同币种时才比较方向）；缺省时用 autoDcf.current */
  price?: number | null
  /** 判断日 YYYY-MM-DD；缺省时不对账日期降权（用估值 asOf） */
  today?: string
}

export interface AnchorBundle {
  options: AnchorOption[]
  /** 研究基准与自动 DCF 的对账结果；不足两套可比方法时为 null */
  reconcile: Reconciliation | null
  /** 方向相反或分歧过大时的短提示（对话框顶部展示） */
  conflictNote?: string
  /** 研究估值是未来未折现价或期限未定义时的说明：二者都不作预填锚点、不参与现值对账 */
  timingNote?: string
  /** 自动 DCF 这次不参与判断时的说明：不作条件价锚点，也不参与对账 */
  dcfNote?: string
}

const isCurrency = (c: string): c is AlertCurrency => c === 'CNY' || c === 'HKD' || c === 'USD'
const ok = (n: number | null | undefined): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0

/** 可选的条件价锚点：研究悲观/基准与自动 DCF 买入参考价；两套相对现价方向相反时带对账说明，不再静默并排 */
export function anchorOptions(input: AnchorInputs): AnchorBundle {
  const { valuation, valuationReliable } = input
  const credibility = input.autoDcf?.credibility
  const excluded = input.autoDcf ? autoDcfExclusion({
    source: 'auto', price: input.autoDcf.fair, current: input.autoDcf.current,
    credibility: credibility === 'high' || credibility === 'medium' || credibility === 'low' ? credibility : null,
  }) : null
  const autoDcf = excluded ? undefined : input.autoDcf
  const out: AnchorOption[] = []
  const v = valuation?.value
  const future = v?.kind === 'future'
  const undated = v?.kind === 'undated'
  // future / undated 研究估值只展示金额口径，不预填新提醒锚点；缺 kind 不当作 undated
  if (valuation && valuationReliable !== false && v && !future && !undated && isCurrency(valuation.currency) && validDay(v.date ?? valuation.asOf)) {
    const asOf = v.date ?? valuation.asOf
    const researchVersion = `valuation:${valuation.asOf}:${v.primaryMethod}`.slice(0, 100)
    const add = (type: AlertAnchorType, value: number): void => { if (ok(value)) out.push({ type, value, asOf, researchVersion, currency: valuation.currency as AlertCurrency, label: ALERT_ANCHOR_LABEL[type] }) }
    add('research-bear', v.low)
    add('research-base', v.base)
  }
  if (autoDcf && ok(autoDcf.buyBelow) && isCurrency(autoDcf.currency) && autoDcf.priceDate && validDay(autoDcf.priceDate)) {
    out.push({
      type: 'dcf-buy-below', value: autoDcf.buyBelow, asOf: autoDcf.priceDate, researchVersion: `dcf-auto:${autoDcf.priceDate}`,
      currency: autoDcf.currency, label: ALERT_ANCHOR_LABEL['dcf-buy-below'], ...(autoDcf.credibility === 'low' ? { note: '可信度低，仅供参考' } : {}),
    })
  }

  const researchBase = valuation && valuationReliable !== false && v && !future && !undated && isCurrency(valuation.currency) && ok(v.base) ? v.base : null
  const dcfFair = autoDcf && isCurrency(autoDcf.currency) && ok(autoDcf.fair) ? autoDcf.fair
    : autoDcf && isCurrency(autoDcf.currency) && ok(autoDcf.buyBelow) ? autoDcf.buyBelow : null
  const ccy = (valuation && isCurrency(valuation.currency) ? valuation.currency : null)
    ?? (autoDcf && isCurrency(autoDcf.currency) ? autoDcf.currency : null)
  const price = ok(input.price) ? input.price : (ok(autoDcf?.current) ? autoDcf!.current : null)
  const today = input.today && validDay(input.today) ? input.today : (valuation?.asOf && validDay(valuation.asOf) ? valuation.asOf : autoDcf?.priceDate && validDay(autoDcf.priceDate) ? autoDcf.priceDate : null)

  let reconcile: Reconciliation | null = null
  if (researchBase != null && dcfFair != null && ccy && today) {
    const cred = autoDcf?.credibility === 'high' || autoDcf?.credibility === 'medium' || autoDcf?.credibility === 'low' ? autoDcf.credibility : null
    reconcile = reconcileValuations([
      { kind: 'research-valuation', base: researchBase, low: v && ok(v.low) ? v.low : null, high: v && ok(v.high) ? v.high : null, currency: ccy, asOf: valuation?.asOf ?? null },
      { kind: 'dcf-auto', base: dcfFair, currency: autoDcf!.currency, asOf: autoDcf?.priceDate ?? null, credibility: cred },
    ], { price, currency: ccy, today })
  }

  const conflictNote = reconcile && (reconcile.grade === 'conflict' || reconcile.grade === 'wide')
    ? reconcile.summary
    : reconcile && reconcile.grade === 'spread'
      ? `各方法有分歧（离散度 ${reconcile.dispersion!.toFixed(2)} 倍）：选条件价前先核对假设`
      : undefined
  const timingNote = future ? `研究估值是 ${v!.date ?? '期限未标明'} 的未来情景价，未折现，不作当下条件价锚点，也不参与估值对账`
    : undated ? '研究估值期限未定义，不可与现值直接比较；不作当下条件价锚点，也不参与估值对账' : undefined
  if (conflictNote) {
    for (const o of out) {
      if (o.type === 'dcf-buy-below' || o.type === 'research-bear' || o.type === 'research-base') {
        o.note = [o.note, reconcile!.grade === 'conflict' ? '与另一估值相对现价方向相反' : reconcile!.grade === 'wide' ? '与另一估值分歧过大' : '与另一估值有分歧'].filter(Boolean).join('；')
      }
    }
  }
  return { options: out, reconcile, ...(conflictNote ? { conflictNote } : {}), ...(timingNote ? { timingNote } : {}), ...(excluded ? { dcfNote: `这次的自动估值靠不住（${excluded.short}），不拿它当条件价。` } : {}) }
}

/** 手动锚点：以当时现价作参照（用于合理性检查），日期为当天 */
export const manualAnchor = (price: PriceObservation | undefined, threshold: number, today: string): AlertAnchor =>
  ({ type: 'manual', value: price && price.price > 0 ? price.price : threshold, asOf: today })

export function buildAlertRule(input: { kind: AlertDirection; threshold: number; currency: AlertCurrency; anchor: AlertAnchor; enabled: boolean; createdAt: string }): CandidateAlertRule {
  const anchor: AlertAnchor = { type: input.anchor.type, value: input.anchor.value, asOf: input.anchor.asOf, ...(input.anchor.researchVersion ? { researchVersion: input.anchor.researchVersion } : {}) }
  return { kind: input.kind, threshold: input.threshold, currency: input.currency, anchor, enabled: input.enabled, createdAt: input.createdAt }
}

/** 保存前的人话校验；返回 null 表示可以保存 */
export function alertProblem(alert: CandidateAlertRule): string | null {
  if (!(Number.isFinite(alert.threshold) && alert.threshold > 0)) return '条件价要填一个大于 0 的数'
  if (!thresholdInRange(alert.threshold, alert.anchor.value)) return `条件价离参照价 ${alert.anchor.value} 超过 10 倍，可能填错了单位或币种`
  if (!validAlertRule(alert)) return '提醒设置不完整，请检查条件价和来源'
  return null
}

export const DIRECTION_TEXT: Record<AlertDirection, string> = { 'price-below': '≤', 'price-above': '≥' }

// ── 价格来源：与 alerts.ts 一致，先用自动 DCF 预填库的现价，再用公司页的价格锚点；都要有行情日期 ──
export interface PriceInputs {
  /** 交易地默认币种（价格锚点没写币种时用） */
  venueCurrency: AlertCurrency
  autoDcf?: { current: number; currency: string; priceDate?: string | null; priceLive?: boolean }
  marketRefresh?: { price: number; priceDate: string; currency?: string; source: string; tradability?: string }
}
export const VENUE_CURRENCY = { cn: 'CNY', hk: 'HKD', us: 'USD' } as const satisfies Record<'cn' | 'hk' | 'us', AlertCurrency>

export function priceObservations({ venueCurrency, autoDcf, marketRefresh }: PriceInputs): PriceObservation[] {
  const out: PriceObservation[] = []
  if (autoDcf?.priceDate) out.push({ price: autoDcf.current, currency: autoDcf.currency, date: autoDcf.priceDate, source: '自动 DCF 预填库收盘价', ...(autoDcf.priceLive ? { intraday: true } : {}) })
  if (marketRefresh && marketRefresh.tradability !== 'unverified')
    out.push({ price: marketRefresh.price, currency: marketRefresh.currency ?? venueCurrency, date: marketRefresh.priceDate, source: `公司页价格锚点（${marketRefresh.source}）` })
  return out
}
