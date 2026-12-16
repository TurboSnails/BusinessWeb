import type { OwnerMarks } from './ownerMarks'
import type { HoldingRow } from './tracking'

// 公开组合按整股持有。先把每笔金额换算成美分，再相加，避免浮点误差造成负零或分位差异。
export type Profit = { amount: number; rate: number }
export type ProfitRow = HoldingRow & { daily: Profit | null; cumulative: Profit | null }

function change(current: number, base: number): Profit | null {
  if (!Number.isFinite(current) || !Number.isFinite(base) || base <= 0) return null
  return { amount: (current - base) / 100, rate: (current - base) / base }
}

export function withProfit(row: HoldingRow, marks?: OwnerMarks): ProfitRow {
  const empty = { ...row, daily: null, cumulative: null }
  if (!marks?.hasMark || row.value == null) return empty
  if (row.cash) {
    const flat = { amount: 0, rate: 0 }
    return { ...row, daily: flat, cumulative: flat }
  }
  if (!row.code || !row.sharesText || row.price === null || row.costPrice === null) return empty
  const shares = Number(row.sharesText)
  const current = Math.round(row.value * 100)
  const previous = marks.dayBase?.[row.code]
  return {
    ...row,
    daily: previous && Number.isFinite(previous) ? change(current, Math.round(previous * shares * 100)) : null,
    cumulative: change(current, Math.round(row.costPrice * shares * 100)),
  }
}

/** 汇总时使用组合期初市值（含现金）做分母。缺失价格不计为零盈亏。 */
export function sumProfit(rows: ProfitRow[], key: 'daily' | 'cumulative'): Profit | null {
  let current = 0
  let gain = 0
  for (const row of rows) {
    const profit = row[key]
    if (!profit || row.value === null) return null
    current += Math.round(row.value * 100)
    gain += Math.round(profit.amount * 100)
  }
  return change(current, current - gain)
}
