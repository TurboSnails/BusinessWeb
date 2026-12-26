import type { LimitUpConcept, LimitUpStock } from '../../types'

export type LadderStock = LimitUpStock & { concepts: string[] }
export type LadderTier = { boards: number; spanDays: number | null; stocks: LadderStock[] }

/**
 * first 第一天涨停；run 连着涨停（N 等于 M）；gap 中间有天没涨停（N 大于 M）；
 * unknown 只给了 M、没给 N：看不出连没连，不能说「连着」
 */
export type StreakKind = 'first' | 'run' | 'gap' | 'unknown'
export function streakKind({ boards, spanDays }: { boards: number; spanDays: number | null }): StreakKind {
  if (boards <= 1) return 'first'
  if (spanDays === null || spanDays < boards) return 'unknown'
  return spanDays === boards ? 'run' : 'gap'
}
export function streakLabel(s: { boards: number; spanDays: number | null }): string {
  const kind = streakKind(s)
  if (kind === 'first') return '第一天涨停'
  if (kind === 'run') return `连着涨停 ${s.boards} 天`
  if (kind === 'gap') return `${s.spanDays} 天里涨停 ${s.boards} 次`
  return `涨停 ${s.boards} 次（没给天数）`
}

/** 非「只看涨停」模式下用涨幅兜底识别涨停；ST 的 5% 涨停可能漏判，只看涨停模式则全部计入 */
const NEAR_LIMIT_PCT = 9.5

/** 把各概念下的个股去重（一只股票可属多个概念），按涨停次数从多到少分层（同次数时没断的在前），层内按涨停时间早到晚 */
export function buildLadder(concepts: LimitUpConcept[], onlyLimitUp: boolean): LadderTier[] {
  const byCode = new Map<string, LadderStock>()
  for (const concept of concepts) {
    for (const stock of concept.stocks) {
      if (!onlyLimitUp && stock.boards <= 0 && stock.changePercent < NEAR_LIMIT_PCT) continue
      const seen = byCode.get(stock.code)
      if (seen) { if (!seen.concepts.includes(concept.name)) seen.concepts.push(concept.name) }
      else byCode.set(stock.code, { ...stock, concepts: [concept.name] })
    }
  }
  const tiers = new Map<string, LadderTier>()
  for (const stock of byCode.values()) {
    const boards = Math.max(1, stock.boards)
    const kind = streakKind({ boards, spanDays: stock.spanDays })
    const spanDays = kind === 'first' ? 1 : kind === 'unknown' ? null : stock.spanDays
    const key = `${boards}-${spanDays}`
    const tier = tiers.get(key) ?? { boards, spanDays, stocks: [] }
    tier.stocks.push(stock)
    tiers.set(key, tier)
  }
  return [...tiers.values()]
    .sort((a, b) => b.boards - a.boards || (a.spanDays ?? Infinity) - (b.spanDays ?? Infinity))
    .map(tier => ({ ...tier, stocks: tier.stocks.sort((a, b) => (a.limitUpTime || '99').localeCompare(b.limitUpTime || '99')) }))
}

export const ladderCopyText = (tiers: LadderTier[]): string =>
  tiers.map(t => `${streakLabel(t)}：${t.stocks.map(s => `${s.name}(${s.code})`).join('、')}`).join('\n')
