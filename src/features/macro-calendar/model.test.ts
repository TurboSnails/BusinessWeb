import { describe, expect, it } from 'vitest'
import { aheadLine, dropUntimedTwins, filterFromSearch, filterToSearch, groupDays, parseMacroCalendar, splitNear, surprise, topAhead, withUnit, type MacroItem } from './model'

const item = (over: Partial<MacroItem>): MacroItem => ({
  id: 'x', kind: 'data', at: '2026-12-18T13:30:00Z', day: '2026-12-18', timeKnown: true, country: '美国', region: 'us',
  title: 'CPI', importance: 3, unit: '%', actual: null, forecast: null, previous: null, revised: null, url: null, manual: false, note: null, ...over,
})

describe('宏观数据日历', () => {
  it('校验数据：缺字段报错，未知地区归到其他', () => {
    const body = { fetchedAt: '2026-12-18T00:00:00Z', window: { from: '2026-12-11', to: '2027-01-22' }, status: 'ok', items: [{ ...item({}), region: 'mars' }] }
    expect(parseMacroCalendar(body).items[0].region).toBe('other')
    expect(() => parseMacroCalendar({ ...body, items: [{ ...item({}), title: '' }] })).toThrow(/items\[0\]\.title/)
  })

  it('同一天同一个数据写了两遍时，只留有时间的那条', () => {
    const items = [
      item({ id: 'timed', title: '四季度GDP同比' }),
      item({ id: 'untimed', title: '四季度GDP同比', timeKnown: false }),
      item({ id: 'other-day', title: '四季度GDP同比', timeKnown: false, day: '2026-12-20', at: '2026-12-20T04:00:00Z' }),
      item({ id: 'other-country', title: '四季度GDP同比', timeKnown: false, country: '英国', region: 'uk' }),
    ]
    expect(dropUntimedTwins(items).map(i => i.id)).toEqual(['timed', 'other-day', 'other-country'])
  })

  it('接下来含今天、按时间正序，时间待定排在当天最后；已公布按天倒序', () => {
    const items = [
      item({ id: 'a', day: '2026-12-17', at: '2026-12-17T01:00:00Z' }),
      item({ id: 'b', day: '2026-12-18', at: '2026-12-18T04:02:00Z', timeKnown: false }),
      item({ id: 'c', day: '2026-12-18', at: '2026-12-18T13:30:00Z' }),
      item({ id: 'd', day: '2026-12-16', at: '2026-12-16T01:00:00Z' }),
    ]
    const up = groupDays(items, { view: 'upcoming', region: 'all', level: 'all' }, '2026-12-18')
    expect(up.map(g => [g.day, g.items.map(i => i.id)])).toEqual([['2026-12-18', ['c', 'b']]])
    const past = groupDays(items, { view: 'released', region: 'all', level: 'all' }, '2026-12-18')
    expect(past.map(g => g.day)).toEqual(['2026-12-17', '2026-12-16'])
  })

  it('只看重要：三星及以上（数据和事件同一标准）；地区筛选', () => {
    const items = [item({ id: 'k', importance: 3 }), item({ id: 'm', importance: 2 }), item({ id: 'e', kind: 'event', importance: 1 }), item({ id: 'b', kind: 'event', importance: 4 }), item({ id: 'j', region: 'jp' })]
    const ids = (region: 'all' | 'jp', level: 'key' | 'all') => groupDays(items, { view: 'upcoming', region, level }, '2026-12-18').flatMap(g => g.items.map(i => i.id)).sort()
    expect(ids('all', 'key')).toEqual(['b', 'j', 'k'])
    expect(ids('all', 'all')).toEqual(['b', 'e', 'j', 'k', 'm'])
    expect(ids('jp', 'key')).toEqual(['j'])
  })

  it('近十天展开，其余收起；十天内没有时展开最近一天', () => {
    const days = ['2026-12-18', '2026-12-28', '2026-12-29'].map(day => ({ day }))
    expect(splitNear(days, '2026-12-18')).toEqual({ near: days.slice(0, 2), far: days.slice(2) })
    expect(splitNear(days, '2026-11-01')).toEqual({ near: days.slice(0, 1), far: days.slice(1) })
    expect(splitNear([], '2026-12-18')).toEqual({ near: [], far: [] })
    // 已公布：日期倒着排，也按离今天多远算
    expect(splitNear([{ day: '2026-12-16' }, { day: '2026-12-01' }], '2026-12-18').near).toEqual([{ day: '2026-12-16' }])
  })

  it('最要紧的几件：只挑没公布的重要项，先比星级，再按时间列出', () => {
    const items = [
      item({ id: 'done', importance: 4, actual: '3.1' }),
      item({ id: 'old', importance: 4, day: '2026-12-17', at: '2026-12-17T01:00:00Z' }),
      item({ id: 'three-late', importance: 3, day: '2026-12-22', at: '2026-12-22T01:00:00Z' }),
      item({ id: 'three-early', importance: 3, day: '2026-12-19', at: '2026-12-19T01:00:00Z' }),
      item({ id: 'four', importance: 4, day: '2026-12-30', at: '2026-12-30T01:00:00Z' }),
      item({ id: 'two', importance: 2, day: '2026-12-18' }),
    ]
    expect(topAhead(items, '2026-12-18', 2).map(i => i.id)).toEqual(['three-early', 'four'])
    expect(topAhead(items, '2026-12-18').map(i => i.id)).toEqual(['three-early', 'three-late', 'four'])
  })

  it('卡片里的一句话不重复日期和国名', () => {
    expect(aheadLine(item({ title: '1月3日：美国第120届国会宣誓就职' }))).toBe('美国第120届国会宣誓就职')
    expect(aheadLine(item({ title: 'CPI同比', country: '韩国' }))).toBe('韩国：CPI同比')
  })

  it('公布值只比数字，不判好坏；只补百分号', () => {
    expect(surprise(item({ actual: '3.1', forecast: '2.9' }))).toBe('above')
    expect(surprise(item({ actual: '2.9', forecast: '2.9' }))).toBe('inline')
    expect(surprise(item({ actual: '-0.6', forecast: '5' }))).toBe('below')
    expect(surprise(item({ actual: '3.1', forecast: null }))).toBeNull()
    expect(withUnit('2.9', '%')).toBe('2.9%')
    expect(withUnit('18.1', '万人')).toBe('18.1')
    expect(withUnit(null, '%')).toBe('—')
  })

  it('筛选写进网址，默认值不写', () => {
    expect(filterToSearch({ view: 'upcoming', region: 'all', level: 'key' }).toString()).toBe('')
    const params = filterToSearch({ view: 'released', region: 'cn', level: 'all' })
    expect(filterFromSearch(params)).toEqual({ view: 'released', region: 'cn', level: 'all' })
    expect(filterFromSearch(new URLSearchParams('region=xx&view=zz'))).toEqual({ view: 'upcoming', region: 'all', level: 'key' })
  })
})
