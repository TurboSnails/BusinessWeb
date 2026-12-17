import { candidateIdentity } from '../candidates/identity'
import type { CandidateMarket, DecisionRecord } from '../candidates/validation'

export const VERDICTS = { supported: '得到支持', refuted: '已证伪', pending: '证据不足' } as const
export const EXECUTION = { followed: '按计划执行', deviated: '偏离计划', none: '暂无可核对的执行' } as const
export const MISTAKES = {
  thesis: '看错经营趋势', valuation: '估值假设失准', evidence: '忽略反面证据',
  timing: '追涨或恐慌', size: '仓位过重', exit: '未按条件退出', other: '其他',
} as const
export type Mistake = keyof typeof MISTAKES
export type Subject = { market: CandidateMarket; code: string; decision: DecisionRecord }
export type Assessment = {
  verdict: keyof typeof VERDICTS
  execution: keyof typeof EXECUTION
  mistakes: Mistake[]
  evidence: string
  lesson: string
  followUp?: string
}
export type Review = Assessment & { at: string; subject: Subject }
export type Book = { version: 1; reviews: Review[]; targets?: import('./reportTypes').Target[] }

// 不靠数组下标或股票代码关联。记录内容变化视为不同版本，按字段稳定序列化，兼容跨市场分组迁移。
export function subjectId(s: Subject): string {
  return JSON.stringify([candidateIdentity(s),s.decision], (_key, value: unknown) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0))
      : value)
}

export function validDay(value: string): boolean {
  const t = Date.parse(value + 'T00:00:00Z')
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(t) && new Date(t).toISOString().slice(0,10) === value
}
