import { describe, expect, it } from 'vitest'
import { prepareShard, searchEntries, searchText, snippet } from './search'
import type { SiteIndex, SiteIndexEntry } from './types'

const entries: SiteIndexEntry[] = [
  { id: '/market-mood', u: '/market-mood', t: '开盘啦', k: 'page', c: 'third', p: 'kpl', q: 'kaipanla' },
  { id: '/market-mood/lhb', u: '/market-mood/lhb', t: '龙虎榜', k: 'tab', c: 'third', s: '开盘啦 · 龙虎榜席位', p: 'lhb', q: 'longhubang', up: 0 },
  { id: '/notes/a', u: '/notes/a', t: '电力 ETF 研究', k: 'note', c: 'notes', s: '龙虎榜之外的长线逻辑', p: 'dletfyj' },
  { id: '/old', u: '/old', t: '龙虎榜旧版', k: 'page', c: 'third', a: 1 },
  { id: '/first-book/read/26.md', u: '/first-book/read/26.md', t: '第26章 公司', k: 'chapter', c: 'book' },
]
const index: Pick<SiteIndex, 'entries' | 'clusters'> = { entries, clusters: [{ id: 'third', label: '三方平台' }, { id: 'notes', label: 'ETF 笔记' }, { id: 'book', label: '规则与书' }] }

describe('searchEntries', () => {
  it('标题开头 > 摘要命中，已舍弃排最后', () => {
    expect(searchEntries('龙虎榜', index).map(h => h.entry.id)).toEqual(['/market-mood/lhb', '/notes/a', '/old'])
  })
  it('拼音首字母与全拼', () => {
    expect(searchEntries('lhb', index)[0].entry.id).toBe('/market-mood/lhb')
    expect(searchEntries('longhu', index)[0].entry.id).toBe('/market-mood/lhb')
  })
  it('多个词都要命中，可命中所属栏目名', () => {
    expect(searchEntries('三方平台 龙虎', index).map(h => h.entry.id)).toEqual(['/market-mood/lhb', '/old'])
  })
  it('空查询返回空，filter 生效', () => {
    expect(searchEntries('  ', index)).toEqual([])
    expect(searchEntries('龙虎榜', index, { filter: e => e.k === 'note' }).map(h => h.entry.id)).toEqual(['/notes/a'])
  })
})

describe('snippet', () => {
  it('命中词前后截取并标记，所有命中都标出', () => {
    const parts = snippet('前面很长的一段铺垫文字。固态电池的电解质分为硫化物和氧化物两类，固态路线还在验证。', ['固态', '电解质'], 6)
    expect(parts.filter(p => p.hit).map(p => p.text)).toEqual(['固态', '电解质', '固态'].slice(0, parts.filter(p => p.hit).length))
    expect(parts[0].text.startsWith('…')).toBe(true)
  })
  it('没有命中时返回开头', () => {
    expect(snippet('abc', ['x'])).toEqual([{ text: 'abc', hit: false }])
  })
})

describe('searchText', () => {
  const chunks = prepareShard({
    kind: 'chapter',
    chunks: [
      { e: '/first-book/read/26.md', h: '护城河', u: '/first-book/read/26.md#chapter-section-2', x: '护城河决定了公司能否长期赚钱，固态电池公司大多还没有护城河。' },
      { e: '/first-book/read/26.md', h: '估值', x: '估值只是护城河的一部分。' },
      { e: '/research-notes/cn/300750', t: '宁德时代', x: '固态电池研发进度领先，护城河来自规模。' },
    ],
  })
  const byId = new Map(entries.map(e => [e.id, e]))
  it('同一条目只留最好的一块，小节地址优先', () => {
    const hits = searchText('护城河 固态', chunks, byId)
    expect(hits.map(h => h.e)).toEqual(expect.arrayContaining(['/first-book/read/26.md', '/research-notes/cn/300750']))
    const book = hits.find(h => h.e === '/first-book/read/26.md')!
    expect(book.u).toBe('/first-book/read/26.md#chapter-section-2')
    expect(book.heading).toBe('护城河')
    expect(hits.find(h => h.e.startsWith('/research'))!.title).toBe('宁德时代')
  })
  it('少于 2 个字符不查；按最终地址排除，整篇已列出时仍保留更具体的小节', () => {
    expect(searchText('护', chunks, byId)).toEqual([])
    const afterBook = searchText('护城河', chunks, byId, { exclude: new Set(['/first-book/read/26.md']) })
    expect(afterBook.map(h => h.u)).toEqual(expect.arrayContaining(['/first-book/read/26.md#chapter-section-2', '/research-notes/cn/300750']))
    const both = new Set(['/first-book/read/26.md', '/first-book/read/26.md#chapter-section-2'])
    expect(searchText('护城河', chunks, byId, { exclude: both }).map(h => h.e)).toEqual(['/research-notes/cn/300750'])
  })
  it('小节标题里的词也算命中', () => {
    expect(searchText('估值', chunks, byId).map(h => h.heading)).toContain('估值')
  })
})
