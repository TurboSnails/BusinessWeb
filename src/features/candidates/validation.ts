// 候选池云同步的严格校验：服务端（api/candidates-sync.ts）与客户端共用。
// schemaVersion 2（2026-12-01，6.2 候选身份规范化）：条目结构不变，额外要求代码是规范写法、同一证券（主键）只出现一次；
// 合并重复时备注与决策记录可以超过单条编辑上限（不丢内容）。v1 仍按原规则校验，由 migrate.ts 升级。
import { candidateIdentity, canonicalCandidateCode } from './identity.js'
import { SINGLE_CAP } from '../plan/decisionLines.js'
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
export type CandidateMarket = 'us' | 'cn' | 'hk' | 'adr' | 'ndx'
export type ArchiveReason = 'sold' | 'dropped' | 'other'
export const ARCHIVE_REASONS: Record<ArchiveReason, string> = { sold: '已卖出', dropped: '放弃研究', other: '其他' }
export const MAX_ARCHIVE_NOTE = 200
export type CandidateItem = {
  market: CandidateMarket
  code: string
  addedAt: string
  note?: string
  decisions?: DecisionRecord[]
  alert?: CandidateAlertRule
  /** 归档时间 ISO；缺省视为仍在池内。旧数据没有这些字段照常有效 */
  archivedAt?: string
  archiveReason?: ArchiveReason
  archiveNote?: string
  /** 最近一次归档或恢复的时间，合并时较晚者获胜 */
  archiveUpdatedAt?: string
}
export const isArchived = (item: { archivedAt?: string }): boolean => typeof item.archivedAt === 'string' && item.archivedAt.length > 0

// ── 价位提醒（可选字段，schemaVersion 仍为 1）：条件价必须挂在一个研究锚点上，记录来源与日期 ──
// 只是「到了你设的价位，该复核一眼」，不是买卖指令。站内与日后的服务端定时任务共用同一份规则。
export type AlertDirection = 'price-below' | 'price-above'
export type AlertAnchorType = 'manual' | 'dcf-buy-below' | 'research-bear' | 'research-base'
export type AlertCurrency = 'CNY' | 'HKD' | 'USD'
export const ALERT_CURRENCIES: readonly AlertCurrency[] = ['CNY', 'HKD', 'USD']
export const ALERT_ANCHOR_LABEL: Record<AlertAnchorType, string> = {
  manual: '手动填写', 'dcf-buy-below': '自动 DCF 买入参考价', 'research-bear': '研究估值·悲观价', 'research-base': '研究估值·基准价',
}
export interface AlertAnchor {
  type: AlertAnchorType
  /** 锚点价格（手动时为设置当时的现价，用来做 0.1×–10× 合理性检查） */
  value: number
  /** 锚点日期 YYYY-MM-DD */
  asOf: string
  /** 研究版本标识（如 valuation:2026-11-13:PE），研究更新后可据此判断条件价是否过时 */
  researchVersion?: string
}
export interface CandidateAlertRule {
  kind: AlertDirection
  /** 条件价，正数，币种同 currency；只按收盘价比较 */
  threshold: number
  currency: AlertCurrency
  anchor: AlertAnchor
  enabled: boolean
  createdAt: string // ISO
  /** 暂停到这一天（YYYY-MM-DD，当天恢复） */
  snoozedUntil?: string
  /** 上次点「已看过」的时间（ISO）；同一行情日不再重复列出 */
  lastSeenAt?: string
}

// ── 统一决策记录（《正念投资》第37章 37.4）：只追加不覆盖，每次观察/暂缓/买入/调整/卖出都是一个新版本 ──
// 'plan-buy'（准备买入，2026-12-02）：冷静期从这条记录的本地日期算起，满 3 天后再记「买入」，提前记需写跳过理由（见 cooling.ts）
export type DecisionAction = 'watch' | 'hold' | 'plan-buy' | 'buy' | 'adjust' | 'sell'
export const DECISION_ACTIONS: Record<DecisionAction, string> = { watch: '观察', hold: '暂缓', 'plan-buy': '准备买入', buy: '买入', adjust: '调整', sell: '卖出' }
export type DecisionType = 'value' | 'growth' | 'turnaround'
export const DECISION_TYPES: Record<DecisionType, string> = { value: '价值回归', growth: '快速增长', turnaround: '困境反转' }
/** 记录当时自动带上的依据，复盘时看「当时到底依据的是什么」 */
export type DecisionSnapshot = { rating?: string; price?: number; priceDate?: string; dcfPrice?: number; dcfCurrency?: string; dcfMos?: number; dcfDate?: string }
export type DecisionRecord = {
  at: string // 记录时间（ISO）
  action: DecisionAction
  why: string // ① 我为什么买：经营上的理由
  wrong: string // ② 什么情况说明我错了：可核查的条件
  nextCheck: string // ③ 下次检查日 YYYY-MM-DD
  // 完整版（可选）
  funds?: string // 资金：用款期限、参考总额、主动额度
  type?: DecisionType
  cyclical?: boolean // 周期选修
  evidence?: string // 经营依据：三条证据、原始来源、公开日期
  valuation?: string // 估值：口径、情景与区间
  position?: string // 仓位：单股、行业和共同风险上限
  exit?: string // 退出：证伪条件、估值条件、重新评估时点
  result?: string // 结果：比较基准、预计成本 / 实际成本、收益、回撤与耗时
  snapshot?: DecisionSnapshot
  // 交易前检查单与冷静期（可选字段，2026-12-02，schemaVersion 仍为 2；旧数据没有这两个字段照常有效）
  /** 记录时勾选确认过的交易前检查项（PRE_TRADE_CHECKS 的 id） */
  checklist?: PreTradeCheckId[]
  /** 冷静期未满（或没有先记「准备买入」）就记「买入」时写下的跳过理由 */
  coolingSkip?: string
}
/** 交易前检查单：只是自问，不是买卖指令。id 一经写入数据就不再改名（旧记录要能通过校验） */
export const PRE_TRADE_CHECKS = [
  { id: 'why', text: '买入理由能用一句话写出来（经营上的，不是「在涨」）' },
  { id: 'drop30', text: '想过买入后跌 30% 自己打算怎么做' },
  { id: 'position', text: `买入后${SINGLE_CAP}` },
  { id: 'chase', text: '不是因为最近大涨才想买' },
  { id: 'exit', text: '卖出 / 认错的条件已经写下来' },
] as const
export type PreTradeCheckId = typeof PRE_TRADE_CHECKS[number]['id']
const CHECK_IDS = new Set<string>(PRE_TRADE_CHECKS.map(c => c.id))
export const MAX_COOLING_SKIP = 200
export const MAX_DECISIONS = 30
export const MAX_DECISION_TEXT = 1000
const DECISION_TEXT = ['why', 'wrong', 'funds', 'evidence', 'valuation', 'position', 'exit', 'result'] as const
const DECISION_KEYS = new Set<string>(['at', 'action', 'nextCheck', 'type', 'cyclical', 'snapshot', 'checklist', 'coolingSkip', ...DECISION_TEXT])
const SNAPSHOT_KEYS = new Set(['rating', 'price', 'priceDate', 'dcfPrice', 'dcfCurrency', 'dcfMos', 'dcfDate'])
const DAY = /^\d{4}-\d{2}-\d{2}$/
const validDay = (v: unknown): boolean => typeof v === 'string' && DAY.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`))
const shortText = (v: unknown, max: number): boolean => v === undefined || (typeof v === 'string' && v.length <= max)
const finiteOrUndefined = (v: unknown): boolean => v === undefined || (typeof v === 'number' && Number.isFinite(v))

function validSnapshot(value: unknown): boolean {
  return object(value) && Object.keys(value).every(k => SNAPSHOT_KEYS.has(k))
    && shortText(value.rating, 100) && shortText(value.dcfCurrency, 8)
    && finiteOrUndefined(value.price) && finiteOrUndefined(value.dcfPrice) && finiteOrUndefined(value.dcfMos)
    && (value.priceDate === undefined || validDay(value.priceDate)) && (value.dcfDate === undefined || validDay(value.dcfDate))
}

export function validDecisionRecord(value: unknown): value is DecisionRecord {
  return object(value)
    && Object.keys(value).every(k => DECISION_KEYS.has(k))
    && typeof value.at === 'string' && !Number.isNaN(Date.parse(value.at))
    && typeof value.action === 'string' && Object.hasOwn(DECISION_ACTIONS, value.action)
    && typeof value.why === 'string' && value.why.trim().length > 0
    && typeof value.wrong === 'string' && value.wrong.trim().length > 0
    && validDay(value.nextCheck)
    && DECISION_TEXT.every(k => shortText(value[k], MAX_DECISION_TEXT))
    && (value.type === undefined || (typeof value.type === 'string' && Object.hasOwn(DECISION_TYPES, value.type)))
    && (value.cyclical === undefined || typeof value.cyclical === 'boolean')
    && (value.snapshot === undefined || validSnapshot(value.snapshot))
    && (value.checklist === undefined || validChecklist(value.checklist))
    && (value.coolingSkip === undefined || (typeof value.coolingSkip === 'string' && value.coolingSkip.trim().length > 0 && value.coolingSkip.length <= MAX_COOLING_SKIP))
}

/** 检查单：已知 id、不重复（空数组表示一项都没勾，也合法） */
function validChecklist(value: unknown): boolean {
  return Array.isArray(value) && value.length <= CHECK_IDS.size
    && value.every(v => typeof v === 'string' && CHECK_IDS.has(v)) && new Set(value).size === value.length
}

/** 版本按记录时间先后排列，最多 max 条（v1 为 MAX_DECISIONS；v2 合并重复后可到 MAX_MERGED_DECISIONS） */
function validDecisions(value: unknown, max = MAX_DECISIONS): boolean {
  return Array.isArray(value) && value.length > 0 && value.length <= max && value.every(validDecisionRecord)
    && value.every((r, i) => i === 0 || Date.parse(r.at) >= Date.parse(value[i - 1].at))
}
export const CANDIDATES_SCHEMA_VERSION = 2
export type CandidatesPayload = { schemaVersion: 2; items: CandidateItem[] }
export type CandidatesPayloadV1 = { schemaVersion: 1; items: CandidateItem[] }

export const MAX_CANDIDATES = 2000
/** 单条备注的编辑上限 */
export const MAX_NOTE = 500
/** v2 存储上限：合并重复条目时备注拼接、决策记录取并集，可超过编辑上限（超过后不能再追加，需先导出） */
export const MAX_MERGED_NOTE = 1600
export const MAX_MERGED_DECISIONS = 90
const MARKETS = new Set<string>(['us', 'cn', 'hk', 'adr', 'ndx'])
/** 候选代码：与账本关联判断共用，避免下拉能选、保存却拒收 */
export const CANDIDATE_CODE_RE = /^[\w.\-^=]{1,32}$/
const ITEM_KEYS = new Set(['market', 'code', 'addedAt', 'note', 'decisions', 'alert', 'archivedAt', 'archiveReason', 'archiveNote', 'archiveUpdatedAt'])
const ARCHIVE_REASON_SET = new Set<string>(Object.keys(ARCHIVE_REASONS))
const ALERT_KEYS = new Set(['kind', 'threshold', 'currency', 'anchor', 'enabled', 'createdAt', 'snoozedUntil', 'lastSeenAt'])
const ANCHOR_KEYS = new Set(['type', 'value', 'asOf', 'researchVersion'])
const ALERT_KINDS = new Set<string>(['price-below', 'price-above'])
const MAX_PRICE = 1e7
const positive = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0 && v < MAX_PRICE
const isoTime = (v: unknown): boolean => typeof v === 'string' && v.length <= 40 && !Number.isNaN(Date.parse(v))

/** 条件价相对锚点的合理范围（开区间），沿用公司页情景价的 0.1×–10× 判断 */
export const thresholdInRange = (threshold: number, anchor: number): boolean => threshold > anchor * 0.1 && threshold < anchor * 10

export function validAlertRule(value: unknown): value is CandidateAlertRule {
  if (!object(value) || !Object.keys(value).every(k => ALERT_KEYS.has(k))) return false
  const a = value.anchor
  return typeof value.kind === 'string' && ALERT_KINDS.has(value.kind)
    && positive(value.threshold)
    && typeof value.currency === 'string' && (ALERT_CURRENCIES as readonly string[]).includes(value.currency)
    && object(a) && Object.keys(a).every(k => ANCHOR_KEYS.has(k))
    && typeof a.type === 'string' && Object.hasOwn(ALERT_ANCHOR_LABEL, a.type)
    && positive(a.value) && validDay(a.asOf)
    && (a.researchVersion === undefined || (typeof a.researchVersion === 'string' && a.researchVersion.length > 0 && a.researchVersion.length <= 100))
    && thresholdInRange(value.threshold, a.value)
    && typeof value.enabled === 'boolean'
    && isoTime(value.createdAt)
    && (value.snoozedUntil === undefined || validDay(value.snoozedUntil))
    && (value.lastSeenAt === undefined || isoTime(value.lastSeenAt))
}

export const candidateKey = (item: { market: string; code: string }): string => `${item.market}:${item.code}`

type ItemLimits = { note: number; decisions: number }
const V1_LIMITS: ItemLimits = { note: MAX_NOTE, decisions: MAX_DECISIONS }
const V2_LIMITS: ItemLimits = { note: MAX_MERGED_NOTE, decisions: MAX_MERGED_DECISIONS }

/** 单个条目的结构（默认按 v1 的编辑上限） */
export function validCandidateItem(value: unknown, limits: ItemLimits = V1_LIMITS): value is CandidateItem {
  return object(value)
    && Object.keys(value).every(k => ITEM_KEYS.has(k))
    && typeof value.market === 'string' && MARKETS.has(value.market)
    && typeof value.code === 'string' && CANDIDATE_CODE_RE.test(value.code)
    && typeof value.addedAt === 'string' && !Number.isNaN(Date.parse(value.addedAt))
    && (value.note === undefined || (typeof value.note === 'string' && value.note.length <= limits.note))
    && (value.decisions === undefined || validDecisions(value.decisions, limits.decisions))
    && (value.alert === undefined || validAlertRule(value.alert))
    && (value.archivedAt === undefined || isoTime(value.archivedAt))
    && (value.archiveReason === undefined || (typeof value.archiveReason === 'string' && ARCHIVE_REASON_SET.has(value.archiveReason)))
    && (value.archiveNote === undefined || (typeof value.archiveNote === 'string' && value.archiveNote.length <= MAX_ARCHIVE_NOTE))
    && (value.archiveUpdatedAt === undefined || isoTime(value.archiveUpdatedAt))
    && (value.archivedAt === undefined || value.archiveReason !== undefined)
    && (value.archiveReason === undefined || value.archivedAt !== undefined)
    && (value.archiveNote === undefined || value.archivedAt !== undefined)
}

const envelope = (value: unknown, version: number): value is { schemaVersion: number; items: unknown[] } =>
  object(value) && value.schemaVersion === version && Object.keys(value).every(k => k === 'schemaVersion' || k === 'items')
  && Array.isArray(value.items) && value.items.length <= MAX_CANDIDATES

/** v1（2026-12-01 之前的写法）：market:code 不重复即可，us:NVDA 与 ndx:NVDA、hk:700 与 hk:00700 可以并存 */
export function validCandidatesPayloadV1(value: unknown): value is CandidatesPayloadV1 {
  if (!envelope(value, 1) || !value.items.every(i => validCandidateItem(i))) return false
  return new Set((value.items as CandidateItem[]).map(candidateKey)).size === value.items.length
}

/** v2：代码是规范写法，同一证券（candidateIdentity）只出现一次 */
export function validCandidatesPayloadV2(value: unknown): value is CandidatesPayload {
  if (!envelope(value, 2) || !value.items.every(i => validCandidateItem(i, V2_LIMITS))) return false
  const items = value.items as CandidateItem[]
  return items.every(i => canonicalCandidateCode(i.market, i.code) === i.code) && new Set(items.map(candidateIdentity)).size === items.length
}

/** 线上 / 存储里可能出现的两种版本之一（需要统一成 v2 时用 migrate.ts 的 parseCandidatesPayload） */
export const validCandidatesPayload = (value: unknown): value is CandidatesPayload | CandidatesPayloadV1 =>
  validCandidatesPayloadV2(value) || validCandidatesPayloadV1(value)
