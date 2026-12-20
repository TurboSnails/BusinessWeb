import { describe, expect, it } from 'vitest'
import type { CandidateItem, DecisionRecord } from '../candidates/validation'
import { isDue, mergeBooks, rowsOf, summarize } from './model'
import { subjectId, type Book, type Review, type Subject } from './types'

const decision = (over: Partial<DecisionRecord> = {}): DecisionRecord => ({
  at: '2026-10-20T08:00:00.000Z', action: 'watch', why: '续约稳定', wrong: '毛利率下降', nextCheck: '2026-11-30', ...over,
})
const subj = (over: Partial<DecisionRecord> = {}, market: Subject['market'] = 'us', code = 'PEP'): Subject =>
  ({ market, code, decision: decision(over) })
const rev = (s: Subject, over: Partial<Review> = {}): Review => ({
  at: '2026-11-20T08:00:00.000Z', subject: s, verdict: 'supported', execution: 'followed',
  mistakes: [], evidence: '依据', lesson: '', ...over,
})
const item = (decisions: DecisionRecord[], market: CandidateItem['market'] = 'us', code = 'PEP'): CandidateItem =>
  ({ market, code, addedAt: '2026-10-01', decisions })
const book = (reviews: Review[]): Book => ({ version: 1, reviews })
const TODAY = '2026-12-18'

describe('rowsOf', () => {
  it('新旧决策共存：无评估的现行决策与只存在于评估本里的已移除决策各成一行', () => {
    const live = decision()
    const gone = subj({ why: '已被删除的旧决策', at: '2026-09-01T08:00:00.000Z' })
    const rows = rowsOf([item([live])], book([rev(gone)]))
    expect(rows).toHaveLength(2)
    expect(rows.find(r => r.subject.decision.why === '续约稳定')).toMatchObject({ archived: false, latest: undefined })
    expect(rows.find(r => r.subject.decision.why === '已被删除的旧决策')).toMatchObject({ archived: true })
  })

  it('同主体多次评估只计最新，history 按时间升序（输入乱序）', () => {
    const s = subj()
    const rows = rowsOf([item([s.decision])], book([
      rev(s, { at: '2026-12-01T08:00:00.000Z', verdict: 'refuted' }),
      rev(s, { at: '2026-11-01T08:00:00.000Z', verdict: 'supported' }),
    ]))
    expect(rows).toHaveLength(1)
    expect(rows[0].archived).toBe(false)
    expect(rows[0].history.map(r => r.verdict)).toEqual(['supported', 'refuted'])
    expect(rows[0].latest?.verdict).toBe('refuted')
    const sum = summarize(rows, TODAY)
    expect(sum.refuted).toBe(1)
    expect(sum.supported).toBe(0)
  })

  it('跨市场别名与字段顺序视为同一主体', () => {
    const a = subj({}, 'us', 'BRK-B')
    const b: Subject = { market: 'ndx', code: 'BRK.B', decision: { nextCheck: a.decision.nextCheck, wrong: a.decision.wrong, why: a.decision.why, action: 'watch', at: a.decision.at } }
    expect(subjectId(a)).toBe(subjectId(b))
    const hk1 = subj({}, 'hk', '700'), hk2 = subj({}, 'hk', '00700')
    expect(subjectId(hk1)).toBe(subjectId(hk2))
    const rows = rowsOf([item([a.decision], 'us', 'BRK-B')], book([rev(b)]))
    expect(rows).toHaveLength(1)
    expect(rows[0].history).toHaveLength(1)
  })

  it('决策内容不同即不同版本', () => {
    expect(subjectId(subj())).not.toBe(subjectId(subj({ why: '别的理由' })))
  })

  it('池内已归档的判断仍出现并标已归档，但不计入到期', () => {
    const live = decision({ nextCheck: '2026-12-01' })
    const rows = rowsOf([{ ...item([live]), archivedAt: '2026-12-10T00:00:00.000Z', archiveReason: 'sold' }], book([]))
    expect(rows).toHaveLength(1)
    expect(rows[0].archived).toBe(true)
    expect(isDue(rows[0], TODAY)).toBe(false)
    expect(summarize(rows, TODAY).due).toBe(0)
  })

  it('到期：未评估取 nextCheck；pending 取 followUp（改期后不再到期）；其它结论无到期日', () => {
    const s = subj({ nextCheck: '2026-12-01' })
    expect(rowsOf([item([s.decision])], book([]))[0].due).toBe('2026-12-01')
    const pend = rowsOf([item([s.decision])], book([rev(s, { verdict: 'pending', followUp: '2027-02-01' })]))[0]
    expect(pend.due).toBe('2027-02-01')
    expect(isDue(pend, TODAY)).toBe(false)
    expect(isDue({ ...pend, due: TODAY }, TODAY)).toBe(true)
    expect(isDue({ ...pend, due: '2026-12-19' }, TODAY)).toBe(false)
    expect(isDue({ ...pend, due: 'bad' }, TODAY)).toBe(false)
    const done = rowsOf([item([s.decision])], book([rev(s)]))[0]
    expect(done.due).toBeUndefined()
    expect(isDue(done, TODAY)).toBe(false)
  })

  it('排序：有到期日按日期升序在前，无到期日靠后，同到期日新决策在前', () => {
    const early = decision({ why: 'e', nextCheck: '2026-11-01' })
    const late = decision({ why: 'l', nextCheck: '2027-01-01' })
    const n1 = decision({ why: 'n1', nextCheck: '2026-11-01', at: '2026-10-25T08:00:00.000Z' })
    const doneS = subj({ why: 'done' })
    const rows = rowsOf([item([late, early, n1]), item([doneS.decision])], book([rev(doneS)]))
    expect(rows.map(r => r.subject.decision.why)).toEqual(['n1', 'e', 'l', 'done'])
  })
})

describe('summarize', () => {
  it('首评是否按时：到期且 nextCheck 不早于记录日才计入，首评日不晚于 nextCheck 为按时', () => {
    const ok = subj({ why: 'ok', nextCheck: '2026-11-30' })
    const late = subj({ why: 'late', nextCheck: '2026-11-30' })
    const none = subj({ why: 'none', nextCheck: '2026-11-30' })
    const future = subj({ why: 'future', nextCheck: '2027-01-01' })
    const badDate = subj({ why: 'bad', nextCheck: '2026-10-01' }) // 早于记录日，不计
    const rows = rowsOf([item([ok.decision, late.decision, none.decision, future.decision, badDate.decision])], book([
      rev(ok, { at: '2026-11-30T08:00:00.000Z' }),
      rev(late, { at: '2026-12-05T08:00:00.000Z' }),
    ]))
    const s = summarize(rows, TODAY)
    expect(s.firstDue).toBe(3)
    expect(s.onTime).toBe(1)
    expect(s.unreviewed).toBe(3)
    expect(s.due).toBe(2) // 只有 none 与 badDate 未评估且已到期
  })

  it('首评看最早一条评估而非最新', () => {
    const s = subj({ nextCheck: '2026-11-30' })
    const sum = summarize(rowsOf([item([s.decision])], book([
      rev(s, { at: '2026-12-10T08:00:00.000Z' }), rev(s, { at: '2026-11-25T08:00:00.000Z' }),
    ])), TODAY)
    expect(sum.onTime).toBe(1)
  })

  it('检查表：缺失、不完整、完整与跳过冷静期只统计买入', () => {
    const buy = (why: string, over: Partial<DecisionRecord>) => decision({ action: 'buy', why, ...over })
    const rows = rowsOf([item([
      buy('旧记录无检查表', {}),
      buy('部分', { checklist: ['why', 'exit'] }),
      buy('空表', { checklist: [] }),
      buy('完整', { checklist: ['why', 'drop30', 'position', 'chase', 'exit'] }),
      buy('跳过', { coolingSkip: '临时出差' }),
      decision({ action: 'watch', why: '观察', checklist: ['why'], coolingSkip: '无关' }),
    ])], book([]))
    const s = summarize(rows, TODAY)
    expect(s.buys).toBe(5)
    expect(s.documented).toBe(3)
    expect(s.complete).toBe(1)
    expect(s.skipped).toBe(1)
  })

  it('执行与结论分别统计，只数每行最新一条', () => {
    const a = subj({ why: 'a' }), b = subj({ why: 'b' }), c = subj({ why: 'c' })
    const s = summarize(rowsOf([item([a.decision, b.decision, c.decision])], book([
      rev(a, { execution: 'deviated', verdict: 'refuted' }),
      rev(a, { at: '2026-12-10T08:00:00.000Z', execution: 'followed', verdict: 'supported' }),
      rev(b, { execution: 'none', verdict: 'pending', followUp: '2026-12-18' }),
    ])), TODAY)
    expect(s).toMatchObject({ supported: 1, refuted: 0, pending: 1, unreviewed: 1, followed: 1, deviated: 0, none: 1, due: 2 })
  })

  it('错误复发：按标签统计行数（同行重复标签只计一次），按次数降序，教训取最近评估', () => {
    const a = subj({ why: 'a' }, 'us', 'AAA'), b = subj({ why: 'b' }, 'hk', '700'), c = subj({ why: 'c' }, 'cn', '600519')
    const s = summarize(rowsOf([item([a.decision], 'us', 'AAA'), item([b.decision], 'hk', '700'), item([c.decision], 'cn', '600519')], book([
      rev(a, { mistakes: ['size', 'size', 'timing'], lesson: '旧教训', at: '2026-11-01T08:00:00.000Z' }),
      rev(b, { mistakes: ['size'], lesson: '新教训', at: '2026-12-01T08:00:00.000Z' }),
      rev(c, { mistakes: ['exit'], lesson: 'x', at: '2026-11-05T08:00:00.000Z' }),
    ])), TODAY)
    expect(s.patterns[0]).toMatchObject({ key: 'size', count: 2, lesson: '新教训', code: '700' })
    expect(s.patterns.map(p => p.key).sort()).toEqual(['exit', 'size', 'timing'])
    expect(s.patterns.every(p => p.count >= 1)).toBe(true)
  })

  it('被最新评估推翻的旧错误标签不再计入复发', () => {
    const a = subj()
    const s = summarize(rowsOf([item([a.decision])], book([
      rev(a, { mistakes: ['size'], lesson: 'x', at: '2026-11-01T08:00:00.000Z' }),
      rev(a, { mistakes: [], at: '2026-12-01T08:00:00.000Z' }),
    ])), TODAY)
    expect(s.patterns).toEqual([])
  })

  it('存档行同样计入统计', () => {
    const gone = subj({ why: '已删' })
    const s = summarize(rowsOf([], book([rev(gone, { verdict: 'refuted', mistakes: ['thesis'], lesson: 'l' })])), TODAY)
    expect(s.refuted).toBe(1)
    expect(s.patterns[0].key).toBe('thesis')
  })
})

describe('mergeBooks', () => {
  const s = subj()
  const base = rev(s)

  it('追加新评估，保留本机原顺序', () => {
    const extra = rev(s, { at: '2026-12-01T08:00:00.000Z' })
    const merged = mergeBooks(book([base]), book([extra]))
    expect(merged.reviews).toEqual([base, extra])
  })

  it('完全相同的评估去重，错误标签顺序与时间字符串写法不影响', () => {
    const a = rev(s, { mistakes: ['size', 'exit'], lesson: 'l' })
    const b = rev(s, { mistakes: ['exit', 'size'], lesson: 'l', at: '2026-11-20T16:00:00.000+08:00' })
    expect(mergeBooks(book([a]), book([b])).reviews).toHaveLength(1)
  })

  it('跨市场别名主体的同一评估去重', () => {
    const alias = rev({ ...s, market: 'ndx' as const, code: 'PEP' })
    expect(mergeBooks(book([base]), book([alias])).reviews).toHaveLength(1)
  })

  it('同主体同时刻内容冲突：整批拒绝，不返回部分结果', () => {
    const extra = rev(s, { at: '2026-12-01T08:00:00.000Z' })
    const conflict = rev(s, { evidence: '不同的依据' })
    expect(() => mergeBooks(book([base]), book([extra, conflict]))).toThrow('不同评估')
  })

  it('followUp 不同也算冲突', () => {
    const a = rev(s, { verdict: 'pending', followUp: '2027-01-01' })
    const b = rev(s, { verdict: 'pending', followUp: '2027-02-01' })
    expect(() => mergeBooks(book([a]), book([b]))).toThrow()
  })

  it('导入本身含重复/冲突也被发现；不同主体同时刻互不冲突；不修改入参', () => {
    const other = rev(subj({ why: '另一个' }), { evidence: '另一依据' })
    const cur = book([base])
    const snapshot = JSON.stringify(cur)
    expect(mergeBooks(cur, book([other, other])).reviews).toHaveLength(2)
    expect(() => mergeBooks(book([]), book([base, rev(s, { lesson: 'z' })]))).toThrow()
    expect(JSON.stringify(cur)).toBe(snapshot)
  })
})
