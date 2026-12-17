// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DecisionRecord } from '../candidates/validation'
import type { Book, Review } from './types'
import { KEY, loadBook, parseBook, saveBook } from './storage'

const decision = (over: Partial<DecisionRecord> = {}): DecisionRecord => ({
  at: '2026-10-20T08:00:00.000Z',
  action: 'watch',
  why: '续约稳定，现金回款与利润匹配',
  wrong: '半年报毛利率同比下降 5 个百分点以上',
  nextCheck: '2027-04-30',
  ...over,
})

const review = (over: Partial<Review> = {}): Review => ({
  at: '2026-11-01T00:00:00.000Z',
  subject: { market: 'us', code: 'PEP', decision: decision() },
  verdict: 'supported',
  execution: 'followed',
  mistakes: [],
  evidence: '毛利率持平，续约进度符合预期',
  lesson: '',
  ...over,
})

const book = (reviews: Review[] = [review()]): Book => ({ version: 1, reviews })

beforeEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('KEY', () => {
  it('使用约定私有键', () => {
    expect(KEY).toBe('rn-decision-quality-v1')
  })
})

describe('parseBook', () => {
  it('空账本与合法复盘往返', () => {
    expect(parseBook(JSON.stringify({ version: 1, reviews: [] }))).toEqual({ version: 1, reviews: [] })
    const ok = book()
    expect(parseBook(JSON.stringify(ok))).toEqual(ok)
  })

  it('允许候选校验同款非标准代码（未识别证券仍可保存）', () => {
    const odd = book([review({
      subject: { market: 'adr', code: 'BRK^=B', decision: decision() },
    })])
    expect(parseBook(JSON.stringify(odd)).reviews[0].subject.code).toBe('BRK^=B')
    const dotted = book([review({
      subject: { market: 'us', code: 'FOO.BAR-1', decision: decision() },
    })])
    expect(parseBook(JSON.stringify(dotted)).reviews[0].subject.code).toBe('FOO.BAR-1')
  })

  it('损坏 JSON / 未知字段 / 非法嵌套键抛中文 Error', () => {
    expect(() => parseBook('{')).toThrow(/合法 JSON/)
    expect(() => parseBook(JSON.stringify({ version: 1, reviews: [], extra: 1 }))).toThrow(/未知字段/)
    expect(() => parseBook(JSON.stringify(book([review({ subject: { market: 'us', code: 'PEP', decision: decision(), extra: 1 } as Review['subject'] })])))).toThrow(/未知字段|决策记录/)
    expect(() => parseBook(`{"version":1,"reviews":[{"at":"2026-11-01T00:00:00.000Z","subject":{"market":"us","code":"PEP","decision":${JSON.stringify(decision())}},"verdict":"supported","execution":"followed","mistakes":[],"evidence":"有证据","lesson":"","constructor":1}]}`)).toThrow(/非法键|未知字段/)
  })

  it('拒绝非法市场、代码、非 ISO at、早于决策的 at', () => {
    expect(() => parseBook(JSON.stringify(book([review({ subject: { market: 'jp' as 'us', code: '7203', decision: decision() } })])))).toThrow(/市场/)
    expect(() => parseBook(JSON.stringify(book([review({ subject: { market: 'us', code: '坏 代码', decision: decision() } })])))).toThrow(/代码/)
    expect(() => parseBook(JSON.stringify(book([review({ at: '2026-11-01T00:00:00Z' })])))).toThrow(/ISO/)
    expect(() => parseBook(JSON.stringify(book([review({ at: '2026-10-19T00:00:00.000Z' })])))).toThrow(/早于决策/)
  })

  it('复用 validDecisionRecord：空白 why / 未知决策字段失败', () => {
    expect(() => parseBook(JSON.stringify(book([review({
      subject: { market: 'us', code: 'PEP', decision: decision({ why: '  ' }) },
    })])))).toThrow(/决策记录/)
    expect(() => parseBook(JSON.stringify(book([review({
      subject: { market: 'us', code: 'PEP', decision: { ...decision(), extra: 1 } as DecisionRecord },
    })])))).toThrow(/决策记录/)
  })

  it('检查 verdict/execution、错误标签不重复、evidence/lesson 边界', () => {
    expect(() => parseBook(JSON.stringify(book([review({ verdict: 'ok' as Review['verdict'] })])))).toThrow(/结论/)
    expect(() => parseBook(JSON.stringify(book([review({ execution: 'ok' as Review['execution'] })])))).toThrow(/执行/)
    expect(() => parseBook(JSON.stringify(book([review({ mistakes: ['thesis', 'thesis'] })])))).toThrow(/重复/)
    expect(() => parseBook(JSON.stringify(book([review({ evidence: '' })])))).toThrow(/证据/)
    expect(() => parseBook(JSON.stringify(book([review({ evidence: 'x'.repeat(601) })])))).toThrow(/证据/)
    expect(() => parseBook(JSON.stringify(book([review({ lesson: 'x'.repeat(301) })])))).toThrow(/教训/)
  })

  it('拒绝仅空白证据与必填时的空白教训', () => {
    expect(() => parseBook(JSON.stringify(book([review({ evidence: '   ' })])))).toThrow(/证据/)
    expect(() => parseBook(JSON.stringify(book([review({ evidence: '\n\t' })])))).toThrow(/证据/)
    expect(() => parseBook(JSON.stringify(book([review({ verdict: 'refuted', lesson: '  ' })])))).toThrow(/教训/)
    expect(() => parseBook(JSON.stringify(book([review({ execution: 'deviated', lesson: '\t' })])))).toThrow(/教训/)
    expect(() => parseBook(JSON.stringify(book([review({ mistakes: ['size'], lesson: ' \n ' })])))).toThrow(/教训/)
  })

  it('偏离、有错误或证伪时 lesson 必填；否则可空', () => {
    expect(() => parseBook(JSON.stringify(book([review({ verdict: 'refuted', lesson: '' })])))).toThrow(/教训/)
    expect(() => parseBook(JSON.stringify(book([review({ execution: 'deviated', lesson: '' })])))).toThrow(/教训/)
    expect(() => parseBook(JSON.stringify(book([review({ mistakes: ['timing'], lesson: '' })])))).toThrow(/教训/)
    expect(parseBook(JSON.stringify(book([review({
      verdict: 'refuted', execution: 'deviated', mistakes: ['thesis'], lesson: '仓位过大且假设失效',
    })]))).reviews[0].lesson).toBe('仓位过大且假设失效')
    expect(parseBook(JSON.stringify(book([review({ lesson: '' })]))).reviews[0].lesson).toBe('')
  })

  it('仅 pending 必须有 followUp（历史日可导入）；非法日历日拒绝', () => {
    expect(() => parseBook(JSON.stringify(book([review({ verdict: 'pending' })])))).toThrow(/跟进日/)
    expect(() => parseBook(JSON.stringify(book([review({ verdict: 'pending', followUp: '2026-2-01' })])))).toThrow(/跟进日/)
    expect(() => parseBook(JSON.stringify(book([review({ verdict: 'pending', followUp: '2026-02-30' })])))).toThrow(/跟进日/)
    expect(parseBook(JSON.stringify(book([review({
      verdict: 'pending', followUp: '2020-01-02', evidence: '尚无新证据', lesson: '',
    })]))).reviews[0].followUp).toBe('2020-01-02')
    expect(() => parseBook(JSON.stringify(book([review({ followUp: '2027-01-01' })])))).toThrow(/跟进日/)
  })

  it('拒绝不合法的原定复查日（如 2026-02-30）', () => {
    expect(() => parseBook(JSON.stringify(book([review({
      subject: { market: 'us', code: 'PEP', decision: decision({ nextCheck: '2026-02-30' }) },
    })])))).toThrow(/原定复查日/)
  })

  it('拒绝同一 subjectId + at 的重复评估', () => {
    const a = review()
    const b = review({ evidence: '另一份证据说明文字' })
    expect(() => parseBook(JSON.stringify(book([a, b])))).toThrow(/复盘重复/)
    const later = review({ at: '2026-11-02T00:00:00.000Z', evidence: '隔日再评的证据' })
    expect(parseBook(JSON.stringify(book([a, later]))).reviews).toHaveLength(2)
  })

  it('超过 2000 条或超过 2 MiB 被拒', () => {
    const tooMany = book(Array.from({ length: 2001 }, (_, i) => review({
      at: new Date(Date.UTC(2026, 10, 1, 0, 0, 0, i)).toISOString(),
      evidence: `证据 ${i}`,
    })))
    expect(() => parseBook(JSON.stringify(tooMany))).toThrow(/2000/)
    const fat = JSON.stringify(book([review({ evidence: '证'.repeat(500) })]))
    const padded = fat + ' '.repeat(2 * 1024 * 1024)
    expect(() => parseBook(padded)).toThrow(/2 MiB/)
  })
})

describe('loadBook / saveBook', () => {
  it('缺失返回空账本；写入后可读；备份往返', () => {
    expect(loadBook()).toEqual({ raw: null, book: { version: 1, reviews: [] } })
    const raw = saveBook(book(), null)
    expect(localStorage.getItem(KEY)).toBe(raw)
    expect(loadBook()).toEqual({ raw, book: book() })
    expect(parseBook(raw)).toEqual(book())
  })

  it('乐观冲突拒写且不覆盖；重复评估与坏数据不落盘', () => {
    const raw = saveBook(book(), null)
    expect(() => saveBook(book([review({ evidence: '另一条证据文本' })]), null)).toThrow(/冲突/)
    expect(localStorage.getItem(KEY)).toBe(raw)
    const dup = book([review(), review({ evidence: '同标的同时间第二条' })])
    expect(() => saveBook(dup, raw)).toThrow(/复盘重复/)
    expect(localStorage.getItem(KEY)).toBe(raw)
    expect(() => saveBook({ version: 2 as 1, reviews: [] }, raw)).toThrow()
    expect(localStorage.getItem(KEY)).toBe(raw)
    const next = book([review({ evidence: '更新后的证据说明' })])
    const raw2 = saveBook(next, raw)
    expect(loadBook()).toEqual({ raw: raw2, book: next })
  })

  it('本机损坏原文：load 抛错；parse 抛中文 Error', () => {
    localStorage.setItem(KEY, '{坏')
    expect(() => loadBook()).toThrow(/合法 JSON/)
    expect(() => parseBook('{坏')).toThrow(/合法 JSON/)
  })

  it('存储不可用时读写均抛中文 Error', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied')
    })
    expect(() => loadBook()).toThrow(/读取失败/)
    vi.restoreAllMocks()
    vi.spyOn(Storage.prototype, 'getItem').mockReturnValue(null)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota')
    })
    expect(() => saveBook(book(), null)).toThrow(/写入失败/)
  })

  it('不读写其他键、不碰候选数据', () => {
    localStorage.setItem('rn-candidates', '[]')
    localStorage.setItem('plan2026', 'keep')
    saveBook(book(), null)
    expect(localStorage.getItem('rn-candidates')).toBe('[]')
    expect(localStorage.getItem('plan2026')).toBe('keep')
    expect(localStorage.getItem(KEY)).toBeTruthy()
  })
})
