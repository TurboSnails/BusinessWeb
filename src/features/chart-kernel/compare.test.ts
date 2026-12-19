// 叠加比较（design 第 4.3 节）的合成数据测试；开关在 sources.ts 默认关，这里只测纯函数。
import { describe, expect, it } from 'vitest'
import {
  CROSS_MARKET_INTRADAY_NOTE, alignCompare, alignKey, alignUnitOf, compareBase, compareGuard, toPercent,
} from './compare'
import type { KBar } from './indicators/types'

const bar = (date: string, c: number, tz = 'Asia/Shanghai'): KBar => {
  // 当地 0 点对应的 UTC 秒：上海 +8、纽约按 −5（冬令时）
  const offset = tz === 'Asia/Shanghai' || tz === 'Asia/Hong_Kong' ? 8 : -5
  const t = Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)) / 1000 - offset * 3600
  return { t, o: c, h: c, l: c, c, v: 1 }
}

describe('对齐键', () => {
  it('日线按交易所当地日期；周线 ISO 年周；月线 YYYY-MM', () => {
    const b = bar('2026-01-02', 1)
    expect(alignKey(b.t, 'Asia/Shanghai', 'day')).toBe('2026-01-02')
    expect(alignKey(b.t, 'Asia/Shanghai', 'week')).toBe('2026-W01')
    expect(alignKey(bar('2024-12-30', 1).t, 'Asia/Shanghai', 'week')).toBe('2025-W01')
    expect(alignKey(b.t, 'Asia/Shanghai', 'month')).toBe('2026-01')
    expect(alignUnitOf('1d')).toBe('day')
    expect(alignUnitOf('5m')).toBe('intraday')
  })
})

describe('主标的 sh600519 × 比较标的 hk00700', () => {
  const main = ['2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05', '2026-03-06'].map((d, i) => bar(d, 100 + i))
  // 港股 03-04 休市；03-07 是主标的没有的日期（丢弃）
  const cmp = ['2026-02-27', '2026-03-02', '2026-03-03', '2026-03-05', '2026-03-06', '2026-03-07'].map((d, i) => bar(d, 50 + i, 'Asia/Hong_Kong'))
  const aligned = alignCompare(main, 'Asia/Shanghai', cmp, 'Asia/Hong_Kong', 'day')

  it('休市不前向填充：03-04 没有点；主标的没有的日期丢弃', () => {
    expect(aligned.closes).toEqual([51, 52, null, 53, 54])
    expect(aligned.closes).toHaveLength(main.length)
  })

  it('休市处读数取上一个交易日的收盘与日期', () => {
    expect(aligned.lastSeen[2]).toEqual({ close: 52, t: cmp[2].t })
  })

  it('基准：≤ 主标的可见区间第一天的最近一个交易日', () => {
    expect(compareBase(aligned, '2026-03-04')).toEqual({ base: 52, late: false })
    expect(compareBase(aligned, '2026-03-02')).toEqual({ base: 51, late: false })
    // 可见区间起点早于比较标的第一根：从第一根开始并标上市晚于区间起点
    expect(compareBase(aligned, '2026-01-01')).toEqual({ base: 50, late: true })
  })

  it('换算为相对基准的涨跌幅', () => {
    const pct = toPercent(aligned.closes, 51)
    expect(pct[0]).toBeCloseTo(0)
    expect(pct[1]).toBeCloseTo(1 / 51)
    expect(pct[2]).toBeNull()
    expect(toPercent([1, null], 0)).toEqual([null, null])
  })
})

describe('分钟周期跨市场', () => {
  it('分钟周期只允许同一市场；日线可跨市场', () => {
    expect(compareGuard(true, 'us', ['hk'])).toEqual({ ok: false, reason: CROSS_MARKET_INTRADAY_NOTE })
    expect(compareGuard(true, 'us', ['us', 'us'])).toEqual({ ok: true })
    expect(compareGuard(false, 'us', ['hk', 'cn'])).toEqual({ ok: true })
  })
})
