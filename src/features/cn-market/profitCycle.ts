import type { Point } from '../us-market/model'

export type ProfitPhase = '盈利扩张' | '修复早期' | '盈利见顶' | '盈利下行'

export interface ProfitCycleReading {
  /** 统计月（YYYY-MM）：PPI 与沪深300 盈利同比都在这个月有读数 */
  month: string
  ppiChange6: number
  epsYoy: number
  phase: ProfitPhase
  /** L-150 规则：PPI 同比 6 个月变化 < 0 且盈利同比 < 0 */
  downturn: boolean
}

/**
 * 盈利周期四个阶段：PPI 方向（同比 6 个月变化）× 沪深300 每股盈利同比，取两项同一个月都有的最新月份。
 * 「盈利下行」与 L-150 回测的半仓条件相同（只描述，回测不通过）。
 */
export function profitCycle(ppiChange6: Point[], epsYoy: Point[]): ProfitCycleReading | undefined {
  const eps = new Map(epsYoy.map(([d, v]) => [d.slice(0, 7), v]))
  for (let i = ppiChange6.length - 1; i >= 0; i--) {
    const [date, ppi] = ppiChange6[i]
    const month = date.slice(0, 7)
    const e = eps.get(month)
    if (e === undefined || !Number.isFinite(e) || !Number.isFinite(ppi)) continue
    const rising = ppi >= 0, growing = e >= 0
    const phase: ProfitPhase = rising ? (growing ? '盈利扩张' : '修复早期') : (growing ? '盈利见顶' : '盈利下行')
    return { month, ppiChange6: ppi, epsYoy: e, phase, downturn: phase === '盈利下行' }
  }
  return undefined
}
