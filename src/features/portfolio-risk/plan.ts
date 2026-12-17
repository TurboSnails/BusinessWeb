import { cnCode } from './cnCode'
import { isCalendarDate as validDate } from '../../utils/datasetEnvelope'
import { yuanToFen } from '../investment-plan/money'
import { parseSecurityCode } from '../investment-plan/researchImport'
import { isCashRow } from '../investment-plan/tracking'
import type { ResearchPosition, Venue } from '../investment-plan/types'
import type { Currency } from '../return-attribution/types'
import type { Holding, Portfolio } from './types'

const MARKET_CCY: Record<Venue, Currency> = { cn: 'CNY', hk: 'HKD', us: 'USD' }
const UNKNOWN_SYMBOL = '未识别'
const UNKNOWN_CCY: Currency = 'CNY'

/** 实际 instrument → 交易币种与规范代码；缺 instrument / 币种冲突 / 代码不合规则未知。不猜 candidateRef 或名称。 */
function identityOf(row: ResearchPosition): { symbol: string; currency: Currency } {
  const inst = row.instrument
  if (!inst) return { symbol: UNKNOWN_SYMBOL, currency: UNKNOWN_CCY }
  const currency = MARKET_CCY[inst.market]
  if (row.holding && row.holding.currency !== currency) {
    return { symbol: UNKNOWN_SYMBOL, currency: UNKNOWN_CCY }
  }
  const parsed = parseSecurityCode(inst.code)
  if (!parsed || parsed.venue !== inst.market || (inst.market === 'cn' && cnCode(inst.code) !== parsed.code)) {
    return { symbol: UNKNOWN_SYMBOL, currency: UNKNOWN_CCY }
  }
  return { symbol: parsed.code, currency }
}

/**
 * 本机研究持仓 → 组合底层风险用的 Portfolio（人民币分，不换汇）。
 * 拒绝缺值 / 负值 / 无日期 / 未来 / 正持仓日期不一致 / 无正金额；明确 0 可跳过。
 */
export function planSource(
  rows: readonly ResearchPosition[],
  today: string,
): { portfolio?: Portfolio; reason?: string } {
  let cash = 0n
  const map = new Map<string, Holding>()
  let asOf: string | null = null

  for (const row of rows) {
    const label = row.label.trim() || row.id
    const money = row.mark.value
    if (!money) {
      return { reason: `「${label}」还没填人民币市值，请到本机计划补齐后再看风险` }
    }
    if (money.amount.trimStart().startsWith('-')) {
      return { reason: `「${label}」市值为负，请到本机计划改正后再看风险` }
    }
    const fen = yuanToFen(money.amount)
    if (fen === null) {
      return { reason: `「${label}」人民币市值格式不对，请到本机计划改正后再看风险` }
    }
    if (fen < 0n) {
      return { reason: `「${label}」市值为负，请到本机计划改正后再看风险` }
    }
    // 明确 0 可跳过（不要求估值日）
    if (fen === 0n) continue

    const day = row.mark.asOf
    if (!day || !validDate(day)) {
      return { reason: `「${label}」还没填估值日，请到本机计划补齐后再看风险` }
    }
    if (day > today) {
      return { reason: `「${label}」估值日晚于今天，请到本机计划改正后再看风险` }
    }
    if (asOf === null) asOf = day
    else if (asOf !== day) {
      return { reason: `研究持仓估值日不一致（${asOf} 与 ${day}），请到本机计划统一后再看风险` }
    }

    if (isCashRow(row)) {
      cash += fen
      continue
    }

    const { symbol, currency } = identityOf(row)
    const key = `${symbol}\u0000${currency}`
    const prev = map.get(key)
    if (prev) prev.value += fen
    else map.set(key, { symbol, currency, value: fen })
  }

  if (asOf === null) {
    return { reason: '研究持仓没有正金额，请到本机计划填写市值后再看风险' }
  }

  const holdings = [...map.values()]
  const total = cash + holdings.reduce((t, h) => t + h.value, 0n)
  return { portfolio: { asOf, total, cash, holdings } }
}
