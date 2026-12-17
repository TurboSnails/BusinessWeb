import { describe, expect, it } from 'vitest'
import { companyCodeHits, deepInvestHits, mergeDeepHits, investGroupOf, titleMatches } from './deepSearch'
import type { SiteIndex, SiteIndexEntry } from '../site-search/types'

const e = (id: string, t: string, k: SiteIndexEntry['k'], c: string, extra: Partial<SiteIndexEntry> = {}): SiteIndexEntry => ({ id, u: id, t, k, c, ...extra })
const index: SiteIndex = {
  version: 1, generatedAt: '', clusters: [], edges: [], text: [],
  entries: [
    e('/market-mood', '开盘啦', 'page', 'third-party'),
    e('/market-mood/lhb', '龙虎榜', 'tab', 'other', { up: 0, p: 'lhb' }),
    e('/ai/x', '龙虎榜 AI', 'ai', 'ai-lab'),
    e('/notes/a', '龙虎榜笔记', 'note', 'etf-notes'),
    e('/life/y', '龙虎榜日记', 'tab', 'other'),
  ],
}

describe('投资内深层搜索', () => {
  it('按簇或父条目判断投资归属，站外条目为 null', () => {
    expect(investGroupOf(index.entries[1], index.entries)).toBe('third-party')
    expect(investGroupOf(index.entries[3], index.entries)).toBe('funds')
    expect(investGroupOf(index.entries[2], index.entries)).toBeNull()
    expect(investGroupOf(index.entries[4], index.entries)).toBeNull()
  })

  it('标题命中算精确，拼音首字母也算；已在入口组的地址被排除', () => {
    expect(titleMatches('龙虎榜', '龙虎榜笔记')).toBe(true)
    expect(titleMatches('lhb', '龙虎榜', 'lhb')).toBe(true)
    expect(titleMatches('暗池', '龙虎榜')).toBe(false)
    const hits = deepInvestHits('龙虎榜', index, new Set(['/notes/a']))
    expect(hits.map(h => h.path)).toEqual(['/market-mood/lhb'])
    expect(hits[0]).toMatchObject({ parent: '开盘啦', strong: true, where: '市场观察 · A 股复盘' })
  })

  it('不再有 80 条隐含上限，去重后返回全部真实命中', () => {
    const many: SiteIndex = { ...index, entries: Array.from({ length: 130 }, (_, i) => e('/notes/' + i, '龙虎榜 ' + i, 'note', 'etf-notes')) }
    expect(deepInvestHits('龙虎榜', many, new Set())).toHaveLength(130)
    expect(deepInvestHits('龙虎榜', many, new Set(), 5)).toHaveLength(5)
  })

  it('精确证券代码直达公司研究页，美股同代码只留一条，不认部分匹配', () => {
    const companies = [
      { c: 'TSM', n: '台积电', m: 'adr' as const, p: 'tjd' },
      { c: 'AVGO', n: '博通', m: 'us' as const }, { c: 'AVGO', n: '博通', m: 'ndx' as const },
      { c: 'TSMC', n: '别家', m: 'cn' as const },
    ]
    expect(companyCodeHits('tsm', companies).map(h => h.path)).toEqual(['/research-notes/adr/TSM'])
    expect(companyCodeHits('AVGO', companies)).toHaveLength(1)
    expect(companyCodeHits('ts', companies)).toEqual([])
    expect(companyCodeHits('tsm', null)).toEqual([])
    expect(companyCodeHits('700', [{ m: 'hk', c: '00700', n: '腾讯' }])[0].path).toBe('/research-notes/hk/00700')
    const [code] = companyCodeHits('TSM', companies)
    const merged = mergeDeepHits([code], [{ ...code, title: '重复' }, { path: '/x', title: 'x', kind: '页签', where: '', strong: false }])
    expect(merged.map(h => h.path)).toEqual(['/research-notes/adr/TSM', '/x'])
  })
})
