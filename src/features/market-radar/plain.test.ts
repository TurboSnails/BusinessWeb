import { describe, expect, it } from 'vitest'
import { radarFixture } from './fixture'
import { plainRadar } from './plain'
import type { RadarForwardStats } from './types'

const base = radarFixture()
const stats = (fwd12: number | null, neg12: number | null, months = 100): RadarForwardStats => ({ months, episodes: 9, independent: 9, fwd12, neg12, maxDd12: -0.1 })
const withStats = (hotOld: number, midOld: number) => radarFixture({
  current: { ...base.current, heat: 'hot' },
  backtest: { ...base.backtest, heatStats: [
    { heat: 'hot', all: stats(0.1, 0.2), before2000: stats(hotOld, 0.02), since2000: stats(0.0493, 0.314) },
    { heat: 'mid', all: stats(0.1, 0.2), before2000: stats(midOld, 0.2), since2000: stats(0.13, 0.17) },
  ] },
})

describe('市场雷达大白话卡片', () => {
  it('冷热和五个方面都换成一句话；得分到三分之一才说好坏', () => {
    const dims = base.current.dimensions.map(d => ({ ...d, score: { valuation: -0.5, crowding: -2 / 3, earnings: 1, trading: 0.2, liquidity: null }[d.id] ?? null }))
    const plain = plainRadar(radarFixture({ current: { ...base.current, heat: 'hot', dimensions: dims } }))
    expect(plain.title).toBe('美股现在偏热')
    expect(plain.rows.map(r => r.label + r.word)).toEqual(['价格偏贵', '买的人已经很多', '公司赚钱在变多', '走势一般', '市场上的钱暂时没有数据'])
    expect(plainRadar(radarFixture({ current: { ...base.current, heat: null } })).title).toBe('数据没到齐，先不下结论')
  })

  it('历史一句话用 2000 年以来的数；以前方向相反时说清不能靠它买卖', () => {
    expect(plainRadar(withStats(0.19, 0.12)).history).toBe('2000 年以来，偏热以后的一年，标普平均涨 4.9%，有 31% 的时候是跌的。不冷不热时平均涨 13.0%。但 2000 年以前正好反过来，所以不能靠它买卖。')
    expect(plainRadar(withStats(0.05, 0.12)).history).not.toContain('反过来')
    expect(plainRadar(radarFixture({ backtest: { ...base.backtest, heatStats: [] } })).history).toBeNull()
  })
})
