// public/data 数据文件的统一外壳（docs/TODO-投资工具优化.md 3.2）。
//
// 外壳字段放在文件顶层：
//   schemaVersion   文件结构版本（整数）
//   source          [{ id, url, fetchedAt }]：数据来源；url / fetchedAt 不知道时写 null
//   asOf            数据日（YYYY-MM-DD，最新一条真实观测的日期；不是生成时间）
//   asOfByMarket    混合市场文件的可选数据日 { cn | hk | us: YYYY-MM-DD | null }，分别按各市场交易日历判断
//   generatedAt     生成时间（UTC ISO）
//   frequency       更新频率：intraday | daily | weekly | monthly | quarterly | annual | irregular | static
//   expectedLagDays 允许落后的天数：calendar 为交易所时按交易日计（截至「应已落地的最近交易日」），days 时按自然日计
//   calendar        判断过期用的日历：cn | hk | us | days（本项目补充字段，算过期离不开它）
//   units           { 字段路径: 单位 }，如 { 'pct': '%', 'close': 'CNY' }；只如实声明，不在这里改换单位
//   currency        金额默认币种（ISO 4217），混合或不涉及金额时写 null
//   status          complete | partial（本次有来源失败、部分记录没更新时写 partial）
//
// 载荷位置：
//   - 原本就是对象的文件（如 { snapshots }、{ series }）把外壳字段并列写在顶层，原有键不动，旧读法照常可用；
//   - 原本是数组或「键 → 记录」映射的文件（cn.json、lynch.json、kpl-stock-000.json）把载荷放进 data。
//
// 过渡期读取方一律经 unwrapDataset：有外壳返回 { meta, data }，旧文件（没有外壳）meta 为 null、data 为原样。
// 生产脚本用 scripts/lib/dataset-envelope.mjs 写外壳，两边的识别规则由测试对齐。
import { addDays, daysBetween, latestReadySession, marketDate, tradingDaysBetween } from '../../scripts/lib/trading-calendar.mjs'

export const DATASET_FREQUENCIES = ['intraday', 'daily', 'weekly', 'monthly', 'quarterly', 'annual', 'irregular', 'static'] as const
export const DATASET_CALENDARS = ['cn', 'hk', 'us', 'days'] as const
export const DATASET_MARKETS = ['cn', 'hk', 'us'] as const
export const DATASET_STATUSES = ['complete', 'partial'] as const

export type DatasetFrequency = typeof DATASET_FREQUENCIES[number]
export type DatasetCalendar = typeof DATASET_CALENDARS[number]
export type DatasetMarket = typeof DATASET_MARKETS[number]
export type DatasetStatus = typeof DATASET_STATUSES[number]

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return false
  const time = Date.parse(`${value}T00:00:00.000Z`)
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value
}

// 外壳校验手写、不用 zod：本模块经 utils/dataJson 进入所有页面的入口包，zod（约 94 KB）会随之进首屏。
// 语义与原 zod schema 逐条一致（缺字段即不合规、未知键剔除、输出键序同 schema），测试用 zod 参照逐例对照。
export type DatasetSource = { id: string; url: string | null; fetchedAt: string | null }
export type DatasetMeta = {
  schemaVersion: number
  source: DatasetSource[]
  asOf: string | null
  asOfByMarket?: Partial<Record<DatasetMarket, string | null>>
  generatedAt: string
  frequency: DatasetFrequency
  expectedLagDays: number
  calendar: DatasetCalendar
  units: Record<string, string>
  currency: string | null
  status: DatasetStatus
}

export type DatasetMetaIssue = { path: (string | number)[]; message: string }
export type DatasetMetaResult = { success: true; data: DatasetMeta } | { success: false; issue: DatasetMetaIssue }

const isPlainRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isInt = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value)
const isStringOrNull = (value: unknown): value is string | null => value === null || typeof value === 'string'
const oneOf = <T extends string>(list: readonly T[], value: unknown): value is T => typeof value === 'string' && (list as readonly string[]).includes(value)
const isZonedIso = (value: unknown): value is string =>
  typeof value === 'string' && !Number.isNaN(Date.parse(value)) && /T.*(Z|[+-]\d{2}:\d{2})$/.test(value)

const DATE_MESSAGE = '应为真实存在的 YYYY-MM-DD 日期'

/** 校验外壳字段并返回只含外壳键的副本（键序固定，asOfByMarket 只在原文有时出现）；不合规时给出第一处问题 */
export function parseDatasetMeta(value: unknown): DatasetMetaResult {
  const fail = (path: (string | number)[], message: string): DatasetMetaResult => ({ success: false, issue: { path, message } })
  if (!isPlainRecord(value)) return fail([], '应为对象')
  const v = value
  if (!isInt(v.schemaVersion) || v.schemaVersion <= 0) return fail(['schemaVersion'], '应为正整数')
  if (!Array.isArray(v.source)) return fail(['source'], '应为数组')
  if (v.source.length < 1) return fail(['source'], '至少一项')
  const source: DatasetSource[] = []
  for (const [i, item] of v.source.entries()) {
    if (!isPlainRecord(item)) return fail(['source', i], '应为对象')
    if (typeof item.id !== 'string' || item.id.length < 1) return fail(['source', i, 'id'], '应为非空字符串')
    if (!isStringOrNull(item.url)) return fail(['source', i, 'url'], '应为字符串或 null')
    if (!isStringOrNull(item.fetchedAt)) return fail(['source', i, 'fetchedAt'], '应为字符串或 null')
    source.push({ id: item.id, url: item.url, fetchedAt: item.fetchedAt })
  }
  if (!(v.asOf === null || isCalendarDate(v.asOf))) return fail(['asOf'], typeof v.asOf === 'string' ? DATE_MESSAGE : '应为字符串或 null')
  let asOfByMarket: DatasetMeta['asOfByMarket']
  if (v.asOfByMarket !== undefined) {
    if (!isPlainRecord(v.asOfByMarket)) return fail(['asOfByMarket'], '应为对象')
    asOfByMarket = {}
    for (const [market, date] of Object.entries(v.asOfByMarket)) {
      if (!oneOf(DATASET_MARKETS, market)) return fail(['asOfByMarket', market], `键应为 ${DATASET_MARKETS.join(' / ')}`)
      if (!(date === null || isCalendarDate(date))) return fail(['asOfByMarket', market], typeof date === 'string' ? DATE_MESSAGE : '应为字符串或 null')
      asOfByMarket[market] = date
    }
  }
  if (!isZonedIso(v.generatedAt)) return fail(['generatedAt'], '应为带时区的 ISO 时间')
  if (!oneOf(DATASET_FREQUENCIES, v.frequency)) return fail(['frequency'], `应为 ${DATASET_FREQUENCIES.join(' / ')}`)
  if (!isInt(v.expectedLagDays) || v.expectedLagDays < 0) return fail(['expectedLagDays'], '应为非负整数')
  if (!oneOf(DATASET_CALENDARS, v.calendar)) return fail(['calendar'], `应为 ${DATASET_CALENDARS.join(' / ')}`)
  if (!isPlainRecord(v.units)) return fail(['units'], '应为 { 字段: 单位 }')
  const units: Record<string, string> = {}
  for (const [key, unit] of Object.entries(v.units)) {
    if (typeof unit !== 'string') return fail(['units', key], '应为字符串')
    units[key] = unit
  }
  if (!(v.currency === null || (typeof v.currency === 'string' && /^[A-Z]{3}$/.test(v.currency)))) return fail(['currency'], '应为三位币种代码或 null')
  if (!oneOf(DATASET_STATUSES, v.status)) return fail(['status'], `应为 ${DATASET_STATUSES.join(' / ')}`)
  const data: DatasetMeta = {
    schemaVersion: v.schemaVersion, source, asOf: v.asOf,
    ...(asOfByMarket !== undefined ? { asOfByMarket } : {}),
    generatedAt: v.generatedAt, frequency: v.frequency, expectedLagDays: v.expectedLagDays, calendar: v.calendar,
    units, currency: v.currency, status: v.status,
  }
  return { success: true, data }
}

/** 外壳的识别键：同时具备这几项才算带外壳（只有 schemaVersion / generatedAt 的旧文件不算）。 */
export const ENVELOPE_MARKER_KEYS = ['source', 'generatedAt', 'frequency', 'expectedLagDays', 'status'] as const
export const META_KEYS: (keyof DatasetMeta)[] = ['schemaVersion', 'source', 'asOf', 'asOfByMarket', 'generatedAt', 'frequency', 'expectedLagDays', 'calendar', 'units', 'currency', 'status']

/** 是否「看起来」带外壳（不校验内容）；看起来带外壳但校验不过的文件按结构错误处理。 */
export function looksLikeEnvelope(value: unknown): value is Record<string, unknown> {
  return isPlainRecord(value) && ENVELOPE_MARKER_KEYS.every(key => key in value)
}

export class DatasetShapeError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'DatasetShapeError'
  }
}

export type Unwrapped<T = unknown> = { meta: DatasetMeta | null; data: T }

/**
 * 拆外壳：带外壳的文件校验外壳字段并返回 { meta, data }（有 data 键时载荷是 data，否则是整个对象）；
 * 旧文件原样返回、meta 为 null。外壳字段不合规时抛 DatasetShapeError。
 */
export function unwrapDataset(json: unknown): Unwrapped {
  if (!looksLikeEnvelope(json)) return { meta: null, data: json }
  const meta = parseDatasetMeta(json)
  if (!meta.success) {
    const { issue } = meta
    throw new DatasetShapeError(`外壳字段不合规：${issue.path.join('.') || '(顶层)'} ${issue.message}`.trim())
  }
  return { meta: meta.data, data: 'data' in json ? json.data : json }
}

/** 只要载荷（读法与旧文件一致）；外壳不合规时抛错。 */
export function datasetPayload<T = unknown>(json: unknown): T {
  return unwrapDataset(json).data as T
}

export type DatasetFreshness = {
  /** 数据日；外壳没写时为 null。混合市场文件仍为全局最新日，逐项结果见 byMarket */
  asOf: string | null
  /** 按日历应已有数据的最近一天（交易日历为应已落地的最近交易日，days 为今天） */
  expected: string
  /** 落后天数（交易日或自然日，见 unit）；asOf 缺失或晚于应到日时为 null */
  lag: number | null
  unit: 'trading' | 'days'
  /** 超过 expectedLagDays，或缺数据日、日期在未来；混合市场任一市场过期也为 true */
  stale: boolean
  /** 外壳标了 partial，或混合市场任一市场过期 */
  partial?: boolean
  /** 混合市场文件按各自交易日历计算的新鲜度 */
  byMarket?: Partial<Record<DatasetMarket, DatasetFreshness>>
  /** 给页面显示的一句话 */
  detail: string
}

export type DatasetFreshnessMeta = Pick<DatasetMeta, 'asOf' | 'expectedLagDays' | 'calendar'> & Partial<Pick<DatasetMeta, 'frequency' | 'status' | 'asOfByMarket'>>

const todayOf = (now: Date): string => now.toISOString().slice(0, 10)
const MARKET_LABEL: Record<DatasetMarket, string> = { cn: 'A 股', hk: '港股', us: '美股' }

/** 与 scripts/data-freshness-check.mjs 的 judgeDate 同一算法：交易日按「应已落地的最近交易日」计滞后，自然日按今天计。 */
function singleDatasetFreshness(meta: Pick<DatasetMeta, 'asOf' | 'expectedLagDays' | 'calendar'> & { frequency?: DatasetFrequency }, now: Date): DatasetFreshness {
  const { asOf, expectedLagDays: max, calendar } = meta
  const unit = calendar === 'days' ? 'days' : 'trading'
  const unitText = unit === 'trading' ? '个交易日' : '天'
  const expected = calendar === 'days' ? todayOf(now) : latestReadySession(calendar, now)
  // 冻结研究快照不再更新，不算过期（与巡检 checkEnvelopes 一致）
  if (meta.frequency === 'static') return { asOf: asOf ?? null, expected, lag: null, unit, stale: false, detail: asOf ? `冻结快照，数据日 ${asOf}` : '冻结快照' }
  if (!asOf) return { asOf: null, expected, lag: null, unit, stale: true, detail: '文件没有写数据日期' }
  if (!isCalendarDate(asOf)) return { asOf: null, expected, lag: null, unit, stale: true, detail: '文件没有有效数据日期' }
  const latestDate = calendar === 'days' ? addDays(expected, 3) : marketDate(calendar, now)
  if (asOf > latestDate) return { asOf, expected, lag: null, unit, stale: true, detail: `数据日 ${asOf} 晚于 ${latestDate}，日期疑似有误` }
  const lag = calendar === 'days' ? Math.max(0, daysBetween(asOf, expected)) : tradingDaysBetween(calendar, asOf, expected)
  const stale = lag > max
  const detail = lag === 0
    ? `数据日 ${asOf}，已是最新`
    : `数据日 ${asOf}，落后 ${lag} ${unitText}（超过 ${max} ${unitText}算过期）`
  return { asOf, expected, lag, unit, stale, detail }
}

export function datasetFreshness(meta: DatasetFreshnessMeta, now: Date = new Date()): DatasetFreshness {
  const dates = meta.asOfByMarket
  // 混合市场文件的总数据日取各市场里最新的一天，要按那个市场的日历判断：
  // 北京时间上午 A 股已是 24 日、美股还是 23 日，按美股日历会误报「日期疑似有误」
  const newest = dates && DATASET_MARKETS.find(market => dates[market] && dates[market] === meta.asOf)
  const base = singleDatasetFreshness(newest ? { ...meta, calendar: newest } : meta, now)
  const byMarket = dates
    ? Object.fromEntries(DATASET_MARKETS.filter(market => market in dates).map(market => [market, singleDatasetFreshness({
      asOf: dates[market] ?? null,
      expectedLagDays: meta.expectedLagDays,
      calendar: market,
      frequency: meta.frequency,
    }, now)]))
    : undefined
  const staleMarkets = DATASET_MARKETS.filter(market => byMarket?.[market]?.stale)
  const partial = meta.status === 'partial' || staleMarkets.length > 0
  if (!byMarket && !partial) return base
  const detail = partial
    ? !staleMarkets.length && !base.stale ? `部分数据未更新，其余是最新的（数据日 ${base.asOf}）` : ['部分数据未更新', ...staleMarkets.map(market => `${MARKET_LABEL[market]}：${byMarket![market]!.detail}`), ...(staleMarkets.length ? [] : [base.detail])].join('；')
    : base.detail
  return { ...base, stale: base.stale || staleMarkets.length > 0, partial, byMarket, detail }
}
