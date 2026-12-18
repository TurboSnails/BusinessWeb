import { describe, expect, it } from 'vitest'
import fixture from './__fixtures__/week.sample.json'
import { parseFinanceNews } from './parse'

describe('财经热点数据解析', () => {
  it('解析合法样例并建立条目和事件索引', () => {
    const view = parseFinanceNews(fixture)
    expect(view.items).toHaveLength(30)
    expect(view.events).toHaveLength(28)
    expect(view.itemsById.get('wscn:article:1001')?.title).toContain('微软')
    expect(view.eventsById.get('wscn:article:1001')?.itemIds).toHaveLength(3)
  })

  it('缺少条目列表时抛出结构错误', () => {
    const invalid = { ...fixture } as Record<string, unknown>
    delete invalid.items
    expect(() => parseFinanceNews(invalid)).toThrow(/缺少条目或事件列表/)
  })

  it('拒绝非网页链接和失效的事件引用', () => {
    const badUrl = structuredClone(fixture)
    badUrl.items[0].url = 'javascript:alert(1)'
    expect(() => parseFinanceNews(badUrl)).toThrow(/url/)
    const badEvent = structuredClone(fixture)
    badEvent.events[0].itemIds[0] = 'missing'
    expect(() => parseFinanceNews(badEvent)).toThrow(/缺少对应条目/)
  })
})
