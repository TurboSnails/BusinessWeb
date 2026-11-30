// 各家族外壳规则共用的小工具（规则本身见同目录 *.mjs，注册入口 index.mjs，读写见 ../dataset-specs.mjs）。
import { maxIsoDate } from '../dataset-envelope.mjs'

export { marketIsoDates, maxIsoDate, maxIsoTime } from '../dataset-envelope.mjs'

/** YYYY-MM-DD 或 null（接受 ISO 时间串，取日期部分） */
export const isoDay = v => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null)

/** 落后于 asOf（或缺日期）的记录占比超过一成（与 ../dataset-specs.mjs 的 PARTIAL_SHARE、巡检 staleShare 一致）→ 该标 partial */
export const mostlyBehind = (dates, asOf, share = 0.1) =>
  Boolean(asOf && dates.length && dates.filter(d => !d || String(d).slice(0, 10) < asOf).length / dates.length > share)

/** 一条来源；url / fetchedAt 不知道时写 null */
export const src = (id, url = null, fetchedAt = null) => ({ id, url, fetchedAt })

/** 序列 [[date, value], ...] 或 [{date|d|t, ...}] 里最大的日期 */
export function lastDate(rows, pick = r => (Array.isArray(r) ? r[0] : r?.date ?? r?.d ?? r?.t)) {
  if (!Array.isArray(rows) || !rows.length) return null
  return maxIsoDate(rows.map(pick).map(v => (typeof v === 'number' ? new Date(v).toISOString() : v)))
}

/**
 * 冻结研究快照（手工同步、不再更新）的规则：frequency static，calendar days，expectedLagDays 0。
 * 巡检对 static 文件不判过期（只核对外壳是否合规）。asOf 取载荷里的 asOf / retrievalDate，或规则给定的日期。
 */
export function staticSpec({ asOf = null, source, units = {}, currency = null, rename, schemaVersion = 1, indent = 2 } = {}) {
  return {
    shape: 'inline', schemaVersion, frequency: 'static', calendar: 'days', expectedLagDays: 0, currency, units, indent,
    ...(rename ? { rename } : {}),
    derive: body => ({
      asOf: (typeof asOf === 'function' ? asOf(body) : asOf) ?? isoDay(body?.asOf) ?? isoDay(body?.retrievalDate) ?? null,
      source: typeof source === 'function' ? source(body) : source,
      status: 'complete',
    }),
  }
}
