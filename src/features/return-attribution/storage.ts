/** 本机收益账本：严格校验、私有键存取、可移植 JSON 备份。不接云、不读旧持仓键。 */
import { CANDIDATE_CODE_RE, type CandidateMarket } from '../candidates/validation'
import { currencies, kindLabels, type Currency, type DecisionLink, type Entry, type Kind, type Ledger, type Mark } from './types'

export const STORAGE_KEY = 'businessweb:return-attribution:v1'

const MAX_ENTRIES = 10_000
const MAX_AMOUNT = 999_999_999_999_99n // 分
const MAX_NOTE = 100
const MAX_ID = 80
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype'])
const LEDGER_KEYS = new Set(['version', 'asOf', 'entries', 'marks', 'rates', 'flowValues'])
const ENTRY_KEYS = new Set([
  'id', 'date', 'kind', 'currency', 'amount', 'rate', 'fee', 'tax',
  'symbol', 'shares', 'toCurrency', 'toAmount', 'toRate', 'note', 'decision',
])
const DECISION_KEYS = new Set(['market', 'code', 'at'])
const DECISION_MARKETS = new Set<string>(['us', 'cn', 'hk', 'adr', 'ndx'])
const DECISION_KINDS = new Set<Kind>(['buy', 'sell'])
const MARK_KEYS = new Set(['currency', 'symbol', 'shares', 'amount'])
const CURRENCY_SET = new Set<string>(currencies)
const KIND_SET = new Set<string>(Object.keys(kindLabels))
const FEE_TAX_KINDS = new Set<Kind>(['buy', 'sell', 'dividend', 'exchange'])
const SYMBOL_SHARES_KINDS = new Set<Kind>(['buy', 'sell', 'opening'])
const SYMBOL_ONLY_KINDS = new Set<Kind>(['dividend'])
const AMOUNT_RE = /^(0|[1-9]\d{0,11})\.\d{2}$/
const ID_RE = /^[A-Za-z0-9_-]{1,80}$/
const SYMBOL_RE = /^[A-Z0-9][A-Z0-9.-]{0,23}$/
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const RATE_RE = /^(?:0|[1-9]\d{0,15})(?:\.\d{1,8})?$/
const SHARES_RE = /^(?:0|[1-9]\d{0,15})(?:\.\d{1,4})?$/
const CNY_RATE_RE = /^1(?:\.0{1,8})?$/

function fail(message: string): never {
  throw new Error(message)
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function ownKeys(value: Record<string, unknown>): string[] {
  return Object.keys(value)
}

function rejectDangerousOrUnknown(value: Record<string, unknown>, allowed: Set<string>, label: string): void {
  for (const key of ownKeys(value)) {
    if (DANGEROUS_KEYS.has(key)) fail(`${label}含有非法键`)
    if (!allowed.has(key)) fail(`${label}含有未知字段`)
  }
}

function isCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false
  const time = Date.parse(`${value}T00:00:00.000Z`)
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value
}

function parseFen(amount: string): bigint | null {
  if (!AMOUNT_RE.test(amount)) return null
  const [intPart, frac] = amount.split('.')
  try {
    return BigInt(intPart) * 100n + BigInt(frac)
  } catch {
    return null
  }
}

/** 正金额：严格两位小数，1 分至上限。 */
function isPositiveAmount(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const fen = parseFen(value)
  return fen !== null && fen > 0n && fen <= MAX_AMOUNT
}

/** 非负金额：严格两位小数，含 0.00。 */
function isNonNegativeAmount(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const fen = parseFen(value)
  return fen !== null && fen >= 0n && fen <= MAX_AMOUNT
}

function isPositiveRate(value: unknown): value is string {
  return typeof value === 'string' && RATE_RE.test(value) && /[1-9]/.test(value)
}

function isCnyRate(value: unknown): value is string {
  return typeof value === 'string' && CNY_RATE_RE.test(value)
}

function isPositiveShares(value: unknown): value is string {
  return typeof value === 'string' && SHARES_RE.test(value) && /[1-9]/.test(value)
}

function isCurrency(value: unknown): value is Currency {
  return typeof value === 'string' && CURRENCY_SET.has(value)
}

function isKind(value: unknown): value is Kind {
  return typeof value === 'string' && KIND_SET.has(value)
}

function isSymbol(value: unknown): value is string {
  return typeof value === 'string' && SYMBOL_RE.test(value)
}

function isId(value: unknown): value is string {
  return typeof value === 'string' && value.length <= MAX_ID && ID_RE.test(value)
}

function rateFor(currency: Currency, value: unknown, label: string): string {
  if (currency === 'CNY') {
    if (!isCnyRate(value)) fail(`${label}人民币汇率必须为 1`)
    return '1'
  }
  if (!isPositiveRate(value)) fail(`${label}汇率不合法`)
  return value
}

/** 关联判断是否能写入账本。下拉过滤与 parseDecision 共用，避免两套规则。 */
export function isDecisionLink(value: unknown): value is DecisionLink {
  if (!isPlainObject(value)) return false
  const keys = ownKeys(value)
  if (keys.some(key => DANGEROUS_KEYS.has(key) || !DECISION_KEYS.has(key))) return false
  if (typeof value.market !== 'string' || !DECISION_MARKETS.has(value.market)) return false
  if (typeof value.code !== 'string' || !CANDIDATE_CODE_RE.test(value.code)) return false
  // 与候选池 DecisionRecord.at 一致：可解析即可，不另加上限
  return typeof value.at === 'string' && !Number.isNaN(Date.parse(value.at))
}

function parseDecision(raw: unknown, label: string): DecisionLink {
  if (!isPlainObject(raw)) fail(`${label}关联判断不是对象`)
  rejectDangerousOrUnknown(raw, DECISION_KEYS, `${label}关联判断`)
  if (typeof raw.market !== 'string' || !DECISION_MARKETS.has(raw.market)) fail(`${label}关联判断市场不合法`)
  if (typeof raw.code !== 'string' || !CANDIDATE_CODE_RE.test(raw.code)) fail(`${label}关联判断代码不合法`)
  if (typeof raw.at !== 'string' || Number.isNaN(Date.parse(raw.at))) fail(`${label}关联判断时间不合法`)
  return { market: raw.market as CandidateMarket, code: raw.code, at: raw.at }
}

function parseMark(raw: unknown, index: number): Mark {
  const label = `期末估值第 ${index + 1} 条`
  if (!isPlainObject(raw)) fail(`${label}不是对象`)
  rejectDangerousOrUnknown(raw, MARK_KEYS, label)
  if (!isCurrency(raw.currency)) fail(`${label}币种不合法`)
  if (!isSymbol(raw.symbol)) fail(`${label}证券代码不合法`)
  if (!isPositiveShares(raw.shares)) fail(`${label}份额不合法`)
  if (!isNonNegativeAmount(raw.amount)) fail(`${label}市值不合法`)
  return {
    currency: raw.currency,
    symbol: raw.symbol,
    shares: raw.shares,
    amount: raw.amount,
  }
}

function parseEntry(raw: unknown, index: number): Entry {
  const label = `流水第 ${index + 1} 条`
  if (!isPlainObject(raw)) fail(`${label}不是对象`)
  rejectDangerousOrUnknown(raw, ENTRY_KEYS, label)
  if (!isId(raw.id)) fail(`${label}编号不合法`)
  if (!isCalendarDate(raw.date)) fail(`${label}日期不合法`)
  if (!isKind(raw.kind)) fail(`${label}类型不合法`)
  if (!isCurrency(raw.currency)) fail(`${label}币种不合法`)
  if (!isPositiveAmount(raw.amount)) fail(`${label}金额不合法`)

  const kind = raw.kind
  const currency = raw.currency
  const rate = rateFor(currency, raw.rate, label)

  if (typeof raw.fee !== 'string' || typeof raw.tax !== 'string') fail(`${label}费用或税款不合法`)
  if (FEE_TAX_KINDS.has(kind)) {
    if (!isNonNegativeAmount(raw.fee) || !isNonNegativeAmount(raw.tax)) fail(`${label}费用或税款不合法`)
  } else if (raw.fee !== '0.00' || raw.tax !== '0.00') {
    fail(`${label}该类型费用税款必须为 0.00`)
  }

  if (raw.note !== undefined) {
    if (typeof raw.note !== 'string' || raw.note.length > MAX_NOTE) fail(`${label}备注不合法`)
  }

  let decision: DecisionLink | undefined
  if (raw.decision !== undefined) {
    if (!DECISION_KINDS.has(kind)) fail(`${label}该类型不得关联判断`)
    decision = parseDecision(raw.decision, label)
  }

  const hasSymbol = raw.symbol !== undefined
  const hasShares = raw.shares !== undefined
  const hasToCurrency = raw.toCurrency !== undefined
  const hasToAmount = raw.toAmount !== undefined
  const hasToRate = raw.toRate !== undefined

  if (SYMBOL_SHARES_KINDS.has(kind)) {
    if (!hasSymbol || !isSymbol(raw.symbol)) fail(`${label}必须有合法证券代码`)
    if (!hasShares || !isPositiveShares(raw.shares)) fail(`${label}必须有合法份额`)
    if (hasToCurrency || hasToAmount || hasToRate) fail(`${label}不得含换汇字段`)
    return {
      id: raw.id,
      date: raw.date,
      kind,
      currency,
      amount: raw.amount,
      rate,
      fee: raw.fee,
      tax: raw.tax,
      symbol: raw.symbol,
      shares: raw.shares,
      ...(raw.note !== undefined ? { note: raw.note } : {}),
      ...(decision ? { decision } : {}),
    }
  }

  if (SYMBOL_ONLY_KINDS.has(kind)) {
    if (!hasSymbol || !isSymbol(raw.symbol)) fail(`${label}必须有合法证券代码`)
    if (hasShares) fail(`${label}不得含份额`)
    if (hasToCurrency || hasToAmount || hasToRate) fail(`${label}不得含换汇字段`)
    return {
      id: raw.id,
      date: raw.date,
      kind,
      currency,
      amount: raw.amount,
      rate,
      fee: raw.fee,
      tax: raw.tax,
      symbol: raw.symbol,
      ...(raw.note !== undefined ? { note: raw.note } : {}),
    }
  }

  if (kind === 'exchange') {
    if (hasSymbol || hasShares) fail(`${label}不得含证券或份额`)
    if (!hasToCurrency || !hasToAmount || !hasToRate) fail(`${label}必须含转入币种、金额与汇率`)
    if (!isCurrency(raw.toCurrency)) fail(`${label}转入币种不合法`)
    if (raw.toCurrency === currency) fail(`${label}转入与转出币种必须不同`)
    if (!isPositiveAmount(raw.toAmount)) fail(`${label}转入金额不合法`)
    const toRate = rateFor(raw.toCurrency, raw.toRate, `${label}转入`)
    return {
      id: raw.id,
      date: raw.date,
      kind,
      currency,
      amount: raw.amount,
      rate,
      fee: raw.fee,
      tax: raw.tax,
      toCurrency: raw.toCurrency,
      toAmount: raw.toAmount,
      toRate,
      ...(raw.note !== undefined ? { note: raw.note } : {}),
    }
  }

  // deposit / withdraw / fee / tax
  if (hasSymbol || hasShares || hasToCurrency || hasToAmount || hasToRate) {
    fail(`${label}不得含证券、份额或换汇字段`)
  }
  return {
    id: raw.id,
    date: raw.date,
    kind,
    currency,
    amount: raw.amount,
    rate,
    fee: raw.fee,
    tax: raw.tax,
    ...(raw.note !== undefined ? { note: raw.note } : {}),
  }
}

function parseRates(raw: unknown): Ledger['rates'] {
  if (!isPlainObject(raw)) fail('期末汇率不是对象')
  rejectDangerousOrUnknown(raw, CURRENCY_SET, '期末汇率')
  const rates: Ledger['rates'] = {}
  for (const key of ownKeys(raw)) {
    const currency = key as Currency
    rates[currency] = rateFor(currency, raw[key], '期末')
  }
  return rates
}

/** 将未知 JSON 值校验并规整为 Ledger；损坏/不合约/重复等抛中文 Error。 */
function parseLedger(value: unknown): Ledger {
  if (!isPlainObject(value)) fail('账本不是对象')
  rejectDangerousOrUnknown(value, LEDGER_KEYS, '账本')
  if (value.version !== 1) fail('账本版本不支持')
  if (!isCalendarDate(value.asOf)) fail('估值日不合法')
  if (!Array.isArray(value.entries)) fail('流水不是数组')
  if (!Array.isArray(value.marks)) fail('期末估值不是数组')
  if (value.entries.length > MAX_ENTRIES) fail('流水超过 10000 行上限')

  const entries: Entry[] = []
  const ids = new Set<string>()
  let prevDate = ''
  for (let i = 0; i < value.entries.length; i++) {
    const entry = parseEntry(value.entries[i], i)
    if (ids.has(entry.id)) fail('流水编号重复')
    ids.add(entry.id)
    if (entry.date > value.asOf) fail('流水日期晚于估值日')
    if (prevDate && entry.date < prevDate) fail('流水日期未按升序排列')
    prevDate = entry.date
    entries.push(entry)
  }

  const marks: Mark[] = []
  const markKeys = new Set<string>()
  for (let i = 0; i < value.marks.length; i++) {
    const mark = parseMark(value.marks[i], i)
    const key = `${mark.currency}:${mark.symbol}`
    if (markKeys.has(key)) fail('期末估值存在重复证券')
    markKeys.add(key)
    marks.push(mark)
  }

  const rates = parseRates(value.rates)
  const ledger: Ledger = { version: 1, asOf: value.asOf, entries, marks, rates }
  if (value.flowValues !== undefined) {
    if (!Array.isArray(value.flowValues) || value.flowValues.length > entries.length) fail('出入金前估值列表无效')
    const eligible = new Set(entries.filter(e => ['opening', 'deposit', 'withdraw'].includes(e.kind)).map(e => e.id))
    const keys = new Set(['id', 'amount'])
    ledger.flowValues = value.flowValues.map(row => {
      if (!isPlainObject(row)) fail('出入金前估值格式无效')
      rejectDangerousOrUnknown(row, keys, '出入金前估值')
      if (!isId(row.id) || !eligible.delete(row.id)) fail('出入金前估值重复或找不到对应的外部流水')
      if (!isNonNegativeAmount(row.amount)) fail('出入金前估值须为非负人民币金额')
      return { id: row.id, amount: row.amount }
    })
  }
  return ledger
}

export function parseBackup(text: string): Ledger {
  if (typeof text !== 'string') fail('备份内容不是字符串')
  let parsed: unknown
  try {
    parsed = JSON.parse(text) as unknown
  } catch {
    fail('备份内容不是合法 JSON')
  }
  return parseLedger(parsed)
}

export function serializeBackup(ledger: Ledger): string {
  return JSON.stringify(ledger)
}

export function readLedger(storage: Storage): { ledger: Ledger | null; raw: string | null } {
  let raw: string | null
  try {
    raw = storage.getItem(STORAGE_KEY)
  } catch {
    fail('本机存储读取失败')
  }
  if (raw === null) return { ledger: null, raw: null }
  try {
    return { ledger: parseBackup(raw), raw }
  } catch {
    return { ledger: null, raw }
  }
}

/**
 * 校验后写入。expectedRaw 须与当前本机原文一致（无数据时为 null），否则抛冲突且不覆盖。
 * @returns 写入后的 raw 字符串
 */
export function writeLedger(storage: Storage, ledger: Ledger, expectedRaw: string | null): string {
  // 先规整校验，避免脏数据落盘
  const normalized = parseLedger(ledger)
  const raw = serializeBackup(normalized)
  let current: string | null
  try {
    current = storage.getItem(STORAGE_KEY)
  } catch {
    fail('本机存储读取失败')
  }
  if (current !== expectedRaw) fail('本机内容冲突，未覆盖原数据')
  try {
    storage.setItem(STORAGE_KEY, raw)
  } catch {
    fail('本机存储写入失败')
  }
  return raw
}
