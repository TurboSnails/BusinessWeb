import { describe, expect, it } from 'vitest'
import { buildExploreGraph, COMPANY_CLUSTER, selectSeeds, SEEDS_PER_PAGE } from './model'
import type { SiteIndex } from '../site-search/types'
import type { CompanyIndexEntry } from '../../data/siteMap'

const index: SiteIndex = {
  version: 1,
  generatedAt: '2026-12-01',
  clusters: [{ id: 'third', label: '三方平台' }, { id: 'book', label: '规则与书' }, { id: 'research', label: '研究一家公司' }],
  entries: [
    { id: '/market-mood', u: '/market-mood', t: '开盘啦', k: 'page', c: 'third' },
    { id: '/market-mood/lhb', u: '/market-mood/lhb', t: '龙虎榜', k: 'tab', c: 'third', up: 0 },
    { id: '/first-book', u: '/first-book', t: '我的书', k: 'page', c: 'book' },
    { id: '/first-book/read/a.md', u: '/first-book/read/a.md', t: '第1章 龙头', k: 'chapter', c: 'book', up: 2 },
    { id: '/research-notes', u: '/research-notes', t: '公司研究', k: 'page', c: 'research' },
  ],
  edges: [[3, 1]],
  text: [],
}
const companies: CompanyIndexEntry[] = [
  { c: '00700', n: '腾讯控股', m: 'hk', p: 'txkg', q: 'tengxunkonggu' },
  { c: 'AAPL', n: 'Apple', m: 'us' },
]

describe('buildExploreGraph', () => {
  const g = buildExploreGraph(index, companies)
  it('合并站点条目与公司库，公司挂到公司研究页', () => {
    expect(g.nodes).toHaveLength(7)
    expect(g.byPath.get('/research-notes/hk/00700')?.cluster).toBe(COMPANY_CLUSTER)
    expect(g.neighbors.get('/research-notes')?.has('/research-notes/hk/00700')).toBe(true)
    expect(g.clusters.map(c => c.id)).toContain(COMPANY_CLUSTER)
  })
  it('层级边与索引边都在，且不重复', () => {
    expect(g.neighbors.get('/market-mood/lhb')).toEqual(new Set(['/market-mood', '/first-book/read/a.md']))
    const keys = g.edges.map(e => [e.source, e.target].sort().join('|'))
    expect(new Set(keys).size).toBe(keys.length)
  })
})

describe('selectSeeds', () => {
  const g = buildExploreGraph(index, companies)
  it('全景轮流取每个团，页面在前', () => {
    const { visible } = selectSeeds(g, index, { query: '', cluster: '', focus: '', page: 0 })
    expect(visible.slice(0, 4).map(n => n.cluster)).toEqual(['third', 'book', 'research', COMPANY_CLUSTER])
  })
  it('搜索同时命中条目和公司（拼音）', () => {
    expect(selectSeeds(g, index, { query: '龙', cluster: '', focus: '', page: 0 }).filtered.map(n => n.path)).toEqual(['/market-mood/lhb', '/first-book/read/a.md'])
    expect(selectSeeds(g, index, { query: 'txkg', cluster: '', focus: '', page: 0 }).filtered.map(n => n.path)).toEqual(['/research-notes/hk/00700'])
  })
  it('聚焦：自己在第一位，后面是一层关联', () => {
    const s = selectSeeds(g, index, { query: '', cluster: '', focus: '/market-mood/lhb', page: 0 })
    expect(s.focused?.title).toBe('龙虎榜')
    expect(s.visible.map(n => n.path)).toEqual(['/market-mood/lhb', '/market-mood', '/first-book/read/a.md'])
  })
  it('团筛选与分页上限', () => {
    expect(selectSeeds(g, index, { query: '', cluster: 'book', focus: '', page: 0 }).filtered.map(n => n.path)).toEqual(['/first-book', '/first-book/read/a.md'])
    const many: SiteIndex = { ...index, entries: Array.from({ length: 200 }, (_, i) => ({ id: `/p${i}`, u: `/p${i}`, t: `页${i}`, k: 'page' as const, c: 'third' })), edges: [] }
    const s = selectSeeds(buildExploreGraph(many, []), many, { query: '', cluster: '', focus: '', page: 5 })
    expect(s.pageCount).toBe(3)
    expect(s.visible).toHaveLength(200 - SEEDS_PER_PAGE * 2)
  })
})
