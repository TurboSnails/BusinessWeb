export const SINCE: '2026-12-01'
export const DECISION_EVENTS: 10
export const FINAL: '2036-11-30'
export const THRESHOLD: 0.05
export function round(value: number, digits: number): number | null

export type LimitdownInputs = {
  readings: [date: string, ratio: number, down: number, eligible: number, trigger: 0 | 1, corroboration: number | null][]
  missing: string[]
  closes: [date: string, close: number][]
}

type Verdict = '前推确认' | '前推不成立' | '未遇大跌，暂未证伪' | '不确定'

type DecisionEvidence = {
  date: string
  stats: {
    through: string
    days: number
    strategyAnnual: number | null
    holdAnnual: number | null
    constantAnnual: number | null
    avgExposure: number
    strategyMaxDrawdown: number
    holdMaxDrawdown: number
    strategyTotal: number | null
    holdTotal: number | null
  }
  events: number
  relative: number
  bigDrop: boolean
  E1: boolean
  D1: boolean
  D2: boolean
  D3: boolean
}

type FirstDecision = DecisionEvidence & { kind: 'first'; verdict: Verdict }
type FinalDecision = DecisionEvidence & {
  kind: 'final'
  verdict: '前推确认' | '前推不成立' | '前推未能判定' | '窗口不足 10 次，只描述不判定'
  first: FirstDecision | null
}

export function derive(inputs: LimitdownInputs): {
  decision: FirstDecision | FinalDecision | null
  daily: [date: string, exposure: number, strategyReturn: number, holdReturn: number][]
  events: {
    firstTrigger: string | null
    lastTrigger: string | null
    triggers: number
    start: string | null
    end: string | null
    restored: string | null
    days: number
    status: 'closed' | 'open'
    through: string | null
    remainingDays: number
    strategyReturn: number | null
    holdReturn: number | null
    diff: number | null
  }[]
}
