import { describe, expect, it } from 'vitest'
import { allMarkets, dayBands, headline } from './markets'
import { localParts } from '../../../scripts/lib/trading-calendar.mjs'

const states = (iso: string) => Object.fromEntries(allMarkets(new Date(iso)).map(m => [m.name, m.state]))

describe('三地开盘状态', () => {
  it('复用格式化器时仍按传入日期判断夏令时，不混用交易所时区', () => {
    const winter = new Date('2026-01-05T14:30:00Z')
    const summer = new Date('2026-07-06T14:30:00Z')
    expect(localParts(winter, 'America/New_York').time).toBe('09:30')
    expect(localParts(summer, 'Asia/Hong_Kong').time).toBe('22:30')
    expect(localParts(summer, 'America/New_York').time).toBe('10:30')
    expect(localParts(winter, 'America/New_York').time).toBe('09:30')
  })
  it('北京时间周二上午 10 点：A 股、港股开着，美股没开', () => {
    const s = allMarkets(new Date('2026-12-29T02:00:00Z'))
    expect(s.map(m => m.state === 'open')).toEqual([true, true, false])
    expect(headline(new Date('2026-12-29T02:00:00Z')).open).toBe(true)
  })
  it('北京时间周二晚上 11 点：只有美股开着', () => {
    expect(allMarkets(new Date('2026-12-29T15:00:00Z')).map(m => m.state === 'open')).toEqual([false, false, true])
  })
  it('周六三地都没开', () => {
    expect(Object.values(states('2026-12-26T15:00:00Z'))).not.toContain('open')
    expect(headline(new Date('2026-12-26T15:00:00Z')).open).toBe(false)
  })
  it('元旦休市', () => {
    expect(allMarkets(new Date('2027-01-01T02:00:00Z')).map(m => m.state)).not.toContain('open')
    expect(allMarkets(new Date('2027-01-01T15:00:00Z')).map(m => m.state)).not.toContain('open')
  })
  it('一天的时段条都落在 0 点到 24 点之间，先后不重叠', () => {
    for (const market of ['cn', 'hk', 'us'] as const) {
      const bands = dayBands(market, new Date('2026-12-29T02:00:00Z'))
      expect(bands.length).toBeGreaterThan(0)
      bands.forEach((b, i) => {
        expect(b.from).toBeGreaterThanOrEqual(0)
        expect(b.to).toBeLessThanOrEqual(100)
        expect(b.to).toBeGreaterThan(b.from)
        if (i) expect(b.from).toBeGreaterThanOrEqual(bands[i - 1].to)
      })
    }
  })
})
