import type { Subject } from './types'

export const METRICS = {
  revenueGrowth: '营收同比', profitGrowth: '净利润同比', margin: '净利率',
  revenue: '营收', profit: '净利润', ocf: '经营现金流', fcf: '自由现金流 FCFF',
  eps: '每股收益 EPS', reportedRevenue: '营收',
} as const
export type Metric = keyof typeof METRICS
export const WINDOWS = { annual: '年报', ttm: '滚动十二个月', event: '财报披露' } as const
export type WindowKind = keyof typeof WINDOWS
export const OPS = { ge: '≥', gt: '>', le: '≤', lt: '<' } as const

// annual 按财年标签 YYYY，ttm 按期末 YYYY-MM-DD。event 按 FYyyyyQn 或精确期末。
export type Target = {
  subject: Subject
  createdAt: string
  window: WindowKind
  period: string
  metric: Metric
  op: keyof typeof OPS
  threshold: number
  unit: string
}
export type Fact = {
  window: WindowKind
  period: string
  end: string | null
  disclosed: string | null
  asOf: string
  metric: Metric
  value: number
  unit: string // 比率 % (10 = 10%)，总金额 亿USD 等，EPS USD 等
  source: string
  note: string
}
export type ReportSource = { facts: Fact[]; warning?: string }
export const isPercent = (m:Metric) => m === 'margin' || m === 'revenueGrowth' || m === 'profitGrowth'
export function metricsFor(w:WindowKind): Metric[] {
  if (w === 'event') return ['eps','reportedRevenue']
  const common: Metric[] = ['margin','revenue','profit','ocf','fcf']
  return w === 'annual' ? ['revenueGrowth','profitGrowth',...common] : common
}
