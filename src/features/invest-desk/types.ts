export type Market = 'us' | 'qqq' | 'cn' | 'hk'
export type Dimension = 'valuation' | 'macro' | 'liquidity' | 'earnings' | 'trend' | 'themes'
export type Point = [string, number]
export interface Metric {
  label: string
  unit: string
  points: Point[]
  source: string
  url?: string
  frequency: '日' | '周' | '月' | '季' | '年'
  note: string
  releasedAt?: string
}
export interface Reading {
  id: Dimension
  // Brief interpretation of the latest primary reading. Do not assume it is current.
  state: string
  observation: string
  counter: string
  to: string
  metrics: Metric[]
}
export type Datasets = Partial<Record<string, unknown>>
