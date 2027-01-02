type Stats = {
  from: string
  through: string
  days: number
  months: number
  annual: number
  maxDrawdown: number
  sharpe: number | null
  total: number
}

type Decision = {
  kind: 'first' | 'final'
  date: string
  months: number
  missed: number
  strategy: Stats
  hold: Stats
  O1: boolean
  O2: boolean
  O3: boolean
  excess: number
  ddDiff: number
  sharpeDiff: number | null
  verdict: string
  first?: Decision
}

export const DECISION_MONTHS: 36
export const FINAL_MONTHS: 60
export const MAX_MISSED_SHARE: number
export const COST: number
export const CASH_ANNUAL: number
export function execDeadline(day: string): number
export function monthCutoff(start: string, months: number): string
export function derive(data: Record<string, unknown>): {
  daily: Array<[string, number, number]>
  decision: Decision | null
}
