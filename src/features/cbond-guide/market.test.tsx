import { describe, expect, it } from 'vitest'
import { breakdownSentence, rowYearAgo } from './market'
import type { Market } from './types'

type Row = Market['history'][number]

describe('市场位置：拆开看双低值', () => {
  const history: Row[] = [
    ['2025-12-05', 131.45, 29.84, 170.13, 398],
    ['2026-06-01', 135.28, 42.07, 195.72, 323],
    ['2026-12-07', 123.68, 65.19, 197.73, 312],
  ]

  it('一年前取目标日之前最近的交易日，超过 30 天就不算', () => {
    expect(rowYearAgo(history)?.[0]).toBe('2025-12-05')
    expect(rowYearAgo(history.slice(1))).toBeNull()
  })

  it('价格跌、溢价率涨时，说清双低值涨来自溢价率，以及为什么溢价率被动变高', () => {
    const text = breakdownSentence(history)!
    expect(text).toContain('价格中位数从 131.5 元跌到 123.7 元')
    expect(text).toContain('转股溢价率从 29.8% 涨到 65.2%')
    expect(text).toContain('几乎都来自溢价率')
    expect(text).toContain('正股跌得更多')
  })

  it('价格主导时不提溢价率被动变高；不足一年不说', () => {
    const text = breakdownSentence([['2025-12-05', 110, 30, 140, 300], ['2026-12-07', 130, 31, 161, 300]])!
    expect(text).toContain('主要来自价格')
    expect(text).not.toContain('正股跌得更多')
    expect(breakdownSentence([['2026-06-01', 110, 30, 140, 300], ['2026-12-07', 130, 31, 161, 300]])).toBeNull()
  })
})
