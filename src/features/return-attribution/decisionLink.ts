import { localDay } from '../../utils/date'
import { sameCandidate } from '../candidates/identity'
import { DECISION_ACTIONS, type DecisionAction } from '../candidates/validation'
import type { ReadResult } from '../research-review/myReview'
import { isDecisionLink } from './storage'
import type { DecisionLink, Kind } from './types'

const BUY_ACTIONS = new Set<DecisionAction>(['plan-buy', 'buy'])
const SELL_ACTIONS = new Set<DecisionAction>(['sell', 'adjust'])
const MAX_OPTIONS = 30

/** 用关联自己的 market 规范证券代码，不按账本币种推断市场。 */
export function linkMatchesSymbol(link: { market: string; code: string }, symbol: string): boolean {
  return sameCandidate(link, { market: link.market, code: symbol })
}

/** 决策时间按毫秒比较，兼容 +08:00 与 Z 两种写法。 */
export function sameDecisionAt(a: string, b: string): boolean {
  const left = Date.parse(a)
  const right = Date.parse(b)
  return !Number.isNaN(left) && left === right
}

export function sameDecisionLink(a: DecisionLink, b: DecisionLink): boolean {
  return sameCandidate(a, b) && sameDecisionAt(a.at, b.at)
}

export function decisionLinkKey(link: DecisionLink): string {
  return JSON.stringify({ market: link.market, code: link.code, at: link.at })
}

export function parseDecisionLinkKey(key: string): DecisionLink | null {
  try {
    const value = JSON.parse(key) as unknown
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null
    const { market, code, at } = value as Record<string, unknown>
    if (typeof market !== 'string' || typeof code !== 'string' || typeof at !== 'string') return null
    return { market: market as DecisionLink['market'], code, at }
  } catch {
    return null
  }
}

export type DecisionOption = { key: string; label: string; link: DecisionLink; action: DecisionAction }

export function decisionOptionLabel(item: { market: string; code: string }, decision: { at: string; action: DecisionAction; why: string }): string {
  const day = localDay(new Date(decision.at))
  const why = decision.why.length > 20 ? decision.why.slice(0, 20) + '…' : decision.why
  return `${day} ${DECISION_ACTIONS[decision.action]} · ${item.market.toUpperCase()} ${item.code} · ${why}`
}

function allowedActions(kind: Kind): Set<DecisionAction> | null {
  if (kind === 'buy') return BUY_ACTIONS
  if (kind === 'sell') return SELL_ACTIONS
  return null
}

function findKeepOption(
  items: readonly { market: DecisionLink['market']; code: string; decisions?: { at: string; action: DecisionAction; why: string }[] }[],
  keep: DecisionLink,
): DecisionOption | undefined {
  for (const item of items) {
    for (const decision of item.decisions ?? []) {
      const link = { market: item.market, code: item.code, at: decision.at }
      if (!sameDecisionLink(link, keep) || !isDecisionLink(link)) continue
      return { key: decisionLinkKey(link), label: decisionOptionLabel(item, decision), link, action: decision.action }
    }
  }
  return undefined
}

/** 候选池决策下拉：同证券优先，其余按时间倒序。先排序再截到 30；已关联那条无论排第几都保留完整理由。 */
export function listDecisionOptions(
  result: ReadResult,
  kind: Kind,
  symbol: string,
  keep?: DecisionLink,
): { empty: boolean; options: DecisionOption[] } {
  const allowed = allowedActions(kind)
  if (!allowed) return { empty: false, options: [] }
  const items = result.status === 'ok' ? result.items : []
  const empty = result.status === 'empty' || (result.status === 'ok' && items.every(item => !item.decisions?.length))
  const collected: DecisionOption[] = []
  for (const item of items) {
    for (const decision of item.decisions ?? []) {
      if (!allowed.has(decision.action)) continue
      const link = { market: item.market, code: item.code, at: decision.at }
      if (!isDecisionLink(link)) continue
      if (collected.some(option => sameDecisionLink(option.link, link))) continue
      collected.push({ key: decisionLinkKey(link), label: decisionOptionLabel(item, decision), link, action: decision.action })
    }
  }
  const code = symbol.trim()
  collected.sort((a, b) => {
    const aSame = code ? Number(linkMatchesSymbol(a.link, code)) : 0
    const bSame = code ? Number(linkMatchesSymbol(b.link, code)) : 0
    if (aSame !== bSame) return bSame - aSame
    return Date.parse(b.link.at) - Date.parse(a.link.at)
  })
  const options = collected.slice(0, MAX_OPTIONS)
  if (keep) {
    const kept = collected.find(option => sameDecisionLink(option.link, keep)) ?? findKeepOption(items, keep)
    if (kept && !options.some(option => sameDecisionLink(option.link, kept.link))) options.push(kept)
  }
  return { empty, options }
}
