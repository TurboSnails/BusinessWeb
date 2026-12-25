import { describe, expect, it } from 'vitest'
import type { HeatmapStock } from './IndexHeatmap'
import { heatmapLead } from './heatmapLead'

const stock = (i: number, change: number | null, sector = 'Finance', quoteTime: string | undefined = '2026-12-24 13:00:01'): HeatmapStock =>
  ({ ticker: `T${i}`, code: `T${i}`, name: `T${i}`, sector, close: 10, change, marketCap: 100, quoteTime })
const many = (n: number, change: number, sector?: string) => Array.from({ length: n }, (_, i) => stock(i, change, sector))

describe('热力图最上面的一句话', () => {
  it('数涨跌家数，说清哪天、哪个行业强弱', () => {
    const lead = heatmapLead('美股', '标普500', [...many(16, 1, 'Finance'), ...many(4, -2, 'Energy Minerals')])!
    expect(lead.title).toBe('美股 12 月 24 日：大多数在涨，20 只里涨了 16 只')
    expect(lead.rows.map(r => r.word)).toEqual(['涨 0.4%', '金融，涨 1.0%', '能源矿产，跌 2.0%'])
  })
  it('各种多少都有对应的说法', () => {
    const say = (up: number, down: number) => heatmapLead('A股', '中证500', [...many(up, 1), ...many(down, -1)])!.title.split('：')[1]
    expect([say(12, 8), say(10, 10), say(8, 12), say(2, 18)]).toEqual(['涨的多一些，20 只里涨了 12 只', '涨的和跌的差不多，20 只里涨了 10 只', '跌的多一些，20 只里跌了 12 只', '大多数在跌，20 只里跌了 18 只'])
  })
  it('没有报价时间的不算，数据太少就不说', () => {
    expect(heatmapLead('美股', '标普500', many(20, 1).map(s => ({ ...s, quoteTime: undefined })))).toBeNull()
    expect(heatmapLead('美股', '标普500', many(5, 1))).toBeNull()
    expect(heatmapLead('美股', '标普500', many(20, 0))).toBeNull()
  })
})
