// 候选池「冷静期」与交易前检查单（docs/TODO-投资工具优化.md 6.4 遗留，2026-12-02 定：3 天、默认开启、可跳过）。
// 纯函数，「现在」一律可注入；日期按本地日历日算（记「准备买入」那天是第 0 天，第 3 天起可以记「买入」）。
// 只是让冲动先放一放，不是买卖指令：冷静期满了也不代表应该买。
import { localDay } from '../../utils/date'
import { COOLING_DAYS } from '../plan/decisionLines'
import { PRE_TRADE_CHECKS, type DecisionRecord, type PreTradeCheckId } from './validation'

export { COOLING_DAYS }
/** 本机偏好：存 'off' 表示关闭冷静期；没有这个键（默认）即开启 */
export const COOLING_PREF_KEY = 'rn-candidates-cooling'
/** 跳过理由至少写几个字 */
export const MIN_SKIP_REASON = 2

export type CoolingStatus =
  | { state: 'none' }
  | { state: 'cooling'; since: string; readyOn: string; daysLeft: number }
  | { state: 'ready'; since: string; readyOn: string }

const DAY_MS = 86_400_000
const utcDay = (day: string): number => Date.parse(`${day}T00:00:00Z`)
export const addLocalDays = (day: string, days: number): string => new Date(utcDay(day) + days * DAY_MS).toISOString().slice(0, 10)
/** b − a 的日历天数（YYYY-MM-DD） */
export const daysBetween = (a: string, b: string): number => Math.round((utcDay(b) - utcDay(a)) / DAY_MS)

/**
 * 当前这一轮「准备买入」的起点：记录末尾连续的「准备买入」里最早的一条。
 * 更新「准备买入」不重新计时；之后记了别的动作（买入、暂缓、观察……）这一轮就结束。
 */
export function coolingStart(records: readonly DecisionRecord[] | undefined): DecisionRecord | undefined {
  let start: DecisionRecord | undefined
  for (let i = (records?.length ?? 0) - 1; i >= 0; i--) {
    if (records![i].action !== 'plan-buy') break
    start = records![i]
  }
  return start
}

export function coolingStatus(records: readonly DecisionRecord[] | undefined, now: Date = new Date(), days = COOLING_DAYS): CoolingStatus {
  const start = coolingStart(records)
  const at = start ? new Date(start.at) : null
  if (!at || Number.isNaN(at.getTime())) return { state: 'none' }
  const since = localDay(at)
  const readyOn = addLocalDays(since, days)
  const daysLeft = daysBetween(localDay(now), readyOn)
  return daysLeft > 0 ? { state: 'cooling', since, readyOn, daysLeft } : { state: 'ready', since, readyOn }
}

/** 记「买入」前的关口：冷静期关闭或已满时直接放行；否则（没先记准备买入 / 冷静期未满）要写跳过理由 */
export type BuyGate =
  | { needsSkip: false; status: CoolingStatus }
  | { needsSkip: true; status: CoolingStatus; reason: 'no-plan' | 'cooling' }
export function buyGate(records: readonly DecisionRecord[] | undefined, { enabled, now = new Date() }: { enabled: boolean; now?: Date }): BuyGate {
  const status = coolingStatus(records, now)
  if (!enabled || status.state === 'ready') return { needsSkip: false, status }
  return { needsSkip: true, status, reason: status.state === 'cooling' ? 'cooling' : 'no-plan' }
}

/** 跳过理由的问题；可以接受时返回 null */
export function skipReasonProblem(text: string): string | null {
  const t = text.trim()
  if (t.length < MIN_SKIP_REASON) return `跳过冷静期要写一句理由（至少 ${MIN_SKIP_REASON} 个字）`
  return null
}

/** 「冷静期：还剩 2 天（2026-12-05 起可执行）」；不在冷静期时返回空串 */
export function coolingText(status: CoolingStatus): string {
  if (status.state === 'cooling') return `冷静期：还剩 ${status.daysLeft} 天（${status.readyOn} 起可执行）`
  if (status.state === 'ready') return `冷静期已满（${status.readyOn} 起可执行）`
  return ''
}

/** 检查单勾选情况：已确认几项、哪些没确认 */
export function checklistSummary(ids: readonly PreTradeCheckId[] | undefined): { done: number; total: number; missing: string[] } {
  const set = new Set(ids ?? [])
  return { done: PRE_TRADE_CHECKS.filter(c => set.has(c.id)).length, total: PRE_TRADE_CHECKS.length, missing: PRE_TRADE_CHECKS.filter(c => !set.has(c.id)).map(c => c.text) }
}

// ── 本机偏好（只在这台设备上生效，不进云端快照）──
export function loadCoolingEnabled(): boolean {
  try { return localStorage.getItem(COOLING_PREF_KEY) !== 'off' } catch { return true }
}
export function saveCoolingEnabled(enabled: boolean): boolean {
  try {
    if (enabled) localStorage.removeItem(COOLING_PREF_KEY)
    else localStorage.setItem(COOLING_PREF_KEY, 'off')
    return true
  } catch { return false }
}
