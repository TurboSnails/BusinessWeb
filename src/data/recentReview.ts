// 12 月已经按最新财报逐家看过、但结论不在 coverage202612/holdings 里的四十来家：
// 「首次深度研究」（research/coverage-2026-12-17）和「A 股估值复核」（research/cn-valuation-2026-12-17、-12-23）。
// 它们自己有三档价，公司页、搜索、机会雷达要用这三档，不能再写「没仔细看过、电脑粗算」。
import type { Company } from './companies'
import { isPausedScenarioChange } from './scenarioPrice'

export interface RecentReview { date: string; low: number; base: number; gate: number }

const REPORT = /^research\/(?:coverage|cn-valuation)-(2026-12-\d{2})\//

export function recentReviewOf(c: Pick<Company, 'researchReport' | 'scenarios' | 'marketRefresh'>): RecentReview | undefined {
  const date = REPORT.exec(c.researchReport ?? '')?.[1]
  const [low, base] = [c.scenarios?.[0], c.scenarios?.[1]]
  if (!date || !low || !base || isPausedScenarioChange(low.change) || isPausedScenarioChange(base.change)) return undefined
  const currency = c.marketRefresh?.currency
  const value = (p: typeof low.price) => p.status === 'ok' && p.value != null && p.value > 0 && (!currency || !p.currency || p.currency === currency) ? p.value : undefined
  const a = value(low.price), b = value(base.price)
  return a && b && a < b ? { date, low: a, base: b, gate: (b + 2 * a) / 3 } : undefined
}
