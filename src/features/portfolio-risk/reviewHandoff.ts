import { planReviewStatus } from '../investment-plan/schedule'
import type { PlanDocument } from '../investment-plan/types'
import { isReviewSimulation, simulationAssumptions, type ReviewSimulation } from '../investment-plan/reviewSimulation'
import { ageOf, STALE_DAYS } from '../invest-desk/riskModel'
import { assess, type Limits } from './healthModel'
import { planSource } from './plan'
import { idOf, type Trade } from './rebalance'
import type { RiskSummary } from './summary'
import type { PlanRef, Portfolio } from './types'

const toBps = (fraction: number) => Math.round(fraction * 10000)
const limitBps = (percent: number | null) => percent === null ? null : Math.round(percent * 100)
const coverageOf = (summary: RiskSummary) => ({
  unknownBps: toBps(summary.unknown), unclassifiedBps: toBps(summary.unclassified),
})

export function buildReviewSimulation(base: Portfolio, edits: Trade[], before: RiskSummary, after: RiskSummary,
  limits: Limits, disclosure: ReviewSimulation['disclosure'], partialData: boolean): ReviewSimulation {
  const assessment = assess(before, limits)
  const changes = edits.map(({ symbol, currency, target }) => {
    const holding = base.holdings.find(h => idOf(h) === idOf({ symbol, currency }))
    const beforeBps = toBps(Number(holding?.value ?? 0n) / Number(base.total))
    return { symbol, currency, beforeBps, targetBps: Math.round(Number(target) * 100) }
  }).filter(row => row.beforeBps !== row.targetBps)
  if (!changes.length) throw Error('请先填写与当前占比不同的模拟比例。')
  const proposal = {
    source: 'plan-research', asOf: base.asOf, disclosure, partialData,
    beforeCoverage: coverageOf(before), afterCoverage: coverageOf(after),
    limits: { company: limitBps(limits.company), sector: limitBps(limits.sector) },
    triggers: [...assessment.over, ...assessment.at].map(r => ({
      kind: r.kind, name: r.name, status: r.status, weightBps: toBps(r.weight), capBps: limitBps(r.cap),
    })),
    changes, assumptions: simulationAssumptions,
  }
  if (!isReviewSimulation(proposal)) throw Error('模拟比例、触发项或证券代码无法完整记录，请核对方案。')
  return proposal
}

export function reviewContextProblem(ref: PlanRef | undefined, asOf: string, doc: PlanDocument | null, today: string) {
  if (!doc) return '请先建立或恢复本机计划。'
  if (!ref || ref.id !== doc.id) return '仅能带入同一本机计划的研究持仓。'
  const current = planSource(doc.research, today).portfolio
  if (!current || current.asOf !== asOf) return '研究持仓估值日不一致，或当前估值不完整。'
  if (doc.localRevision !== ref.revision) return '交接后计划被保存过，包括在本页保存检查日或在其他标签页修改。请回到组合风险页重新模拟并带入。'
  if (ageOf(asOf, today) > STALE_DAYS) return '持仓估值已超过七天，仅供回看。'
  if (!doc.review || !planReviewStatus(doc.review, today).due) return '当前没有到期的检查日。'
  return ''
}

export type ReviewHandoff = {
  ref: PlanRef; scheduleId: string; due: string; created: number; proposal: ReviewSimulation
}
export const handoffLifetimeMs = 30 * 60 * 1000
// Only an opaque ticket travels in the URL. Reloading or opening another tab drops this in-memory draft.
let pending: { ticket: string; handoff: ReviewHandoff } | null = null

export function startHandoff(ref: PlanRef | undefined, proposal: ReviewSimulation, doc: PlanDocument | null, today: string, now = Date.now()) {
  const problem = reviewContextProblem(ref, proposal.asOf, doc, today)
  if (problem || !ref || !doc?.review) throw Error(problem)
  const ticket = crypto.randomUUID()
  pending = { ticket, handoff: { ref, proposal, created: now, scheduleId: doc.review.id, due: planReviewStatus(doc.review, today).due! } }
  return ticket
}

export function handoffProblem(handoff: ReviewHandoff, doc: PlanDocument, today: string, now = Date.now()) {
  if (now < handoff.created || now - handoff.created >= handoffLifetimeMs) return '模拟方案已过期，请重新模拟。'
  const reason = reviewContextProblem(handoff.ref, handoff.proposal.asOf, doc, today)
  if (reason) return reason
  if (doc.review?.id !== handoff.scheduleId || planReviewStatus(doc.review, today).due !== handoff.due) return '本次检查期已变更。'
  return ''
}

export function takeHandoff(ticket: string): ReviewHandoff | null {
  if (!pending || pending.ticket !== ticket) return null
  const { handoff } = pending
  pending = null
  return handoff
}
