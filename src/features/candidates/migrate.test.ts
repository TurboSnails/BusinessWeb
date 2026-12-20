import { describe, expect, it } from 'vitest'
import { droppedAlertNote, mergeDecisionLogs, normalizeCandidates, parseCandidateList, parseCandidatesPayload } from './migrate'
import { MAX_DECISIONS, MAX_NOTE, validCandidatesPayloadV1, validCandidatesPayloadV2, type CandidateAlertRule, type CandidateItem, type DecisionRecord } from './validation'

const item = (market: CandidateItem['market'], code: string, over: Partial<CandidateItem> = {}): CandidateItem => ({ market, code, addedAt: '2026-10-02T00:00:00.000Z', ...over })
const rec = (at: string, over: Partial<DecisionRecord> = {}): DecisionRecord => ({ at, action: 'watch', why: '现金流稳定', wrong: '毛利率连降两季', nextCheck: '2027-03-31', ...over })
const rule = (over: Partial<CandidateAlertRule> = {}): CandidateAlertRule => ({
  kind: 'price-below', threshold: 100, currency: 'USD', anchor: { type: 'manual', value: 120, asOf: '2026-11-14' }, enabled: true, createdAt: '2026-11-14T00:00:00.000Z', ...over,
})
const v1 = (items: CandidateItem[]) => ({ schemaVersion: 1, items })

describe('候选池 v1 → v2 迁移', () => {
  it('us / ndx / adr 同一只美股合并成一条，位置取最先出现的，加入时间取最早', () => {
    const out = normalizeCandidates([
      item('cn', '600519'),
      item('ndx', 'NVDA', { addedAt: '2026-11-01T00:00:00.000Z' }),
      item('hk', '00700'),
      item('us', 'NVDA', { addedAt: '2026-10-05T00:00:00.000Z' }),
      item('adr', 'NVDA', { addedAt: '2026-10-20T00:00:00.000Z' }),
    ])
    expect(out.map(i => `${i.market}:${i.code}`)).toEqual(['cn:600519', 'us:NVDA', 'hk:00700'])
    expect(out[1].addedAt).toBe('2026-10-05T00:00:00.000Z')
  })
  it('港股补零：hk:700 与 hk:00700 合并，单独的 hk:9988 改成 09988', () => {
    const out = normalizeCandidates([item('hk', '700', { note: '甲' }), item('hk', '9988'), item('hk', '00700', { note: '乙' })])
    expect(out.map(i => i.code)).toEqual(['00700', '09988'])
    expect(out[0].note).toBe('甲\n乙')
  })
  it('备注：相同的只留一份，不同的按出现顺序拼接，不截断', () => {
    const long = 'x'.repeat(MAX_NOTE)
    const out = normalizeCandidates([item('us', 'AAPL', { note: '同一句' }), item('ndx', 'AAPL', { note: ' 同一句 ' }), item('adr', 'AAPL')])
    expect(out[0].note).toBe('同一句')
    const both = normalizeCandidates([item('us', 'MSFT', { note: long }), item('ndx', 'MSFT', { note: `${long}y` })])
    expect(both[0].note).toBe(`${long}\n${long}y`)
    expect(validCandidatesPayloadV2({ schemaVersion: 2, items: both })).toBe(true)
  })
  it('决策记录取并集，按时间排序，完全相同的去重；可超过单条上限', () => {
    const a = rec('2026-10-01T00:00:00.000Z'), b = rec('2026-10-15T00:00:00.000Z', { action: 'buy' }), c = rec('2026-11-01T00:00:00.000Z', { action: 'hold' })
    const out = normalizeCandidates([item('us', 'KO', { decisions: [a, c] }), item('ndx', 'KO', { decisions: [{ ...a }, b] })])
    expect(out[0].decisions).toEqual([a, b, c])
    // 同一时间、内容不同的两条都保留，保持出现顺序
    expect(mergeDecisionLogs([rec('2026-10-01T00:00:00.000Z', { why: '一' })], [rec('2026-10-01T00:00:00.000Z', { why: '二' })]).map(r => r.why)).toEqual(['一', '二'])
    const many = (offset: number) => Array.from({ length: MAX_DECISIONS }, (_, n) => rec(new Date(Date.UTC(2026, 0, 1 + n * 2 + offset)).toISOString()))
    const big = normalizeCandidates([item('us', 'PEP', { decisions: many(0) }), item('ndx', 'PEP', { decisions: many(1) })])
    expect(big[0].decisions).toHaveLength(MAX_DECISIONS * 2)
    expect(validCandidatesPayloadV2({ schemaVersion: 2, items: big })).toBe(true)
  })
  it('价位提醒：同一条件合并「已看过」「暂停到」；条件不同取启用中的，另一条写进备注', () => {
    const same = normalizeCandidates([
      item('us', 'V', { alert: rule({ lastSeenAt: '2026-11-20T00:00:00.000Z' }) }),
      item('ndx', 'V', { alert: rule({ snoozedUntil: '2026-12-05', lastSeenAt: '2026-11-18T00:00:00.000Z' }) }),
    ])
    expect(same[0].alert).toEqual(rule({ lastSeenAt: '2026-11-20T00:00:00.000Z', snoozedUntil: '2026-12-05' }))
    expect(same[0].note).toBeUndefined()

    const off = rule({ threshold: 90, enabled: false, createdAt: '2026-11-20T00:00:00.000Z' })
    const on = rule({ threshold: 110, anchor: { type: 'manual', value: 120, asOf: '2026-11-14' } })
    const diff = normalizeCandidates([item('adr', 'MA', { alert: off, note: '等回调' }), item('us', 'MA', { alert: on })])
    expect(diff[0].alert).toEqual(on)
    expect(diff[0].note).toBe(`等回调\n${droppedAlertNote(off)}`)
    // 与输入顺序无关
    expect(normalizeCandidates([item('us', 'MA', { alert: on }), item('adr', 'MA', { alert: off, note: '等回调' })])[0].alert).toEqual(on)
    // 都启用时取创建较晚的
    const newer = rule({ threshold: 95, createdAt: '2026-11-25T00:00:00.000Z' })
    expect(normalizeCandidates([item('us', 'MA', { alert: on }), item('ndx', 'MA', { alert: newer })])[0].alert).toEqual(newer)
  })
  it('研究池分组按 us > ndx > adr 固定取一个', () => {
    expect(normalizeCandidates([item('adr', 'T'), item('ndx', 'T')])[0].market).toBe('ndx')
    expect(normalizeCandidates([item('ndx', 'T'), item('us', 'T')])[0].market).toBe('us')
  })
  it('不能识别的代码原样保留，不与别的条目合并', () => {
    const list = [item('cn', '12345'), item('adr', '^GSPC'), item('us', 'AAPL')]
    expect(normalizeCandidates(list)).toBe(list)
  })
  it('幂等：已规范的列表原样返回同一引用，迁移结果再迁一次不变', () => {
    const raw = [item('hk', '700', { note: 'a' }), item('ndx', 'NVDA', { decisions: [rec('2026-10-01T00:00:00.000Z')] }), item('us', 'NVDA', { alert: rule() }), item('hk', '0700.HK', { note: 'b' })]
    const once = normalizeCandidates(raw)
    expect(once).not.toBe(raw)
    expect(normalizeCandidates(once)).toBe(once)
    expect(parseCandidatesPayload({ schemaVersion: 2, items: once })?.items).toBe(once)
  })
})

describe('载荷版本', () => {
  it('v1（含重复）通过 v1 校验，升级成 v2；v2 校验要求规范代码、身份不重复', () => {
    const old = v1([item('us', 'NVDA'), item('ndx', 'NVDA'), item('hk', '700')])
    expect(validCandidatesPayloadV1(old)).toBe(true)
    expect(validCandidatesPayloadV2({ ...old, schemaVersion: 2 })).toBe(false)
    expect(validCandidatesPayloadV2({ schemaVersion: 2, items: [item('hk', '700')] })).toBe(false)
    const up = parseCandidatesPayload(old)
    expect(up).toEqual({ schemaVersion: 2, items: [item('us', 'NVDA'), item('hk', '00700')] })
  })
  it('结构不合法、版本未知的拒绝', () => {
    expect(parseCandidatesPayload({ schemaVersion: 3, items: [] })).toBeNull()
    expect(parseCandidatesPayload(v1([item('us', 'A'), item('us', 'A')]))).toBeNull()
    expect(parseCandidatesPayload({ schemaVersion: 2, items: [{ ...item('us', 'A'), extra: 1 }] })).toBeNull()
    expect(parseCandidatesPayload(null)).toBeNull()
  })
  it('合并重复条目时保留归档，无时间戳时任一侧已归档则保持归档', () => {
    const archived = item('us', 'NVDA', { archivedAt: '2026-12-10T00:00:00.000Z', archiveReason: 'other', archiveUpdatedAt: '2026-12-10T00:00:00.000Z' })
    const out = normalizeCandidates([item('ndx', 'NVDA'), archived])
    expect(out).toHaveLength(1)
    expect(out[0].archivedAt).toBe(archived.archivedAt)
  })
  it('本机缓存（只存数组）：v2 原样，v1 升级，坏数据返回 null', () => {
    const v2Items = [item('us', 'NVDA')]
    expect(parseCandidateList(v2Items)).toBe(v2Items)
    expect(parseCandidateList([item('hk', '5')])).toEqual([item('hk', '00005')])
    expect(parseCandidateList('x')).toBeNull()
  })
})
