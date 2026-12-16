// 模型组合建仓：总资金（美元）× 比例（或直接给美元金额）÷ 建仓日收盘价 → 股数（向下取整），再算成本和剩余现金。
// 金额一律用 bigint 美分算，价格（复权收盘价，浮点）先换成精确分数，避免浮点乘除的误差；纯函数，不读写存储。
// 股票、ETF 买整股；加密资产（BTC-USD 这类自然日序列）可买零碎份额，精确到计划文档允许的 4 位小数。
import { fenToYuan, normalizeYuanInput, type Yuan } from './money'
import type { ImportAlloc } from './researchImport'
import { isCalendarDaySymbol } from './volatility'

export type PriceSeries = { dates: readonly string[]; adjClose: readonly number[]; close?: readonly number[] }

/** 份额的小数位上限（与计划文档 SHARES_RE 一致） */
export const SHARE_DECIMALS = 4
const SHARE_SCALE = 10n ** BigInt(SHARE_DECIMALS)

/** 能买零碎份额的代码：加密资产 */
export function isFractionalSymbol(symbol: string): boolean {
  return isCalendarDaySymbol(symbol)
}

/** 正的有限浮点价格 → 精确分数 num / den（按 JS 最短十进制写法，如 412.35 → 41235 / 100） */
export function priceToRational(price: number): { num: bigint; den: bigint } | null {
  if (!Number.isFinite(price) || price <= 0) return null
  let s = String(price)
  if (/e/i.test(s)) s = price.toFixed(12).replace(/0+$/, '').replace(/\.$/, '')
  const m = /^(\d+)(?:\.(\d+))?$/.exec(s)
  if (!m) return null
  const frac = m[2] ?? ''
  const num = BigInt(m[1] + frac)
  if (num <= 0n) return null
  return { num, den: 10n ** BigInt(frac.length) }
}

/** 份额串 → 以 1/10^4 份为单位的整数 */
function shareTicks(shares: string): bigint | null {
  const m = /^(\d+)(?:\.(\d{1,4}))?$/.exec(shares)
  if (!m) return null
  return BigInt(m[1]) * SHARE_SCALE + BigInt((m[2] ?? '').padEnd(SHARE_DECIMALS, '0'))
}

function ticksToShares(ticks: bigint): string {
  const whole = ticks / SHARE_SCALE
  const frac = (ticks % SHARE_SCALE).toString().padStart(SHARE_DECIMALS, '0').replace(/0+$/, '')
  return frac ? `${whole}.${frac}` : whole.toString()
}

/**
 * 目标金额（美分）能买多少份：向下取整；整股或最多 4 位小数。买不起 1 份（或 0.0001 份）返回 null。
 */
export function sharesFor(targetCents: bigint, price: number, fractional: boolean): string | null {
  const p = priceToRational(price)
  if (!p || targetCents <= 0n) return null
  // shares = target / price = targetCents × den / (num × 100)
  if (!fractional) {
    const whole = (targetCents * p.den) / (p.num * 100n)
    return whole > 0n ? whole.toString() : null
  }
  const ticks = (targetCents * p.den * SHARE_SCALE) / (p.num * 100n)
  return ticks > 0n ? ticksToShares(ticks) : null
}

/** 份额 × 价格 → 美分（四舍五入到分） */
export function costCentsOf(shares: string, price: number): bigint | null {
  const t = shareTicks(shares)
  const p = priceToRational(price)
  if (t === null || !p) return null
  const numer = t * p.num * 100n
  const denom = SHARE_SCALE * p.den
  const q = numer / denom
  return (numer % denom) * 2n >= denom ? q + 1n : q
}

export const centsToUsd = (cents: bigint): Yuan => fenToYuan(cents < 0n ? -cents : cents)

/** 「总资金（美元）」输入 → 美分；空或非法返回 null（允许千分位逗号与 $ 前缀） */
export function parseCapital(raw: string): bigint | null {
  const s = raw.trim().replace(/^(US\$|USD|\$)\s*/i, '').replace(/,/g, '')
  const y = normalizeYuanInput(s)
  if (!y || y === '0.00') return null
  const [i, f] = y.split('.')
  return BigInt(i) * 100n + BigInt(f)
}

/** 某天的收盘价（只认这一天，不往前找） */
export function priceOn(series: PriceSeries | undefined, date: string): number | null {
  if (!series) return null
  let lo = 0
  let hi = series.dates.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const d = series.dates[mid]
    if (d === date) return series.adjClose[mid] ?? null
    if (d < date) lo = mid + 1
    else hi = mid - 1
  }
  return null
}

/**
 * 几条序列都有收盘价的日子里，不晚于 notAfter 的最后一天（默认 = 最新的共同收盘日）。
 * 美股按交易日、加密资产按自然日，取交集就自然对齐到美股交易日。
 */
export function latestCommonDate(series: readonly PriceSeries[], notAfter?: string): string | null {
  if (!series.length) return null
  const [first, ...rest] = series
  const sets = rest.map(s => new Set(s.dates))
  for (let i = first.dates.length - 1; i >= 0; i--) {
    const d = first.dates[i]
    if (notAfter && d > notAfter) continue
    if (sets.every(set => set.has(d))) return d
  }
  return null
}

export type AllocLine = { line: number; symbol: string | null; alloc: ImportAlloc | null }

export type AllocResult =
  | { state: 'ok'; price: number; shares: string; costCents: bigint; targetCents: bigint; fractional: boolean }
  /** 没写比例 / 金额 */
  | { state: 'no-alloc' }
  /** 写了比例但没填总资金 */
  | { state: 'no-capital' }
  /** 本站没有这只的价格，或建仓日没有收盘价 */
  | { state: 'no-price' }
  /** 金额不够买 1 股（或 0.0001 份） */
  | { state: 'too-small'; price: number; targetCents: bigint }

export type AllocPlan = {
  byLine: Map<number, AllocResult>
  /** 写了比例的合计（基点） */
  weightBps: number
  /** 写了美元金额的合计（美分） */
  amountCents: bigint
  /** 实际买入（成本合计，美分） */
  investedCents: bigint
  /** 总资金 − 实际买入；没填总资金为 null；可能为负（金额合计超过总资金） */
  leftoverCents: bigint | null
  /** 比例 + 金额 ÷ 总资金 超过 100% */
  overAllocated: boolean
  /** 有比例 / 金额的行数 */
  allocated: number
}

/**
 * 按建仓日收盘价算每行股数与成本。capitalCents 为 null 时只有写了美元金额的行能算。
 * 只算调用方给的行（通常是要添加的行）；没价格的行 state = no-price，金额留空。
 */
export function planAllocation(
  lines: readonly AllocLine[],
  opts: { capitalCents: bigint | null; date: string | null; prices: Readonly<Record<string, PriceSeries | undefined>> },
): AllocPlan {
  const byLine = new Map<number, AllocResult>()
  let weightBps = 0
  let amountCents = 0n
  let investedCents = 0n
  let allocated = 0
  for (const l of lines) {
    if (!l.alloc) {
      byLine.set(l.line, { state: 'no-alloc' })
      continue
    }
    allocated++
    let targetCents: bigint | null
    if (l.alloc.kind === 'weight') {
      weightBps += l.alloc.bps
      targetCents = opts.capitalCents === null ? null : (opts.capitalCents * BigInt(l.alloc.bps)) / 10000n
    } else {
      const [i, f] = l.alloc.usd.split('.')
      targetCents = BigInt(i) * 100n + BigInt(f)
      amountCents += targetCents
    }
    if (targetCents === null) {
      byLine.set(l.line, { state: 'no-capital' })
      continue
    }
    const price = l.symbol && opts.date ? priceOn(opts.prices[l.symbol], opts.date) : null
    if (price === null || !l.symbol) {
      byLine.set(l.line, { state: 'no-price' })
      continue
    }
    const fractional = isFractionalSymbol(l.symbol)
    const shares = sharesFor(targetCents, price, fractional)
    const costCents = shares ? costCentsOf(shares, price) : null
    if (!shares || costCents === null) {
      byLine.set(l.line, { state: 'too-small', price, targetCents })
      continue
    }
    investedCents += costCents
    byLine.set(l.line, { state: 'ok', price, shares, costCents, targetCents, fractional })
  }
  const capital = opts.capitalCents
  const leftoverCents = capital === null ? null : capital - investedCents
  // 超配：比例 + 金额 / 总资金 > 100%（用整数比较：bps × capital + amount × 10000 > 10000 × capital）
  const overAllocated =
    capital === null ? weightBps > 10000 : BigInt(weightBps) * capital + amountCents * 10000n > 10000n * capital
  return { byLine, weightBps, amountCents, investedCents, leftoverCents, overAllocated, allocated }
}

/** 美分 → $12,345.67（负数带 −） */
export function usdText(cents: bigint): string {
  const [i, f] = centsToUsd(cents).split('.')
  return `${cents < 0n ? '−' : ''}$${i.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${f}`
}
