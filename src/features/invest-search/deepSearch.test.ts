import { describe, expect, it } from 'vitest'
import { deepInvestHits, investGroupOf, titleMatches } from './deepSearch'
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
})
