import type { ReviewSimulation } from './reviewSimulation'
import { createEmptyPlan, type PlanDocument, type ReviewRecord } from './types'

export const date = '2026-11-14'
export const now = date + 'T12:00:00.000Z'
export const proposal: ReviewSimulation = {
  source: 'plan-research', asOf: date, disclosure: 'summary', partialData: false,
  beforeCoverage: { unknownBps: 0, unclassifiedBps: 0 },
  afterCoverage: { unknownBps: 0, unclassifiedBps: 0 },
  limits: { company: 7500, sector: null },
  triggers: [{ kind: '公司', name: 'Apple', status: '超限', weightBps: 10000, capBps: 7500 }],
  changes: [{ currency: 'USD', symbol: 'AAPL', beforeBps: 10000, targetBps: 6000 }],
  assumptions: 'fixed-fx-no-tax-fees-or-lots',
}
export function reviewPlan(): PlanDocument {
  const plan = createEmptyPlan(now, 'local-one')
  plan.review = { id: 'quarterly', anchor: date, intervalMonths: 3, mode: 'calendar-check-band-act', completedDates: [], calendarSequence: 0 }
  plan.research = [{
    id: 'apple', label: 'Apple', mark: { asOf: date, value: { currency: 'CNY', amount: '1000.00' }, verifiedAt: now, source: 'manual' },
    instrument: { market: 'us', code: 'AAPL' }, riskTags: [], exposure: { sector: null, market: null, currency: null }, candidateRef: null, holding: null,
  }]
  return plan
}
export function reviewRecord(plan: PlanDocument): ReviewRecord {
  return {
    id: 'record', checkedAt: now, asOf: date, scheduleId: 'quarterly', scheduledDate: date,
    note: '', outcome: 'no-action', snapshot: { funding: plan.funding.budgets, research: plan.research, researchTotalOnly: null,
      core: plan.core, coreTotalOnly: null, reserve: plan.funding.reserveActual },
  }
}
