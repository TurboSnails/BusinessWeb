// public/data 数据文件统一外壳：生产脚本的读写工具（规范见 src/utils/datasetEnvelope.ts 文件头）。
//
// - 原本是对象的文件：外壳字段并列写在顶层（inline），原有键不动；
// - 原本是数组或「键 → 记录」映射的文件：载荷放进 data（wrapped）。
// 读取方一律用 unwrapDataset / readDatasetPayload：旧文件（没有外壳）原样返回，过渡期两种都能读。
// 各文件的频率、日历、单位、数据日推算写在 dataset-specs.mjs，生产脚本经 envelopeFor() 生成外壳。
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

export const ENVELOPE_MARKER_KEYS = ['source', 'generatedAt', 'frequency', 'expectedLagDays', 'status']
export const META_KEYS = ['schemaVersion', 'source', 'asOf', 'asOfByMarket', 'generatedAt', 'frequency', 'expectedLagDays', 'calendar', 'units', 'currency', 'status']
export const FREQUENCIES = ['intraday', 'daily', 'weekly', 'monthly', 'quarterly', 'annual', 'irregular', 'static']
export const CALENDARS = ['cn', 'hk', 'us', 'days']
export const MARKETS = ['cn', 'hk', 'us']
export const STATUSES = ['complete', 'partial']

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const isRecord = value => typeof value === 'object' && value !== null && !Array.isArray(value)

export function isCalendarDate(value) {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return false
  const time = Date.parse(`${value}T00:00:00.000Z`)
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value
}

/** 是否带外壳：同时具备识别键（只有 schemaVersion / generatedAt 的旧文件不算） */
export function isDatasetEnvelope(value) {
  return isRecord(value) && ENVELOPE_MARKER_KEYS.every(key => key in value)
}

/** 外壳字段问题列表（空数组表示合规）；与 src/utils/datasetEnvelope.ts 的 zod 校验同一口径 */
export function metaProblems(meta) {
  const out = []
  if (!Number.isInteger(meta.schemaVersion) || meta.schemaVersion < 1) out.push('schemaVersion 应为正整数')
  if (!Array.isArray(meta.source) || !meta.source.length) out.push('source 应为非空数组')
  else for (const s of meta.source) {
    if (!isRecord(s) || typeof s.id !== 'string' || !s.id) out.push('source[].id 应为非空字符串')
    else if (!(s.url === null || typeof s.url === 'string') || !(s.fetchedAt === null || typeof s.fetchedAt === 'string')) out.push(`source ${s.id} 的 url / fetchedAt 应为字符串或 null`)
  }
  if (!(meta.asOf === null || isCalendarDate(meta.asOf))) out.push('asOf 应为真实存在的 YYYY-MM-DD 或 null')
  if (!(meta.asOfByMarket == null || (isRecord(meta.asOfByMarket) && Object.entries(meta.asOfByMarket).every(([market, asOf]) => MARKETS.includes(market) && (asOf === null || isCalendarDate(asOf)))))) out.push('asOfByMarket 应为 { cn | hk | us: 真实存在的 YYYY-MM-DD | null }')
  if (typeof meta.generatedAt !== 'string' || Number.isNaN(Date.parse(meta.generatedAt)) || !/T.*(Z|[+-]\d{2}:\d{2})$/.test(meta.generatedAt)) out.push('generatedAt 应为带时区的 ISO 时间')
  if (!FREQUENCIES.includes(meta.frequency)) out.push(`frequency 应为 ${FREQUENCIES.join(' / ')}`)
  if (!Number.isInteger(meta.expectedLagDays) || meta.expectedLagDays < 0) out.push('expectedLagDays 应为非负整数')
  if (!CALENDARS.includes(meta.calendar)) out.push(`calendar 应为 ${CALENDARS.join(' / ')}`)
  if (!isRecord(meta.units) || Object.values(meta.units).some(v => typeof v !== 'string')) out.push('units 应为 { 字段: 单位 }')
  if (!(meta.currency === null || (typeof meta.currency === 'string' && /^[A-Z]{3}$/.test(meta.currency)))) out.push('currency 应为三位币种代码或 null')
  if (!STATUSES.includes(meta.status)) out.push('status 应为 complete / partial')
  return out
}

export function pickMeta(envelope) {
  return Object.fromEntries(META_KEYS.filter(key => key !== 'asOfByMarket' || key in envelope).map(key => [key, envelope[key] ?? null]))
}

/** 拆外壳：{ meta, data }；旧文件 meta 为 null、data 原样。外壳字段不合规时抛错。 */
export function unwrapDataset(json) {
  if (!isDatasetEnvelope(json)) return { meta: null, data: json }
  const meta = pickMeta(json)
  const problems = metaProblems(meta)
  if (problems.length) throw new Error(`外壳字段不合规：${problems.join('；')}`)
  return { meta, data: 'data' in json ? json.data : json }
}

export const datasetPayload = json => unwrapDataset(json).data

/** 读文件并拆外壳；文件不存在时返回 { meta: null, data: fallback }（未给 fallback 时照常抛错）。 */
export function readDataset(file, fallback) {
  if (fallback !== undefined && !existsSync(file)) return { meta: null, data: fallback }
  return unwrapDataset(JSON.parse(readFileSync(file, 'utf8')))
}

export const readDatasetPayload = (file, fallback) => readDataset(file, fallback).data

/**
 * 组装带外壳的文件内容。shape：
 * - 'wrapped'：{ ...meta, data: payload }（数组、映射）；
 * - 'inline'：{ ...meta, ...payload }（对象；payload 里同名的外壳字段以 meta 为准）。
 */
export function wrapDataset(meta, payload, shape) {
  const problems = metaProblems(meta)
  if (problems.length) throw new Error(`外壳字段不合规：${problems.join('；')}`)
  const head = Object.fromEntries(META_KEYS.filter(key => key !== 'asOfByMarket' || meta[key] != null).map(key => [key, meta[key]]))
  if (shape === 'wrapped') return { ...head, data: payload }
  if (!isRecord(payload)) throw new Error('inline 外壳的载荷必须是对象')
  if ('data' in payload) throw new Error('inline 载荷不能有 data 键（会被当成 wrapped）')
  const rest = Object.fromEntries(Object.entries(payload).filter(([key]) => !META_KEYS.includes(key)))
  return { ...head, ...rest }
}

/** 比较内容时忽略的易变字段：生成时间与来源取数时间（只看外壳这两处，不碰载荷里同名字段） */
function stableView(json) {
  if (!isDatasetEnvelope(json)) return json
  const { generatedAt: _g, source, ...rest } = json
  return { ...rest, source: Array.isArray(source) ? source.map(s => (isRecord(s) ? { ...s, fetchedAt: null } : s)) : source }
}

/** 两份文件内容（已解析）除生成时间、取数时间外是否相同 */
export function sameDatasetContent(a, b) {
  return JSON.stringify(stableView(a)) === JSON.stringify(stableView(b))
}

/**
 * 写带外壳的文件：除生成时间、取数时间外内容没变就不动文件（保留旧 generatedAt），避免定时任务产生无意义提交。
 * serialize 默认 JSON.stringify(value, null, indent)；需要逐行排版的文件传自定义 serialize。返回是否写入。
 */
export function writeDataset(file, envelope, { indent = 2, serialize, force = false } = {}) {
  if (!force && existsSync(file)) {
    try {
      if (sameDatasetContent(JSON.parse(readFileSync(file, 'utf8')), envelope)) return false
    } catch { /* 旧文件损坏就直接覆盖 */ }
  }
  const text = serialize ? serialize(envelope) : `${JSON.stringify(envelope, null, indent || undefined)}\n`
  mkdirSync(dirname(file), { recursive: true })
  const temporary = `${file}.${process.pid}.tmp`
  writeFileSync(temporary, text)
  renameSync(temporary, file)
  return true
}

/** 最大的 YYYY-MM-DD；没有有效日期时为 null */
export function maxIsoDate(values) {
  let out = null
  for (const v of values) {
    const day = typeof v === 'string' ? v.slice(0, 10) : null
    if (isCalendarDate(day) && (!out || day > out)) out = day
  }
  return out
}

/** 按 CN / HK / US 分组取最大日期；ADR / 纳指并入美股，某市场完全缺日期时保留 null。 */
export function marketIsoDates(rows, marketOf, dateOf) {
  const calendar = { cn: 'cn', hk: 'hk', us: 'us', adr: 'us', ndx: 'us' }
  const dates = new Map()
  for (const row of rows) {
    const market = calendar[marketOf(row)]
    if (!market) continue
    if (!dates.has(market)) dates.set(market, null)
    const day = maxIsoDate([dateOf(row)])
    if (day && (!dates.get(market) || day > dates.get(market))) dates.set(market, day)
  }
  return Object.fromEntries(MARKETS.filter(market => dates.has(market)).map(market => [market, dates.get(market)]))
}

/** 最大的 ISO 时间串；没有时为 null */
export function maxIsoTime(values) {
  let out = null
  for (const v of values) if (typeof v === 'string' && !Number.isNaN(Date.parse(v)) && (!out || Date.parse(v) > Date.parse(out))) out = v
  return out
}
