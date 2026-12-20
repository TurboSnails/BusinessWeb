// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { addDecision, archiveCandidate, CANDIDATES_KEY, findCandidate, hasCandidate, isArchived, isCandidatesCorrupt, isReviewDue, loadLocal, markAlertSeen, mergeCandidates, moveCandidate, parseCandidateBackup, readCloud, readLocal, removeCandidate, restoreCandidate, saveLocal, setCandidateAlert, setCandidateNote, snoozeAlert, snapshotCandidatesRaw, toggleCandidate, writeCloud } from './store'
import { validCandidatesPayload } from './validation'
import type { CandidateAlertRule, CandidateItem } from './validation'

const item = (code: string, market: CandidateItem['market'] = 'us'): CandidateItem => ({ market, code, addedAt: '2026-10-02T00:00:00.000Z' })
const codes = (l: CandidateItem[]): string[] => l.map(i => i.code)

describe('candidate list operations', () => {
  it('toggle adds to the end, archives on second call, keys by market+code', () => {
    let l = toggleCandidate([], 'us', 'AAPL')
    l = toggleCandidate(l, 'hk', 'AAPL')
    expect(l.map(i => `${i.market}:${i.code}`)).toEqual(['us:AAPL', 'hk:AAPL'])
    const archived = toggleCandidate(l, 'us', 'AAPL', '2026-12-01T00:00:00.000Z')
    expect(archived.map(i => `${i.market}:${i.code}`)).toEqual(['us:AAPL', 'hk:AAPL'])
    expect(isArchived(archived[0])).toBe(true)
    expect(hasCandidate(archived, 'us', 'AAPL')).toBe(false)
    expect(isArchived(toggleCandidate(archived, 'us', 'AAPL', '2026-12-02T00:00:00.000Z')[0])).toBe(false)
  })
  it('move reorders and ignores out-of-range', () => {
    const l = [item('A'), item('B'), item('C')]
    expect(codes(moveCandidate(l, 2, 0))).toEqual(['C', 'A', 'B'])
    expect(codes(moveCandidate(l, 0, 1))).toEqual(['B', 'A', 'C'])
    expect(moveCandidate(l, 0, 5)).toBe(l)
  })
  it('merge keeps cloud order and appends local-only items', () => {
    expect(codes(mergeCandidates([item('B'), item('A')], [item('A'), item('C')]))).toEqual(['B', 'A', 'C'])
  })
})

describe('notes', () => {
  it('sets, trims, truncates and removes a note without touching other items', () => {
    const l = [item('A'), item('B')]
    const withNote = setCandidateNote(l, 'us', 'A', '  hi  ')
    expect(withNote[0].note).toBe('hi'); expect(withNote[1]).toBe(l[1])
    expect(setCandidateNote(withNote, 'us', 'A', ' ')[0]).not.toHaveProperty('note')
    expect(setCandidateNote(l, 'us', 'A', 'x'.repeat(900))[0].note).toHaveLength(500)
  })
  it('validation accepts a note up to 500 chars only', () => {
    expect(validCandidatesPayload({ schemaVersion: 1, items: [{ ...item('A'), note: 'ok' }] })).toBe(true)
    expect(validCandidatesPayload({ schemaVersion: 1, items: [{ ...item('A'), note: 'x'.repeat(501) }] })).toBe(false)
    expect(validCandidatesPayload({ schemaVersion: 1, items: [{ ...item('A'), note: 5 }] })).toBe(false)
  })
})

describe('price alerts', () => {
  const rule: CandidateAlertRule = { kind: 'price-below', threshold: 100, currency: 'USD', anchor: { type: 'manual', value: 120, asOf: '2026-11-14' }, enabled: true, createdAt: '2026-11-14T00:00:00.000Z' }
  it('sets, replaces and removes the alert on one item only; rejects invalid rules', () => {
    const l = [item('A'), item('B')]
    const set = setCandidateAlert(l, 'us', 'A', rule)
    expect(set[0].alert).toEqual(rule); expect(set[1]).toBe(l[1])
    expect(validCandidatesPayload({ schemaVersion: 1, items: set })).toBe(true)
    expect(setCandidateAlert(set, 'us', 'A', undefined)[0]).not.toHaveProperty('alert')
    expect(setCandidateAlert(l, 'us', 'A', { ...rule, threshold: 5000 })).toBe(l)
  })
  it('marks seen and snoozes without changing the rule itself', () => {
    const set = setCandidateAlert([item('A')], 'us', 'A', rule)
    const seen = markAlertSeen(set, 'us', 'A', '2026-11-15T00:00:00.000Z')
    expect(seen[0].alert).toEqual({ ...rule, lastSeenAt: '2026-11-15T00:00:00.000Z' })
    expect(snoozeAlert(seen, 'us', 'A', '2026-11-22')[0].alert?.snoozedUntil).toBe('2026-11-22')
    expect(markAlertSeen([item('B')], 'us', 'B')[0]).not.toHaveProperty('alert')
  })
})

describe('payload validation', () => {
  it('rejects duplicates, unknown markets, extra fields', () => {
    expect(validCandidatesPayload({ schemaVersion: 1, items: [item('A')] })).toBe(true)
    expect(validCandidatesPayload({ schemaVersion: 1, items: [item('A'), item('A')] })).toBe(false)
    expect(validCandidatesPayload({ schemaVersion: 1, items: [{ ...item('A'), market: 'jp' }] })).toBe(false)
    expect(validCandidatesPayload({ schemaVersion: 1, items: [{ ...item('A'), x: 1 }] })).toBe(false)
  })
})

describe('local persistence', () => {
  afterEach(() => { localStorage.removeItem(CANDIDATES_KEY) })
  it('JSON 坏或校验失败时保留原文，loadLocal 返回空列表，saveLocal 拒绝覆盖', () => {
    localStorage.setItem(CANDIDATES_KEY, '{')
    expect(isCandidatesCorrupt()).toBe(true)
    expect(readLocal()).toEqual({ corrupt: true, items: [], raw: '{' })
    expect(loadLocal()).toEqual([])
    expect(localStorage.getItem(CANDIDATES_KEY)).toBe('{')
    expect(saveLocal([])).toBe(false)
    expect(saveLocal([item('A')])).toBe(false)
    expect(localStorage.getItem(CANDIDATES_KEY)).toBe('{')
    expect(snapshotCandidatesRaw()).toBe('{')
    expect(saveLocal([item('A')], { recover: true })).toBe(true)
    expect(loadLocal()).toEqual([item('A')])
  })
  it('校验失败的数组同样不改写', () => {
    const raw = JSON.stringify([{ market: 'jp', code: 'X', addedAt: '2026-10-02T00:00:00.000Z' }])
    localStorage.setItem(CANDIDATES_KEY, raw)
    expect(loadLocal()).toEqual([])
    expect(saveLocal([])).toBe(false)
    expect(localStorage.getItem(CANDIDATES_KEY)).toBe(raw)
  })
  it('setItem 抛 QuotaExceededError 时报告失败，旧数据仍可读；恢复后可重试', () => {
    const previous = [item('OLD')]
    const next = [...previous, item('NEW')]
    saveLocal(previous)
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError')
    })
    expect(saveLocal(next)).toBe(false)
    expect(loadLocal()).toEqual(previous)
    setItem.mockRestore()
    expect(saveLocal(next)).toBe(true)
    expect(loadLocal()).toEqual(next)
  })
})

describe('归档', () => {
  const rec = { at: '2026-10-20T08:00:00.000Z', action: 'watch' as const, why: '续约稳定', wrong: '毛利下滑', nextCheck: '2026-12-01' }
  it('旧数据没有归档字段视为未归档；归档后复查日不再到期，恢复后重新计入', () => {
    expect(validCandidatesPayload({ schemaVersion: 2, items: [item('A')] })).toBe(true)
    const archived = archiveCandidate([{ ...item('A'), decisions: [rec] }], 'us', 'A', 'dropped', '先放下', '2026-12-10T00:00:00.000Z')
    expect(archived[0]).toMatchObject({ archivedAt: '2026-12-10T00:00:00.000Z', archiveReason: 'dropped', archiveNote: '先放下' })
    expect(validCandidatesPayload({ schemaVersion: 2, items: archived })).toBe(true)
    expect(isReviewDue(archived[0], '2026-12-18')).toBe(false)
    const restored = restoreCandidate(archived, 'us', 'A', '2026-12-11T00:00:00.000Z')
    expect(isArchived(restored[0])).toBe(false)
    expect(restored[0].decisions).toEqual([rec])
    expect(isReviewDue(restored[0], '2026-12-18')).toBe(true)
    expect(removeCandidate(archived, 'us', 'A')).toEqual([])
  })
})

describe('candidate backup parse', () => {
  it('接受存储格式数组，拒绝展示用导出', () => {
    expect(parseCandidateBackup(JSON.stringify([item('A')]))).toEqual({ ok: true, items: [item('A')] })
    const display = [{ 序号: 1, 市场: '美股', 代码: 'A', 公司: '公司A', 备注: '', 评级: '观察', 结论: '', 加入时间: '2026-10-02T00:00:00.000Z', 决策记录: [] }]
    expect(parseCandidateBackup(JSON.stringify(display)).ok).toBe(false)
    expect(parseCandidateBackup('{').ok).toBe(false)
  })
})

describe('cloud client', () => {
  it('弱 ETag（CDN 压缩改写）和 X-Revision 都能读出版本号', async () => {
    const body = JSON.stringify({ schemaVersion: 1, items: [item('A')] })
    const weak = vi.fn(async () => new Response(body, { status: 200, headers: { ETag: 'W/"7"' } }))
    expect((await readCloud('t'.repeat(32), weak as never, '/x')).revision).toBe(7)
    const custom = vi.fn(async () => new Response(body, { status: 200, headers: { ETag: 'W/"1"', 'X-Revision': '9' } }))
    expect((await readCloud('t'.repeat(32), custom as never, '/x')).revision).toBe(9)
  })

  it('reads revision from ETag and sends bearer token', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ schemaVersion: 1, items: [item('A')] }), { status: 200, headers: { ETag: '"4"' } }))
    const r = await readCloud('t'.repeat(32), f as unknown as typeof fetch, 'https://x/api')
    expect(r.revision).toBe(4)
    expect((f.mock.calls[0] as unknown[])[1]).toMatchObject({ headers: { Authorization: `Bearer ${'t'.repeat(32)}` } })
  })
  it('non-JSON success body (e.g. dev server returning source) becomes an unavailable error', async () => {
    const f = (async () => new Response('import __vite', { status: 200 })) as unknown as typeof fetch
    await expect(readCloud('t', f, 'https://x')).rejects.toMatchObject({ kind: 'unavailable' })
  })
  it('maps 401 to auth and 409 to conflict', async () => {
    const mk = (status: number) => (async () => new Response(JSON.stringify({ error: 'e' }), { status })) as unknown as typeof fetch
    await expect(readCloud('t', mk(401), 'https://x')).rejects.toMatchObject({ kind: 'auth' })
    await expect(writeCloud('t', [], 1, mk(409), 'https://x')).rejects.toMatchObject({ kind: 'conflict' })
  })
})

describe('按证券身份匹配（6.2）', () => {
  it('ndx:NVDA 找得到存成 us:NVDA 的条目，hk:700 找得到 hk:00700；切换不会再加出第二条', () => {
    const l = [item('NVDA'), item('00700', 'hk')]
    expect(hasCandidate(l, 'ndx', 'NVDA')).toBe(true)
    expect(hasCandidate(l, 'hk', '700')).toBe(true)
    expect(findCandidate(l, 'adr:NVDA')).toBe(l[0])
    expect(toggleCandidate(l, 'ndx', 'NVDA', '2026-12-01T00:00:00.000Z').map(i => `${i.market}:${i.code}:${isArchived(i)}`)).toEqual(['us:NVDA:true', 'hk:00700:false'])
    expect(codes(removeCandidate(l, 'hk', '0700.HK'))).toEqual(['NVDA'])
    expect(setCandidateNote(l, 'adr', 'NVDA', '看数据中心')[0].note).toBe('看数据中心')
    const r = { at: '2026-11-01T00:00:00.000Z', action: 'watch' as const, why: 'a', wrong: 'b', nextCheck: '2027-01-01' }
    expect(addDecision(l, 'ndx', 'NVDA', r)[0].decisions).toEqual([r])
  })
  it('新加入的条目存规范代码', () => {
    expect(toggleCandidate([], 'hk', '700', '2026-12-01T00:00:00.000Z')).toEqual([{ market: 'hk', code: '00700', addedAt: '2026-12-01T00:00:00.000Z' }])
  })
  it('合并出的长备注编辑时不被截短到 500 字，但不能再变长', () => {
    const long = 'x'.repeat(800)
    const l = [{ ...item('A'), note: long }]
    expect(setCandidateNote(l, 'us', 'A', `${long}yyy`)[0].note).toHaveLength(800)
  })
  it('首次连接云端按身份合并：本机 ndx:NVDA 不会追加到云端 us:NVDA 后面', () => {
    expect(mergeCandidates([item('NVDA')], [item('NVDA', 'ndx'), item('5', 'hk')]).map(i => `${i.market}:${i.code}`)).toEqual(['us:NVDA', 'hk:00005'])
  })
  it('合并保留归档：云端旧数据不能把本机已归档项救活；较晚的恢复可以盖过较早的归档', () => {
    const archived = { ...item('A'), archivedAt: '2026-12-10T00:00:00.000Z', archiveReason: 'sold' as const, archiveUpdatedAt: '2026-12-10T00:00:00.000Z' }
    const kept = mergeCandidates([item('A')], [archived])
    expect(kept[0]).toMatchObject({ archivedAt: archived.archivedAt, archiveReason: 'sold' })
    const restored = { ...item('A'), archiveUpdatedAt: '2026-12-11T00:00:00.000Z' }
    expect(isArchived(mergeCandidates([archived], [restored])[0])).toBe(false)
    const laterCloud = { ...archived, archiveUpdatedAt: '2026-12-12T00:00:00.000Z', archivedAt: '2026-12-12T00:00:00.000Z' }
    expect(mergeCandidates([laterCloud], [restored])[0].archivedAt).toBe(laterCloud.archivedAt)
  })
  it('本机缓存是 v1 写法时读出即升级并写回；再读不再改写', () => {
    localStorage.setItem(CANDIDATES_KEY, JSON.stringify([item('NVDA', 'ndx'), item('700', 'hk'), item('NVDA', 'us')]))
    const first = loadLocal()
    expect(first.map(i => `${i.market}:${i.code}`)).toEqual(['us:NVDA', 'hk:00700'])
    expect(JSON.parse(localStorage.getItem(CANDIDATES_KEY) ?? 'null')).toEqual(first)
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    expect(loadLocal()).toEqual(first)
    expect(setItem).not.toHaveBeenCalled()
    setItem.mockRestore()
  })
  it('云端读到 v1 时升级；写入带 schemaVersion 2', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ schemaVersion: 1, items: [item('NVDA'), item('NVDA', 'ndx')] }), { status: 200, headers: { 'X-Revision': '3' } }))
    expect((await readCloud('t'.repeat(32), f as never, '/x')).items).toEqual([item('NVDA')])
    const put = vi.fn(async () => new Response('{"ok":true}', { status: 200 }))
    await writeCloud('t'.repeat(32), [item('NVDA')], 3, put as never, '/x')
    expect(JSON.parse(String(((put.mock.calls[0] as unknown[])[1] as RequestInit).body))).toEqual({ schemaVersion: 2, items: [item('NVDA')] })
  })
})
