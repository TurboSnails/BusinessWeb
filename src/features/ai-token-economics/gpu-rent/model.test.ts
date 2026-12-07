import { describe, expect, it } from 'vitest'
import { beijingTime } from './format'
import { quote } from './fixtures'
import { change30d, cloudQuotes, defaultQuote, hourlyLabel, priceLadder, trendSeries } from './model'
import type { History } from './types'

describe('GPU 租价模型', () => {
  it('优先取现货中位，样本太少就取新兴云的按需价', () => {
    const market = quote({ id: 'market', value: 3, n: 12 })
    const neo = quote({ id: 'neo', value: 2, kind: 'neocloud', pricingModel: 'on_demand' })
    const spot = quote({ id: 'spot', value: 1, kind: 'hyperscaler', pricingModel: 'spot' })
    expect(defaultQuote(priceLadder([market, neo, spot], 'H100'))).toEqual(market)
    expect(defaultQuote(priceLadder([{ ...market, n: 2 }, neo, spot], 'H100'))).toEqual(neo)
    expect(defaultQuote(priceLadder([spot], 'H100'))).toBeUndefined()
  })

  it('从同一序列里找 30 天可比报价，缺失和样本不足不污染涨跌幅', () => {
    const current = quote({ id: 'vast', value: 2.5 })
    expect(change30d(current, [
      ['2026-11-06', 'vast', 2, 21], ['2026-11-07', 'vast', 0, null], ['2026-11-07', 'other', 1, null],
    ])).toEqual({ percent: 25, dollars: 0.5, baselineDate: '2026-11-06' })
    expect(change30d(current, [['2026-11-08', 'vast', 2, 12]])).toBeNull()
    expect(change30d(current, [['2026-10-01', 'vast', 2, 12]])).toBeNull()
    expect(change30d(current, [['2026-11-07', 'vast', 2, 2]])).toBeNull()
    expect(change30d(current, [['2026-11-07', 'vast', null, null]])).toBeNull()
    expect(change30d(undefined, [])).toBeNull()
  })

  it('按可比较的单价排序，排除无效值和第三方指数，型号精确匹配', () => {
    const a = quote({ id: 'a', model: 'B200', value: 4 })
    const b = quote({ id: 'b', model: 'B200', value: 7, kind: 'hyperscaler', pricingModel: 'on_demand' })
    const ladder = priceLadder([
      b, a, quote({ id: 'missing', model: 'B200', value: 0 }),
      quote({ id: 'index', model: 'B200', value: 2, kind: 'index' }),
      quote({ id: 'different', model: 'GB200', value: 3 }),
    ], 'B200')
    expect(ladder).toEqual([a, b])
    expect(cloudQuotes(ladder)).toEqual([b])
  })

  it('TPU 用芯片小时，过滤单位不匹配的报价和历史点', () => {
    const tpu = quote({ id: 'tpu', model: 'TPU_v7', value: 9, unit: 'chip_hour', kind: 'tpu', pricingModel: 'on_demand' })
    const wrong = quote({ id: 'wrong', model: 'TPU_v7', value: 1 })
    const history: History = { schemaVersion: 1, series: { wrong, tpu }, rows: [['2026-11-07', 'wrong', 1, null],
      ['2026-11-07', 'tpu', 8, null], ['2026-11-08', 'tpu', null, null]] }
    expect(hourlyLabel('TPU_v7')).toBe('每芯片小时')
    expect(hourlyLabel('H100')).toBe('每 GPU 小时')
    expect(priceLadder([wrong, tpu], 'TPU_v7')).toEqual([tpu])
    expect(trendSeries('TPU_v7', history, [tpu]).map(line => line.points.map(point => point.v))).toEqual([[8, null, 9]])
  })
})

it('北京时间跨日时仍给出准确的本地日期和相对时间', () => {
  expect(beijingTime('2026-12-07T11:02:00Z', Date.parse('2026-12-07T14:05:00Z'))).toBe('12 月 7 日 19:02（3 小时前）')
  expect(beijingTime('2026-12-07T16:45:00Z', Date.parse('2026-12-07T17:04:00Z'))).toBe('12 月 8 日 00:45（不到 1 小时前）')
})
