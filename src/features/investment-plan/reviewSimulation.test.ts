import { expect, it } from 'vitest'
import { buildBackup, serializeBackup, parseBackupPayload } from './backup'
import { downgradePlanDocumentToV1, downgradePlanDocumentToV2, parsePlanDocument } from './validation'
import { now, proposal, reviewPlan, reviewRecord } from './reviewSimulation.fixture'

it('保存和恢复带方案的 v3 备份；旧检查照常解析，带方案时拒绝有损降级', () => {
  const plan = reviewPlan()
  plan.history = [reviewRecord(plan)]
  expect(parsePlanDocument(plan)).toEqual({ ok: true, value: plan })
  plan.history[0].simulation = proposal
  const backup = buildBackup(plan, now)
  expect(parseBackupPayload(serializeBackup(backup))).toEqual({ ok: true, backup })
  for (const down of [downgradePlanDocumentToV1, downgradePlanDocumentToV2]) {
    expect(down(plan)).toEqual({ ok: false, reason: 'v3-only-data' })
  }
})
it.each([
  { ...proposal, asOf: '2026-11-13' },
  { ...proposal, source: 'ledger' },
  { ...proposal, changes: [{ ...proposal.changes[0], amount: '100.00' }] },
  { ...proposal, beforeCoverage: { unknownBps: -1, unclassifiedBps: 0 } },
  { ...proposal, changes: [...proposal.changes, ...proposal.changes] },
  { ...proposal, assumptions: 'actual-trade' },
])('校验拒绝失配或无效的历史方案', invalid => {
  const plan = reviewPlan()
  const value = { ...plan, history: [{ ...reviewRecord(plan), simulation: invalid }] }
  expect(parsePlanDocument(value).ok).toBe(false)
})
