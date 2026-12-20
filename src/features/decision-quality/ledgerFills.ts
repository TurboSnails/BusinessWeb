import { localDay } from '../../utils/date'
import { sameCandidate } from '../candidates/identity'
import { COOLING_DAYS, daysBetween } from '../candidates/cooling'
import type { DecisionAction } from '../candidates/validation'
import { linkMatchesSymbol, sameDecisionAt } from '../return-attribution/decisionLink'
import { kindLabels, type Entry } from '../return-attribution/types'

export const UNLINKED_HINT = '账本里还没有关联成交（若已成交，可在收益账本编辑那笔流水关联）'

export type LedgerFill = { date: string; kind: 'buy' | 'sell'; shares: string }

type FillSource = Pick<Entry, 'date' | 'kind' | 'shares' | 'decision' | 'symbol'>
type DecisionSubject = { market: string; code: string; decision: { at: string; action?: DecisionAction } }

/** 账本成交对上这条判断：同一证券（跨美股分组、港股补零）、决策时间同一毫秒，且关联代码与流水证券一致。 */
export function fillsForDecision(entries: readonly FillSource[], subject: DecisionSubject): LedgerFill[] {
  const fills: LedgerFill[] = []
  for (const entry of entries) {
    if ((entry.kind !== 'buy' && entry.kind !== 'sell') || !entry.decision || !entry.shares || !entry.symbol) continue
    if (!linkMatchesSymbol(entry.decision, entry.symbol)) continue
    if (!sameCandidate(entry.decision, subject) || !sameDecisionAt(entry.decision.at, subject.decision.at)) continue
    fills.push({ date: entry.date, kind: entry.kind, shares: entry.shares })
  }
  return fills
}

export function formatLedgerFills(fills: readonly LedgerFill[]): string {
  const parts = fills.map(fill => `${fill.date} ${kindLabels[fill.kind]} ${fill.shares} 份`)
  return `账本成交 ${fills.length} 笔：${parts.join(' · ')}`
}

/** 记录日本地日历已满冷静期（第 COOLING_DAYS 天起）。 */
export function coolingElapsed(at: string, today: string, days = COOLING_DAYS): boolean {
  const time = Date.parse(at)
  if (Number.isNaN(time)) return false
  return daysBetween(localDay(new Date(time)), today) >= days
}

export function shouldHintUnlinked(action: DecisionAction, at: string, today: string, fillCount: number): boolean {
  return (action === 'plan-buy' || action === 'buy') && fillCount === 0 && coolingElapsed(at, today)
}
