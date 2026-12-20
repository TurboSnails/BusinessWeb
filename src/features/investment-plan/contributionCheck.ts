// 定投预算与实际到账对照：只读计划里的定投备忘和收益账本的入金 / 出金，按自然月汇总，不写任何东西。
// 分红、换汇、卖出回款不算外部投入；没有账本时只列预计，实到显示「待补」，不当成零。
import { addMonths } from './schedule'
import type { Contribution, Day } from './types'
import type { Entry } from '../return-attribution/types'

export type MonthCheck = {
  month: string
  /** 计划里这个月应投的预算合计（元，两位小数精度用分计算） */
  expectedFen: bigint
  /** 账本里这个月的入金合计（人民币分）；null = 没有账本 */
  depositFen: bigint | null
  withdrawFen: bigint | null
}

const toFen = (amount: string): bigint => {
  const [i, f = ''] = amount.trim().split('.')
  const sign = i.startsWith('-') ? -1n : 1n
  return sign * (BigInt(i.replace('-', '') || '0') * 100n + BigInt((f + '00').slice(0, 2)))
}

/** 原币金额 × 汇率 → 人民币分，四舍五入到分 */
export function entryCnyFen(entry: Pick<Entry, 'amount' | 'rate'>): bigint {
  const amount = Number(entry.amount)
  const rate = Number(entry.rate || '1')
  if (!Number.isFinite(amount) || !Number.isFinite(rate)) return 0n
  return BigInt(Math.round(amount * rate * 100))
}

/** 最近 months 个自然月（含本月），从旧到新 */
export function recentMonths(today: Day, months: number): string[] {
  const out: string[] = []
  for (let k = months - 1; k >= 0; k--) out.push(addMonths(today.slice(0, 8) + '01', -k).slice(0, 7))
  return out
}

export function expectedInMonth(c: Contribution, month: string): bigint {
  if (!c.enabled) return 0n
  let total = 0n
  for (let k = 0; k < 2000; k++) {
    const day = addMonths(c.anchor, k * c.intervalMonths)
    const m = day.slice(0, 7)
    if (m > month) break
    if (m === month) total += toFen(c.amount.amount)
  }
  return total
}

export function contributionCheck(
  contributions: readonly Contribution[],
  entries: readonly Entry[] | null,
  today: Day,
  months = 6,
): MonthCheck[] {
  return recentMonths(today, months).map(month => {
    const expectedFen = contributions.reduce((sum, c) => sum + expectedInMonth(c, month), 0n)
    if (!entries) return { month, expectedFen, depositFen: null, withdrawFen: null }
    const inMonth = entries.filter(e => e.date.slice(0, 7) === month)
    const sum = (kind: Entry['kind']) => inMonth.filter(e => e.kind === kind).reduce((s, e) => s + entryCnyFen(e), 0n)
    return { month, expectedFen, depositFen: sum('deposit'), withdrawFen: sum('withdraw') }
  })
}
