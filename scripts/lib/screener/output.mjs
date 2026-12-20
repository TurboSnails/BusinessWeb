// 行对象 ↔ 发布文件（列式）。发布文件同时是下一次增量的输入：没有新申报的发行人沿用上一版的行，不重新请求。
import { FLAG, MVP_METRIC_KEYS, SCHEMA, SIC_SECTORS, STALE_REPORT_MONTHS } from './fields.mjs'

const ROW_FIELDS = ['id', 'issuer', 'tickers', 'name', 'exchange', 'sector', 'reportCcy', 'fyEnd', 'lastForm', 'filed', 'periodEnd', 'ttmEnd', 'sharesAsOf', 'flags']
const SEC_FIELDS = ['id', 'issuer', 'kind', 'classLabel', 'listed', 'quoteCcy', 'shares', 'sharesAsOf', 'sharesAccn', 'underlyingPerUnit', 'convertsTo', 'ratioAccn', 'primary']

export const hasFinancials = row => ['revenue', 'netIncome', 'totalAssets'].some(k => row.v?.[k] != null)

const monthsBefore = (day, n) => {
  const [y, m, d] = day.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1 - n, 1))
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate()
  return `${t.toISOString().slice(0, 7)}-${String(Math.min(d, last)).padStart(2, '0')}`
}

/** 截止日相关的旗标（STALE_REPORT）在发布时按截止日重算：水位前进后，没重取的行也要更新 */
export function withCutoffFlags(row, cutoff) {
  const stale = cutoff && row.periodEnd && row.periodEnd < monthsBefore(cutoff, STALE_REPORT_MONTHS)
  return { ...row, flags: (row.flags & ~FLAG.STALE_REPORT) | (stale ? FLAG.STALE_REPORT : 0) }
}

/** entries：[{ row, securities }]（row 含 id、tickers、name、exchange 等）→ { fundamentals, securities } 载荷 */
export function buildPayloads(entries, { cutoff, rules }) {
  const rows = entries.map(e => withCutoffFlags(e.row, cutoff)).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const counted = rows.filter(r => !(r.flags & FLAG.SHELL))
  const fundamentals = {
    schema: SCHEMA.fundamentals,
    market: 'us',
    edgarCutoff: cutoff,
    universe: { total: counted.length, withFinancials: counted.filter(hasFinancials).length, rules, coverageLabel: 'full' },
    coverage: Object.fromEntries(MVP_METRIC_KEYS.map(k => [k, rows.filter(r => r.v[k] != null).length])),
    sectors: [...SIC_SECTORS],
    sectorScheme: 'sic-major',
    rows: {
      ...Object.fromEntries(ROW_FIELDS.map(f => [f, rows.map(r => r[f] ?? (f === 'flags' || f === 'sector' ? 0 : null))])),
      v: Object.fromEntries(MVP_METRIC_KEYS.map(k => [k, rows.map(r => r.v[k] ?? null)])),
    },
  }
  const secs = entries.flatMap(e => e.securities).sort((a, b) => (a.issuer === b.issuer ? (a.id < b.id ? -1 : 1) : a.issuer < b.issuer ? -1 : 1))
  const securities = { schema: SCHEMA.securities, edgarCutoff: cutoff, rows: Object.fromEntries(SEC_FIELDS.map(f => [f, secs.map(s => s[f] ?? (f === 'listed' || f === 'primary' ? false : null))])) }
  return { fundamentals, securities }
}

/** 发布文件 → Map(cik → { row, securities })（增量沿用上一版） */
export function entriesFromFiles(fundamentals, securities) {
  const out = new Map()
  const r = fundamentals?.rows
  if (!r?.id) return out
  for (let i = 0; i < r.id.length; i++) {
    const row = Object.fromEntries(ROW_FIELDS.map(f => [f, r[f]?.[i] ?? null]))
    row.v = Object.fromEntries(MVP_METRIC_KEYS.map(k => [k, r.v?.[k]?.[i] ?? null]))
    out.set(row.issuer, { row, securities: [] })
  }
  const s = securities?.rows
  for (let i = 0; i < (s?.id?.length ?? 0); i++) {
    const sec = Object.fromEntries(SEC_FIELDS.map(f => [f, s[f]?.[i] ?? null]))
    out.get(sec.issuer)?.securities.push(sec)
  }
  return out
}

/** 校验载荷（键名与契约一致、列长度一致） */
export function validatePayloads({ fundamentals, securities }) {
  const problems = []
  const n = fundamentals.rows.id.length
  for (const f of ROW_FIELDS) if (fundamentals.rows[f]?.length !== n) problems.push(`rows.${f} 长度不等于 ${n}`)
  const keys = Object.keys(fundamentals.rows.v)
  if (keys.join() !== MVP_METRIC_KEYS.join()) problems.push('rows.v 键名与契约不一致')
  for (const k of keys) if (fundamentals.rows.v[k].length !== n) problems.push(`rows.v.${k} 长度不等于 ${n}`)
  if (new Set(fundamentals.rows.id).size !== n) problems.push('rows.id 有重复')
  const m = securities.rows.id.length
  for (const f of SEC_FIELDS) if (securities.rows[f]?.length !== m) problems.push(`securities.rows.${f} 长度不等于 ${m}`)
  if (new Set(securities.rows.id).size !== m) problems.push('securities.rows.id 有重复')
  // 主证券：同一发行人、已上市、标为 primary
  const at = new Map(securities.rows.id.map((id, i) => [id, i]))
  fundamentals.rows.id.forEach((id, k) => {
    const i = at.get(id)
    if (i == null) { problems.push(`主证券 ${id} 不在 us-securities.json`); return }
    if (securities.rows.issuer[i] !== fundamentals.rows.issuer[k]) problems.push(`主证券 ${id} 不属于发行人 ${fundamentals.rows.issuer[k]}`)
    if (!securities.rows.listed[i]) problems.push(`主证券 ${id} 未上市`)
    if (!securities.rows.primary[i]) problems.push(`主证券 ${id} 没有标 primary`)
  })
  return problems
}
