// 会因同一件事一起跌的题材合并看（decisionLines.ts 的题材线：到 40% 就不再加，不强制卖）。
// 分组依据：站内研究认为芯片和云靠的是同一轮 AI 投入（2026-12-24 定），不是按相关系数算出来的。
import { THEME_STOP_PCT } from '../plan/decisionLines'
import { OWNER_LINES } from './ownerPortfolio'

const COMOVE_GROUPS = [{ label: 'AI 芯片和 AI 云', themes: ['AI趋势·芯片', 'AI趋势·云'] }] as const

export type Comove = { label: string; total: number; limit: number }

/** 各组合计（%）；parts 的 share 也是百分数。组里少于两个题材有持仓时没有「合并」可言，不列 */
export function comoveTotals(parts: readonly { theme: string; share: number }[]): Comove[] {
  return COMOVE_GROUPS.flatMap(({ label, themes }) => {
    const own = parts.filter(p => (themes as readonly string[]).includes(p.theme) && p.share > 0)
    if (new Set(own.map(p => p.theme)).size < 2) return []
    return [{ label, total: Number(own.reduce((sum, p) => sum + p.share, 0).toFixed(2)), limit: THEME_STOP_PCT }]
  })
}

/** 合并后超过题材线的那一组；没有超过返回 null */
export function comoveOver(seats: readonly { label: string; codes: string[]; actual: number }[]): Comove | null {
  const parts = seats.flatMap(({ codes, actual }) => {
    const line = OWNER_LINES.find(l => codes.includes(l.code))
    return line ? [{ theme: line.theme, share: actual }] : []
  })
  return comoveTotals(parts).find(g => g.total > g.limit) ?? null
}
