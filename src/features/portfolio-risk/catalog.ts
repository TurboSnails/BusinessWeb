import { cnCode } from './cnCode'
import { isCalendarDate as validDate } from '../../utils/datasetEnvelope'
import type { Currency } from '../return-attribution/types'
import { issuerKey } from '../investment-plan/diversification'
import type { Catalog, Fund, Security } from './types'

const USD_MARKETS = new Set(['us', 'ndx', 'adr'])
const MARKET_RANK: Record<string, number> = { us: 0, adr: 1, ndx: 2 }
/**
 * 权重合计允许超出 100% 的上限（0.3%）：以内按合计归一，超过则整只拒绝并记入 rejected。依据：
 * - 站内存 6 位小数，每只最多差 0.5e-6，504 只最坏合计 0.025%；
 * - 官方文件自身取整：最粗的只给两位百分数，每只误差在 ±0.005% 内均匀分布（标准差 0.0029%），
 *   504 只合计的标准差约 0.065%，4 倍约 0.26%。两项相加约 0.29%。
 * 实测（2026-12-18 清单）：SPY 合计 100.0147%，IYW（两位百分数）100.05%。重复计行、单位错误等通常超出 1% 以上。
 */
export const SUM_SLACK = 0.003
export const sumProblem = (sum: number) => `权重合计 ${(sum * 100).toFixed(2)}%，超过 100%`

const US_TICKER_RE = /^[A-Z][A-Z0-9]{0,9}([.-][A-Z0-9]{1,3})?$/
const NON_EQUITY_RE =
  /^(CASH|USD|EUR|GBP|JPY|CNH|CNY|HKD|MONEY|CURRENCY|FUT|FUTURE|SWAP|FORWARD|OPTION|TREASURY|BILL|BOND|NOTE|DERIV)$/i
/** 港股：1–5 位纯数字，可选 .HK；不剥离杂字符，拒绝 .SS/.SZ/.SH 等冲突后缀。 */
const HK_CODE_RE = /^(\d{1,5})(?:\.HK)?$/i
type CompanyRow = { c: string; n: string; m: string; s?: string | null }

function isUsEquityTicker(raw: string): boolean {
  const t = raw.trim().toUpperCase()
  return US_TICKER_RE.test(t)
}

function padHk(symbol: string): string | null {
  const m = symbol.trim().match(HK_CODE_RE)
  return m ? m[1].padStart(5, '0') : null
}

function isCanonicalUsdCode(c: string, ik: string): boolean {
  const norm = c.toUpperCase().replace(/[./]/g, '-')
  return norm === ik || c.toUpperCase() === ik
}

function betterUsd(a: CompanyRow, b: CompanyRow): CompanyRow {
  const ra = MARKET_RANK[a.m] ?? 9
  const rb = MARKET_RANK[b.m] ?? 9
  if (ra !== rb) return ra < rb ? a : b
  const ik = issuerKey(a.c)
  if (isCanonicalUsdCode(a.c, ik) !== isCanonicalUsdCode(b.c, ik)) {
    return isCanonicalUsdCode(a.c, ik) ? a : b
  }
  return a
}

function toSecurity(row: CompanyRow, key: string, symbol: string): Security {
  const sector = typeof row.s === 'string' && row.s.trim() ? row.s : null
  return { key, symbol, name: row.n, sector }
}

function syntheticUs(symbol: string, name: string): Security {
  const canon = issuerKey(symbol)
  return { key: `us:${canon}`, symbol: canon, name: name || canon, sector: null }
}

type HoldingRow = { ticker: string; name: string; weight: number }

function parseTop(top: unknown[]): HoldingRow[] {
  const out: HoldingRow[] = []
  for (const x of top) {
    if (!x || typeof x !== 'object') continue
    const o = x as { ticker?: unknown; name?: unknown; weight?: unknown }
    if (typeof o.ticker !== 'string' || typeof o.weight !== 'number') continue
    if (!Number.isFinite(o.weight) || o.weight <= 0 || o.weight > 1) continue
    out.push({
      ticker: o.ticker.trim(),
      name: typeof o.name === 'string' && o.name.trim() ? o.name.trim() : o.ticker.trim(),
      weight: o.weight,
    })
  }
  return out
}

function parseAll(all: unknown[], names: Map<string, string>): HoldingRow[] {
  const out: HoldingRow[] = []
  for (const x of all) {
    if (!Array.isArray(x) || x.length < 2) continue
    const ticker = x[0]
    const weight = x[1]
    if (typeof ticker !== 'string' || typeof weight !== 'number') continue
    if (!Number.isFinite(weight) || weight <= 0 || weight > 1) continue
    const t = ticker.trim()
    out.push({ ticker: t, name: names.get(t) ?? names.get(t.toUpperCase()) ?? (typeof x[2]==='string' ? x[2] : t), weight })
  }
  return out
}

function hasDuplicateTickers(rows: HoldingRow[]): boolean {
  const seen = new Set<string>()
  for (const r of rows) {
    const k = r.ticker.toUpperCase()
    if (seen.has(k)) return true
    seen.add(k)
  }
  return false
}

/** 从 tech-etf-compare holdings + company-index items 建穿透目录。非法输入得到空目录。 */
export function buildCatalog(etf: unknown, companies: unknown): Catalog {
  const usdByIssuer = new Map<string, Security>()
  const usdAlias = new Map<string, string>()
  const hkByCode = new Map<string, Security>()
  const cnByCode = new Map<string, Security>()
  let sectorAsOf: string | null = null

  if (companies && typeof companies === 'object') {
    const body = companies as { asOf?: unknown; items?: unknown }
    if (typeof body.asOf === 'string' && validDate(body.asOf)) sectorAsOf = body.asOf
    if (Array.isArray(body.items)) {
      const usdBest = new Map<string, CompanyRow>()
      for (const raw of body.items) {
        if (!raw || typeof raw !== 'object') continue
        const row = raw as CompanyRow
        if (typeof row.c !== 'string' || typeof row.n !== 'string' || typeof row.m !== 'string') continue
        const c = row.c.trim()
        if (!c) continue
        if (USD_MARKETS.has(row.m)) {
          const ik = issuerKey(c)
          const prev = usdBest.get(ik)
          usdBest.set(ik, prev ? betterUsd(prev, { ...row, c, n: row.n.trim() }) : { ...row, c, n: row.n.trim() })
          usdAlias.set(c.toUpperCase(), ik)
          usdAlias.set(c.toUpperCase().replace(/[./]/g, '-'), ik)
          usdAlias.set(ik, ik)
        } else if (row.m === 'hk') {
          const code = padHk(c)
          if (code) hkByCode.set(code, toSecurity(row, `hk:${code}`, code))
        } else if (row.m === 'cn') {
          const code = cnCode(c)
          if (code) cnByCode.set(code, toSecurity(row, `cn:${code}`, code))
        }
      }
      for (const [ik, row] of usdBest) {
        const display = row.c.toUpperCase().replace(/[./]/g, '-')
        const security = toSecurity(row, `us:${ik}`, issuerKey(display))
        usdByIssuer.set(ik, security)
        usdAlias.set(row.c.toUpperCase(), ik)
        usdAlias.set(display, ik)
        usdAlias.set(ik, ik)
      }
    }
  }

  const resolveUsd = (ticker: string, name: string): Security | undefined => {
    if (!isUsEquityTicker(ticker)) return undefined
    const ik = issuerKey(ticker)
    const hit = usdByIssuer.get(ik) ?? usdByIssuer.get(usdAlias.get(ticker.toUpperCase()) ?? '')
    // CASH、BILL 等既可能是类别也可能是股票，基金行需有公司名佐证。
    const billHoldings = ticker === 'BILL' && /^BILL(?:\.COM)? HOLDINGS(?: INC\.?)?$/i.test(name)
    if (NON_EQUITY_RE.test(ticker) && !billHoldings && (!hit || name.toUpperCase() !== hit.name.toUpperCase())) return undefined
    if (hit) return hit
    const syn = syntheticUs(ticker, name)
    usdByIssuer.set(ik, syn)
    usdAlias.set(ticker.toUpperCase(), ik)
    usdAlias.set(ik, ik)
    return syn
  }

  const funds = new Map<string, Fund>()
  const rejected = new Map<string, string>()
  const holdings =
    etf && typeof etf === 'object' && (etf as { holdings?: unknown }).holdings && typeof (etf as { holdings: unknown }).holdings === 'object'
      ? ((etf as { holdings: Record<string, unknown> }).holdings)
      : null

  if (holdings) {
    for (const [rawSym, raw] of Object.entries(holdings)) {
      const symbol = rawSym.trim().toUpperCase()
      // 基金只认原始美元字母代码，不造同指数替代
      if (!symbol || !/^[A-Z][A-Z0-9]{0,9}$/.test(symbol) || !raw || typeof raw !== 'object') continue
      const h = raw as { asOf?: unknown; top?: unknown; all?: unknown }
      const reject = (reason: string) => { rejected.set(`USD:${symbol}`, reason) }
      if (typeof h.asOf !== 'string' || !validDate(h.asOf)) { reject('持仓日期无效'); continue }

      const topRows = Array.isArray(h.top) ? parseTop(h.top) : []
      const names = new Map<string, string>()
      for (const r of topRows) {
        names.set(r.ticker, r.name)
        names.set(r.ticker.toUpperCase(), r.name)
      }

      let full = false
      let rows: HoldingRow[]
      if (Array.isArray(h.all) && h.all.length > 0) {
        full = true
        rows = parseAll(h.all, names)
      } else if (topRows.length > 0) {
        rows = topRows
      } else {
        // 一行都没有是没取到资料；有行却全部不合格才是数据异常
        if (Array.isArray(h.top) && h.top.length > 0) reject('成分权重无效')
        continue
      }
      if (!rows.length) { reject('成分权重无效'); continue }
      if (hasDuplicateTickers(rows)) { reject('成分代码重复'); continue }

      let sum = rows.reduce((s, r) => s + r.weight, 0)
      if (sum > 1 + SUM_SLACK) { reject(sumProblem(sum)); continue }
      if (sum > 1) {
        rows = rows.map(r => ({ ...r, weight: r.weight / sum }))
        sum = 1
      }

      const merged = new Map<string, { security: Security; weight: number }>()
      for (const r of rows) {
        const security = resolveUsd(r.ticker, r.name)
        if (!security) continue
        const prev = merged.get(security.key)
        if (prev) prev.weight += r.weight
        else merged.set(security.key, { security, weight: r.weight })
      }
      if (!merged.size) continue

      funds.set(symbol, {
        symbol,
        asOf: h.asOf,
        full,
        members: [...merged.values()].sort((a, b) => b.weight - a.weight || a.security.symbol.localeCompare(b.security.symbol)),
      })
    }
  }

  const security = (symbol: string, currency: Currency): Security | undefined => {
    const raw = symbol.trim()
    if (!raw) return undefined
    if (currency === 'USD') {
      if (!isUsEquityTicker(raw)) return undefined
      const ik = issuerKey(raw)
      return usdByIssuer.get(ik) ?? usdByIssuer.get(usdAlias.get(raw.toUpperCase()) ?? '')
    }
    if (currency === 'HKD') {
      const code = padHk(raw)
      return code ? hkByCode.get(code) : undefined
    }
    if (currency === 'CNY') {
      const code = cnCode(raw)
      return code ? cnByCode.get(code) : undefined
    }
    return undefined
  }

  return { security, funds, rejected, sectorAsOf }
}
