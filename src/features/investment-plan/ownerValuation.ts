// 作者持仓的估值与财报：读 public/data/owner-valuation.json（scripts/owner-valuation.mjs 每个交易日写），
// 算每只的市盈率、远期市盈率，按市值的组合综合市盈率，和标普 500 比。纯函数。
//
// 综合市盈率 = 股票市值合计 ÷ 归属这些股数的盈利合计（= 按市值加权的盈利收益率取倒数，和指数同一算法），
// 亏损公司的负盈利也算进去，所以亏损股会把综合市盈率抬高；另给一个「只算盈利公司」的口径。
// 远期市盈率用 Yahoo 的 forwardEps（下一财年一致预期），标普 500 用 History of Market 自算的 FY1/FY2 混合口径，两边不完全同口径。

export type ValuationItem = {
  status: 'ok' | 'stale' | 'missing'
  statusNote?: string
  price?: number | null
  trailingEps?: number | null
  forwardEps?: number | null
  nextEarnings?: string | null
  nextEarningsEstimate?: boolean | null
}

export type SpxValuation = { trailing: number; forward: number; trailingAsOf: string | null; forwardAsOf: string | null; updated: string | null; stale?: boolean }

export type OwnerValuationFile = {
  schemaVersion: 1
  generatedAt: string
  asOf: string
  items: Record<string, ValuationItem>
  spx: SpxValuation | null
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)

/** 文件 → 结构；形状不对返回 null（页面显示读取失败） */
export function parseOwnerValuation(raw: unknown): OwnerValuationFile | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (r.schemaVersion !== 1 || !isDay(r.asOf) || typeof r.generatedAt !== 'string' || !r.items || typeof r.items !== 'object') return null
  const items: Record<string, ValuationItem> = {}
  for (const [code, v] of Object.entries(r.items as Record<string, unknown>)) {
    if (!v || typeof v !== 'object') continue
    const o = v as Record<string, unknown>
    const status = o.status === 'ok' || o.status === 'stale' ? o.status : 'missing'
    items[code] = {
      status,
      ...(typeof o.statusNote === 'string' ? { statusNote: o.statusNote } : {}),
      price: isNum(o.price) && o.price > 0 ? o.price : null,
      trailingEps: isNum(o.trailingEps) ? o.trailingEps : null,
      forwardEps: isNum(o.forwardEps) ? o.forwardEps : null,
      nextEarnings: isDay(o.nextEarnings) ? o.nextEarnings : null,
      nextEarningsEstimate: typeof o.nextEarningsEstimate === 'boolean' ? o.nextEarningsEstimate : null,
    }
  }
  const s = r.spx as Record<string, unknown> | null | undefined
  const spx: SpxValuation | null =
    s && isNum(s.trailing) && isNum(s.forward)
      ? {
          trailing: s.trailing,
          forward: s.forward,
          trailingAsOf: isDay(s.trailingAsOf) ? s.trailingAsOf : null,
          forwardAsOf: isDay(s.forwardAsOf) ? s.forwardAsOf : null,
          updated: isDay(s.updated) ? s.updated : null,
          ...(s.stale === true ? { stale: true } : {}),
        }
      : null
  return { schemaVersion: 1, generatedAt: r.generatedAt, asOf: r.asOf, items, spx }
}

/** 单只的市盈率：盈利 ≤ 0 记「亏损」，缺数据记 null */
export type PeValue = { kind: 'pe'; value: number } | { kind: 'loss' } | null
export function peOf(price: number | null | undefined, eps: number | null | undefined): PeValue {
  if (!isNum(price) || price <= 0 || !isNum(eps)) return null
  return eps > 0 ? { kind: 'pe', value: price / eps } : { kind: 'loss' }
}

export type ValuationRow = {
  code: string
  name: string
  shares: number
  price: number | null
  value: number | null
  /** 占股票部分市值（不含现金） */
  weight: number | null
  trailing: PeValue
  forward: PeValue
  nextEarnings: string | null
  nextEarningsEstimate: boolean | null
  status: ValuationItem['status']
}

export type Composite = {
  /** 全部持仓（亏损也计入）；盈利合计 ≤ 0 时为 null */
  all: number | null
  /** 只算盈利为正的公司 */
  profitable: number | null
  /** 有数据的市值占股票市值 */
  coverage: number
  /** 计入「只算盈利公司」的市值占比 */
  profitableShare: number
}

export function buildValuationRows(lines: readonly { code: string; name: string; shares: string }[], file: OwnerValuationFile): ValuationRow[] {
  const rows = lines.map(l => {
    const it = file.items[l.code]
    const shares = Number(l.shares)
    const price = it?.price ?? null
    return {
      code: l.code,
      name: l.name,
      shares,
      price,
      value: price !== null && Number.isFinite(shares) ? price * shares : null,
      weight: null as number | null,
      trailing: peOf(price, it?.trailingEps),
      forward: peOf(price, it?.forwardEps),
      nextEarnings: it?.nextEarnings ?? null,
      nextEarningsEstimate: it?.nextEarningsEstimate ?? null,
      status: it?.status ?? 'missing',
    }
  })
  const total = rows.reduce((a, r) => a + (r.value ?? 0), 0)
  for (const r of rows) r.weight = r.value !== null && total > 0 ? r.value / total : null
  return rows
}

/** 综合市盈率：Σ市值 ÷ Σ(股数 × 每股盈利) */
export function compositePe(lines: readonly { code: string; shares: string }[], file: OwnerValuationFile, field: 'trailingEps' | 'forwardEps'): Composite {
  let value = 0, earnings = 0, covered = 0, posValue = 0, posEarnings = 0
  for (const l of lines) {
    const it = file.items[l.code]
    const shares = Number(l.shares)
    const price = it?.price
    if (!isNum(price) || !Number.isFinite(shares)) continue
    const v = price * shares
    value += v
    const eps = it?.[field]
    if (!isNum(eps)) continue
    covered += v
    earnings += eps * shares
    if (eps > 0) {
      posValue += v
      posEarnings += eps * shares
    }
  }
  return {
    all: earnings > 0 && covered > 0 ? covered / earnings : null,
    profitable: posEarnings > 0 ? posValue / posEarnings : null,
    coverage: value > 0 ? covered / value : 0,
    profitableShare: value > 0 ? posValue / value : 0,
  }
}

/** 相对标普 500：组合 ÷ 标普 − 1（正数 = 比标普贵） */
export const premiumVs = (mine: number | null, spx: number | null | undefined): number | null =>
  mine !== null && isNum(spx) && spx > 0 ? mine / spx - 1 : null

/** 距下次财报的天数（按日历日） */
export function daysUntil(day: string, today: string): number {
  return Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000)
}
