import { describe, expect, it } from 'vitest'
import { cheapOnes, isCheap, libraryPlain, type LibraryItem } from './libraryPlain'

const make = (rating: string, kind: LibraryItem['kind'], n: number): LibraryItem[] => Array.from({ length: n }, () => ({ rating, kind }))

describe('公司库大白话', () => {
  it('优先关注的结论全都早于最新财报时直接说出来', () => {
    const p = libraryPlain([...make('优先关注', 'stale', 5), ...make('条件关注', 'stale', 40), ...make('条件关注', 'unknown', 10), ...make('条件关注', 'ok', 4), ...make('观察', 'stale', 9)], '港股')
    expect(p.title).toBe('港股公司库里，值得先看的有 5 家，但结论都是出新财报以前写的')
    expect(p.rows.map(r => r.word)).toEqual(['5 家，结论都旧了', '54 家，40 家结论旧了、10 家分不清新旧', '没有'])
    expect(p.tone).toBe('bad')
    expect(p.action).toContain('不要照着买')
  })

  it('一部分旧、全都新、一家没有，各说各的', () => {
    expect(libraryPlain([...make('优先关注', 'stale', 1), ...make('优先关注', 'ok', 2)], '沪深').title).toBe('沪深公司库里，值得先看的有 3 家，其中 1 家的结论是出新财报以前写的')
    const fresh = libraryPlain(make('优先关注', 'ok', 2), '美股非标普')
    expect([fresh.title, fresh.rows[0].word, fresh.tone]).toEqual(['美股非标普公司库里，值得先看的有 2 家', '2 家，结论都算进了最新财报', 'mid'])
    const none = libraryPlain(make('观察', 'ok', 3), '标普 500')
    expect([none.title, none.rows[0].word, none.rows[0].tone]).toEqual(['标普 500 公司库里，目前没有优先关注的公司', '没有', 'missing'])
  })

  it('便宜价：往上的空间至少是往下的两倍；缺价、币种不同、报价没核实都不算', () => {
    const usd = (value: number, high?: number) => ({ status: 'ok' as const, value, ...(high ? { high } : {}), currency: 'USD' as const })
    const at = (price: number, extra = {}) => isCheap({ scenarios: [{ name: '悲观', price: usd(100) }, { name: '基准', price: usd(160) }], marketRefresh: { price, currency: 'USD', ...extra } })
    expect([at(90), at(120), at(121), at(160), at(200)]).toEqual([true, true, false, false, false])
    expect(at(90, { currency: 'HKD' })).toBe(false)
    expect(at(90, { tradability: 'unverified' })).toBe(false)
    expect(isCheap({ scenarios: [{ name: '悲观', price: { status: 'missing', value: null, currency: 'USD' } }, { name: '基准', price: usd(160) }], marketRefresh: { price: 90, currency: 'USD' } })).toBe(false)
  })

  it('便宜价只数「优先关注」「条件关注」两组，并说清结论新不新', () => {
    const items: LibraryItem[] = [{ rating: '条件关注', kind: 'stale', cheap: true }, { rating: '优先关注', kind: 'ok', cheap: true }, { rating: '观察', kind: 'ok', cheap: true }, { rating: '条件关注', kind: 'ok' }]
    expect(cheapOnes(items)).toHaveLength(2)
    expect(libraryPlain(items, '沪深').rows[2]).toEqual({ id: 'cheap', label: '其中股价跌到便宜价的', word: '2 家，1 家结论旧了', tone: 'bad' })
  })
})
