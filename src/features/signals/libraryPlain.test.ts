import { describe, expect, it } from 'vitest'
import { libraryPlain, type LibraryItem } from './libraryPlain'

const make = (rating: string, kind: LibraryItem['kind'], n: number): LibraryItem[] => Array.from({ length: n }, () => ({ rating, kind }))

describe('公司库大白话', () => {
  it('优先关注的结论全都早于最新财报时直接说出来', () => {
    const p = libraryPlain([...make('优先关注', 'stale', 5), ...make('条件关注', 'stale', 40), ...make('条件关注', 'unknown', 10), ...make('条件关注', 'ok', 4), ...make('观察', 'stale', 9)])
    expect(p.title).toBe('值得先看的有 5 家，但结论都是出新财报以前写的')
    expect(p.rows.map(r => r.word)).toEqual(['5 家，5 家结论旧了', '54 家，40 家结论旧了、10 家分不清新旧'])
    expect(p.tone).toBe('bad')
    expect(p.action).toContain('不要照着买')
  })

  it('一部分旧、全都新、一家没有，各说各的', () => {
    expect(libraryPlain([...make('优先关注', 'stale', 1), ...make('优先关注', 'ok', 2)]).title).toBe('值得先看的有 3 家，其中 1 家的结论是出新财报以前写的')
    const fresh = libraryPlain(make('优先关注', 'ok', 2))
    expect([fresh.title, fresh.rows[0].word, fresh.tone]).toEqual(['值得先看的有 2 家', '2 家，结论都算进了最新财报', 'mid'])
    const none = libraryPlain(make('观察', 'ok', 3))
    expect([none.title, none.rows[0].word, none.rows[0].tone]).toEqual(['现在没有一家值得优先看', '没有', 'missing'])
  })
})
