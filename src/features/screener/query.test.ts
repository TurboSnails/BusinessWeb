import { describe, expect, it } from 'vitest'
import { DEFAULT_COLS, parseScreenerQuery, writeScreenerQuery } from './query'

describe('选股器网址', () => {
  it('条件、排序、列、比较名单可以往返', () => {
    const parsed = parseScreenerQuery(new URLSearchParams('f=revenue.gt.1e10~netMargin.gt.0.15~revenueYoY.gt.0.1&sort=-revenue&cols=revenue,netMargin,roe&cmp=US.NVDA,US.AMD,US.INTC&page=2&q=nvidia'))
    expect(parsed.filters).toEqual([
      { key: 'revenue', op: 'gt', a: 1e10 },
      { key: 'netMargin', op: 'gt', a: 0.15 },
      { key: 'revenueYoY', op: 'gt', a: 0.1 },
    ])
    expect(parsed.cols).toEqual(['revenue', 'netMargin', 'roe'])
    expect(parsed.cmp).toEqual(['US.NVDA', 'US.AMD', 'US.INTC'])
    expect(parsed.page).toBe(2)
    const again = parseScreenerQuery(writeScreenerQuery(parsed))
    expect(again).toEqual(parsed)
  })

  it('未开放的估值条件被忽略', () => {
    const parsed = parseScreenerQuery(new URLSearchParams('f=pe.lt.20~revenue.gt.1e10&sort=-pe'))
    expect(parsed.filters).toEqual([{ key: 'revenue', op: 'gt', a: 1e10 }])
    expect(parsed.ignored).toEqual(['pe'])
    expect(parsed.sort).toBe('-revenue')
  })

  it('缺省列与排序', () => {
    const parsed = parseScreenerQuery(new URLSearchParams())
    expect(parsed.cols).toEqual(DEFAULT_COLS)
    expect(parsed.sort).toBe('-revenue')
    expect(parsed.page).toBe(1)
    expect(parsed.sector).toEqual([])
  })
})
