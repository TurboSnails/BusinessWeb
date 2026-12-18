import { describe, expect, it } from 'vitest'
import fixture from './__fixtures__/week.sample.json'
import { DEFAULT_FILTER, filterEvents, filterFromSearch, filterToSearch, groupByDay } from './filters'
import { parseFinanceNews } from './parse'
import { matchOwner } from './relevance'

const view = parseFinanceNews(fixture)

describe('财经热点筛选', () => {
  it('默认筛选不写入 URL，完整筛选可往返恢复', () => {
    expect(filterToSearch(DEFAULT_FILTER).toString()).toBe('')
    const original = { market: 'us', category: 'company', theme: 'ai', mine: true, q: '微软', asset: 'equity', signal: 'hot' } as const
    expect(filterFromSearch(filterToSearch(original))).toEqual(original)
    expect(filterFromSearch(new URLSearchParams('market=bad&mine=0'))).toEqual(DEFAULT_FILTER)
  })

  it('与我相关只保留命中作者组合的事件', () => {
    const events = filterEvents(view, { ...DEFAULT_FILTER, mine: true })
    expect(events.length).toBeGreaterThan(0)
    for (const event of events) {
      expect(event.itemIds.some(id => matchOwner(view.itemsById.get(id)!).length)).toBe(true)
    }
  })

  it('市场、主类、题材、资产与关键词可以组合筛选', () => {
    const events = filterEvents(view, { ...DEFAULT_FILTER, market: 'us', category: 'company', theme: 'ai', asset: 'equity', q: '微软' })
    expect(events.map(event => event.id)).toEqual(['wscn:article:1001'])
  })

  it('无匹配结果返回空数组，按天分组日期倒序', () => {
    expect(filterEvents(view, { ...DEFAULT_FILTER, q: '绝不存在的关键词' })).toEqual([])
    const groups = groupByDay(view.events)
    expect(groups[0].day).toBe('2026-12-18')
    expect(groups.at(-1)?.day).toBe('2026-12-12')
    expect(groups[0].events[0].id).toBe('wscn:article:1001')
  })
})
