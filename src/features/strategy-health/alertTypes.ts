export const LIMITS = { behind: 0.03, drawdown: 0.05, days: 30 } as const
export type Episode = {
  kind: 'behind' | 'drawdown'
  anchor: string
  triggered: string
  triggerValue: number
  ended: string | null
  worst: number
  worstDate: string
  current: number
}
