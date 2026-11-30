// 原币持仓换算与盈亏：金额一律十进制定点（bigint 分），禁止浮点乘除。
import { fenToYuan, isYuan, yuanToFen, MAX_YUAN_FEN, type Yuan } from './money'
import type { Holding, HoldingFx, Instant, Mark, Day } from './types'

const DIGITS = /^[0-9]+$/
/** 与 validation.SHARES_RE / RATE_RE 同口径，避免与 validation 循环依赖 */
const SHARES_RE = /^(0|[1-9]\d{0,11})(\.\d{1,4})?$/
const RATE_RE = /^(0|[1-9]\d{0,3})(\.\d{1,8})?$/

/** 原币金额 × 汇率（1 原币 = rate 元）→ 人民币，half-up 到分。 */
export function multiplyYuanByRate(amount: string, rate: string): Yuan | null {
  if (!isYuan(amount)) return null
  if (typeof rate !== 'string' || !RATE_RE.test(rate) || !/[1-9]/.test(rate)) return null
  const amountFen = yuanToFen(amount)
  if (amountFen === null) return null
  const [intPart, frac = ''] = rate.split('.')
  if (!DIGITS.test(intPart) || (frac !== '' && !DIGITS.test(frac))) return null
  const numer = BigInt(intPart + frac)
  const denom = 10n ** BigInt(frac.length)
  const product = amountFen * numer
  const q = product / denom
  const rem = product % denom
  const fen = rem * 2n >= denom ? q + 1n : q
  if (fen < 0n || fen > MAX_YUAN_FEN) return null
  return fenToYuan(fen)
}

/** 汇率表浮点 cny → 最多 8 位小数的十进制串（去尾零，保留至少一位小数以便过 RATE_RE）。 */
export function formatFxRate(cny: number): string | null {
  if (!Number.isFinite(cny) || cny <= 0) return null
  const rounded = Number(cny.toPrecision(8))
  if (!Number.isFinite(rounded) || rounded <= 0) return null
  let s = rounded.toFixed(8).replace(/(\.\d*?[1-9])0+$/, '$1').replace(/\.0+$/, '.0')
  if (!s.includes('.')) s = `${s}.0`
  if (!RATE_RE.test(s) || !/[1-9]/.test(s)) return null
  return s
}

export function holdingFxFromRate(rate: string, asOf: Day, source: HoldingFx['source']): HoldingFx | null {
  if (!RATE_RE.test(rate) || !/[1-9]/.test(rate)) return null
  return { rate, asOf, source }
}

/**
 * 用原币市值与汇率生成人民币 mark。
 * CNY：amount 即人民币；外币：mark = amount × fx.rate。
 */
export function markFromHolding(
  holding: Holding,
  asOf: Day,
  verifiedAt: Instant,
): { ok: true; mark: Mark } | { ok: false; reason: string } {
  if (holding.amount === null) {
    return { ok: true, mark: { value: null, asOf: null, source: 'manual', verifiedAt: null } }
  }
  if (holding.currency === 'CNY') {
    if (holding.fx !== null) return { ok: false, reason: 'cny-with-fx' }
    return {
      ok: true,
      mark: { value: { currency: 'CNY', amount: holding.amount }, asOf, source: 'manual', verifiedAt },
    }
  }
  if (!holding.fx) return { ok: false, reason: 'missing-fx' }
  const cny = multiplyYuanByRate(holding.amount, holding.fx.rate)
  if (!cny) return { ok: false, reason: 'fx-overflow' }
  return {
    ok: true,
    mark: { value: { currency: 'CNY', amount: cny }, asOf, source: 'manual', verifiedAt },
  }
}

/** 成本折人民币；缺汇率则 null */
export function costInCny(holding: Holding): Yuan | null {
  if (holding.cost === null) return null
  if (holding.currency === 'CNY') return holding.cost
  if (!holding.fx) return null
  return multiplyYuanByRate(holding.cost, holding.fx.rate)
}

/**
 * 按「当前折算汇率」把原币盈亏换成人民币分（可负）。
 * 注意：成本与市值共用 holding.fx，这不是真实人民币盈亏（漏了汇兑损益）。
 * UI 只能标「按当前汇率折算」，不能叫「人民币盈亏」。
 */
export function pnlCnyFen(mark: Mark, holding: Holding | null): bigint | null {
  if (!holding || !mark.value || holding.cost === null) return null
  const cost = costInCny(holding)
  if (!cost) return null
  const mf = yuanToFen(mark.value.amount)
  const cf = yuanToFen(cost)
  if (mf === null || cf === null) return null
  return mf - cf
}

/** 原币盈亏（分，可负） */
export function pnlOriginalFen(holding: Holding | null): bigint | null {
  if (!holding || holding.amount === null || holding.cost === null) return null
  const af = yuanToFen(holding.amount)
  const cf = yuanToFen(holding.cost)
  if (af === null || cf === null) return null
  return af - cf
}

/** 总价 / 份额 → 最多 4 位小数的单价串 */
export function perSharePrice(total: Yuan, shares: string): string | null {
  if (!isYuan(total) || !SHARES_RE.test(shares) || !/[1-9]/.test(shares)) return null
  const fen = yuanToFen(total)
  if (fen === null) return null
  const [sInt, sFrac = ''] = shares.split('.')
  const sNumer = BigInt(sInt + sFrac)
  const sDenom = 10n ** BigInt(sFrac.length)
  if (sNumer <= 0n) return null
  const scale = 10000n
  const numer = fen * scale * sDenom
  const denom = 100n * sNumer
  const q = numer / denom
  const rem = numer % denom
  const ticks = rem * 2n >= denom ? q + 1n : q
  const whole = ticks / scale
  const frac = (ticks % scale).toString().padStart(4, '0').replace(/0+$/, '')
  return frac ? `${whole.toString()}.${frac}` : whole.toString()
}

export type HoldingPnlView = {
  currency: Holding['currency'] | null
  amount: Yuan | null
  cost: Yuan | null
  pnlOriginalFen: bigint | null
  pnlCnyFen: bigint | null
  shares: string | null
  avgCost: string | null
  lastPrice: string | null
}

export function selectHoldingPnl(mark: Mark, holding: Holding | null): HoldingPnlView {
  return {
    currency: holding?.currency ?? null,
    amount: holding?.amount ?? null,
    cost: holding?.cost ?? null,
    pnlOriginalFen: pnlOriginalFen(holding),
    pnlCnyFen: pnlCnyFen(mark, holding),
    shares: holding?.shares ?? null,
    avgCost: holding?.cost && holding.shares ? perSharePrice(holding.cost, holding.shares) : null,
    lastPrice: holding?.amount && holding.shares ? perSharePrice(holding.amount, holding.shares) : null,
  }
}
