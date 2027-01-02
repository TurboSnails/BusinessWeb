import { isCalendarDate } from '../../utils/datasetEnvelope'
import { todayOf } from '../strategy-lab/monitor/freshness'
import type { MonitorRecord, Review, SourceKey } from '../strategy-lab/monitor/records'
import { arr, obj } from '../strategy-lab/monitor/shadowChecks'
import { cbondDecisionIssue } from './cbondDecision'
import { erpRsrsDecisionIssue } from './erpRsrsDecision'
import { limitdownDecisionIssue } from './limitdownDecision'
import { managedDecisions } from './managedDecisions'

type Finding = {label: string; failed: boolean; date: string}
export type DecisionReview = {
  results: Finding[]
  issue: string | null
  remaining: Review[]
  description?: {date: string; label: string}
}
const formal = new Set(['前推确认','前推不成立','前推部分成立','不确定','暂未证伪','未遇大跌，暂未证伪','前推未能判定'])

function claimed(part: unknown): boolean {
  const shown = obj(part)
  return !!shown && (shown.first != null || shown.final != null ||
    (shown.verdict != null && shown.verdict !== 'accumulating'))
}

// 试算 current 不构成判定。日历登记可能在结算次月，核销对应阶段，展示仍用实际判定日。
function review(key: SourceKey, raw: unknown, through: string, reviews: Review[]): DecisionReview | null {
  const data = obj(raw)
  if (!data) return null
  const invalid = (issue: string): DecisionReview => ({issue, results: [], remaining: reviews})
  try {
    const managed = key === 'refill' || key === 'turbMf' || key === 'l077k2'
    if (managed) {
      const summary = obj(data.summary)
      if (!claimed(summary?.mf) && !claimed(summary?.refill) && !claimed(summary?.judgement) &&
          arr(data.months).length < 36 && !(key === 'refill' && arr(data.months).some(row => obj(row)?.refill === 1))) return null
    } else if (data.decision == null || !['cbond','cbondBsdl','limitdown','erpRsrs'].includes(key)) return null
    const {asOf} = data
    if (!isCalendarDate(through) || !isCalendarDate(asOf) || asOf > through || data.status !== 'complete') {
      return invalid('前推账本未完整更新或日期异常')
    }
    if (managed) {
      const {results, issue} = managedDecisions(key, data, through)
      if (issue) return invalid(issue)
      const summary = obj(data.summary)
      const remaining = reviews.filter(r => {
        if (key === 'refill') {
          const part = obj(r.phase === 'refill' ? summary?.refill : summary?.mf)
          return part?.verdict === 'accumulating'
        }
        return !results.length || (r.phase === 'final' && obj(summary?.judgement)?.verdict === 'uncertain')
      })
      return {results, issue: null, remaining}
    }
    const d = obj(data.decision)
    if (!d || !isCalendarDate(d.date) || d.date > asOf || typeof d.verdict !== 'string' ||
        (d.kind !== 'first' && d.kind !== 'final')) return invalid('判定日期或阶段无效')
    const issue = key === 'erpRsrs' ? erpRsrsDecisionIssue(data, through)
      : key === 'limitdown' && data.ledger === 'L-087' ? limitdownDecisionIssue(data, through)
      : key === 'cbond' || key === 'cbondBsdl' ? cbondDecisionIssue(key, data, through)
      : '判定与登记编号不符'
    if (issue) return invalid(issue)
    const label = d.verdict
    const results = formal.has(label) ? [{label, failed:label === '前推不成立', date:d.date}] : []
    const followUp = d.kind === 'first' && ['不确定','暂未证伪','未遇大跌，暂未证伪'].includes(label)
    return {results, issue: null, remaining: followUp ? reviews.filter(r => r.phase === 'final') : [],
      ...(!results.length ? {description: {date: d.date, label}} : {})}
  } catch {
    return invalid('无法从冻结账本复核判定')
  }
}

export function findings(key: SourceKey, raw: unknown, through: string): Finding[] {
  return review(key, raw, through, [])?.results ?? []
}

export function decisionIssueForDisplay(key: SourceKey, raw: unknown, now = new Date()): string | null {
  return review(key, raw, todayOf(now), [])?.issue ?? null
}

/** 监控面板、健康页、月报和推送共用一次复核。异常判词不进入进度条和正式结论。 */
export function withDecisionReview(record: MonitorRecord): MonitorRecord {
  const key = record.sources[0]
  return {...record, evaluate(loaded, now) {
    const source = loaded[key]
    const decisions = !source?.error && review(key, source?.data, todayOf(now), record.reviews)
    if (!decisions) return record.evaluate(loaded, now)
    if (decisions.issue) {
      const detail = decisions.issue
      return {decisions, status:'broken', gauges:[], accumulated:'判定待核对', latest:detail,
        checks:[{label:'判定证据', status:'broken', lag:null, detail}]}
    }
    return {...record.evaluate(loaded, now), decisions}
  }}
}
