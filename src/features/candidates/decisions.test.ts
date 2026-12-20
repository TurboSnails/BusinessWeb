import { describe, expect, it } from 'vitest'
import { addDecision, isReviewDue, latestDecision, removeCandidate, toggleCandidate } from './store'
import { MAX_COOLING_SKIP, MAX_DECISIONS, validCandidatesPayload, validCandidatesPayloadV2, validDecisionRecord } from './validation'
import { parseCandidatesPayload } from './migrate'
import type { CandidateItem, DecisionRecord } from './validation'

const record = (over: Partial<DecisionRecord> = {}): DecisionRecord => ({
  at: '2026-10-20T08:00:00.000Z', action: 'watch', why: '续约稳定，现金回款与利润匹配', wrong: '半年报毛利率同比下降 5 个百分点以上', nextCheck: '2027-04-30', ...over,
})
const item = (over: Partial<CandidateItem> = {}): CandidateItem => ({ market: 'us', code: 'PEP', addedAt: '2026-10-02T00:00:00.000Z', ...over })

describe('决策记录校验', () => {
  it('三行必填：理由、证伪条件、下次检查日', () => {
    expect(validDecisionRecord(record())).toBe(true)
    expect(validDecisionRecord(record({ why: '  ' }))).toBe(false)
    expect(validDecisionRecord(record({ wrong: '' }))).toBe(false)
    expect(validDecisionRecord(record({ nextCheck: '2027-4-30' }))).toBe(false)
  })
  it('完整版字段与快照可选，但拒绝未知字段、原型链上的动作名和非有限数字', () => {
    expect(validDecisionRecord(record({ type: 'value', cyclical: true, evidence: '三条证据', snapshot: { rating: '观察', price: 128.5, priceDate: '2026-10-19', dcfPrice: 140, dcfCurrency: 'USD', dcfMos: 0.08, dcfDate: '2026-10-18' } }))).toBe(true)
    expect(validDecisionRecord({ ...record(), extra: 1 })).toBe(false)
    expect(validDecisionRecord(record({ action: 'toString' as DecisionRecord['action'] }))).toBe(false)
    expect(validDecisionRecord(record({ snapshot: { price: Number.NaN } }))).toBe(false)
    expect(validDecisionRecord(record({ evidence: 'x'.repeat(1001) }))).toBe(false)
  })
  it('候选池载荷：版本须按时间先后、数量有上限；旧数据（无 decisions）仍然有效', () => {
    const later = record({ at: '2026-11-01T00:00:00.000Z', action: 'buy' })
    expect(validCandidatesPayload({ schemaVersion: 1, items: [item()] })).toBe(true)
    expect(validCandidatesPayload({ schemaVersion: 1, items: [item({ decisions: [record(), later] })] })).toBe(true)
    expect(validCandidatesPayload({ schemaVersion: 1, items: [item({ decisions: [later, record()] })] })).toBe(false)
    expect(validCandidatesPayload({ schemaVersion: 1, items: [item({ decisions: [] })] })).toBe(false)
    expect(validCandidatesPayload({ schemaVersion: 1, items: [item({ decisions: Array.from({ length: MAX_DECISIONS + 1 }, () => record()) })] })).toBe(false)
  })
})

describe('交易前检查单与冷静期字段（可选，schemaVersion 不变）', () => {
  it('准备买入、检查单与跳过理由可选；旧记录没有这些字段照常有效', () => {
    expect(validDecisionRecord(record({ action: 'plan-buy', checklist: ['why', 'drop30'] }))).toBe(true)
    expect(validDecisionRecord(record({ action: 'buy', checklist: [], coolingSkip: '财报后已复核，价格进入区间' }))).toBe(true)
    expect(validDecisionRecord(record())).toBe(true)
  })
  it('拒绝未知检查项、重复项、空白或过长的跳过理由', () => {
    expect(validDecisionRecord({ ...record(), checklist: ['nope'] })).toBe(false)
    expect(validDecisionRecord(record({ checklist: ['why', 'why'] }))).toBe(false)
    expect(validDecisionRecord({ ...record(), checklist: 'why' })).toBe(false)
    expect(validDecisionRecord(record({ coolingSkip: '   ' }))).toBe(false)
    expect(validDecisionRecord(record({ coolingSkip: 'x'.repeat(MAX_COOLING_SKIP + 1) }))).toBe(false)
  })
  it('v2 载荷带新字段仍有效，解析与合并重复条目都原样保留', () => {
    const plan = record({ action: 'plan-buy', checklist: ['why'] })
    const buy = record({ at: '2026-10-21T08:00:00.000Z', action: 'buy', checklist: ['why', 'exit'], coolingSkip: '已复核' })
    const payload = { schemaVersion: 2, items: [item({ decisions: [plan, buy] })] }
    expect(validCandidatesPayloadV2(payload)).toBe(true)
    expect(parseCandidatesPayload(payload)?.items[0].decisions).toEqual([plan, buy])
    // v1 旧客户端写入、同一证券两条（us / ndx）时，升级合并后决策记录里的新字段不丢
    const v1 = { schemaVersion: 1, items: [item({ decisions: [plan] }), item({ market: 'ndx', decisions: [buy] })] }
    expect(parseCandidatesPayload(v1)?.items[0].decisions).toEqual([plan, buy])
  })
})

describe('决策记录操作', () => {
  it('只追加不覆盖，最新一条决定复查状态', () => {
    let list = [item(), item({ code: 'KO' })]
    list = addDecision(list, 'us', 'PEP', record())
    list = addDecision(list, 'us', 'PEP', record({ at: '2026-11-01T00:00:00.000Z', action: 'buy', nextCheck: '2026-12-01' }))
    expect(list[0].decisions?.map(r => r.action)).toEqual(['watch', 'buy'])
    expect(list[1].decisions).toBeUndefined()
    expect(latestDecision(list[0])?.nextCheck).toBe('2026-12-01')
    expect(isReviewDue(list[0], '2026-11-30')).toBe(false)
    expect(isReviewDue(list[0], '2026-12-01')).toBe(true)
    expect(isReviewDue(list[1], '2099-01-01')).toBe(false)
  })
  it('达到上限后不再追加', () => {
    const full = item({ decisions: Array.from({ length: MAX_DECISIONS }, () => record()) })
    expect(addDecision([full], 'us', 'PEP', record())[0].decisions).toHaveLength(MAX_DECISIONS)
  })
  it('有记录的公司不会被切换移出，只能明确移除；无记录的切换改为归档', () => {
    const list = [item({ decisions: [record()] })]
    expect(toggleCandidate(list, 'us', 'PEP')).toBe(list)
    expect(removeCandidate(list, 'us', 'PEP')).toEqual([])
    const archived = toggleCandidate([item()], 'us', 'PEP', '2026-12-01T00:00:00.000Z')
    expect(archived).toHaveLength(1)
    expect(archived[0].archivedAt).toBe('2026-12-01T00:00:00.000Z')
  })
})
