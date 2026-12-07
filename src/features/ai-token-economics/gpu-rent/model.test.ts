import { describe, expect, it } from 'vitest'
import { beijingTime } from './format'
import { historyFixture, latestFixture, quote } from './fixtures'
import * as model from './model'
import { change30d, cloudQuotes, defaultQuote, hourlyLabel, priceLadder, trendSeries } from './model'
import { historySchema, type History } from './types'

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

  it('同一报价的存档范围通过解析后保留，最新报价可以接进同一条线', () => {
    const runpod = latestFixture.series[1]
    const line = trendSeries('H100', historySchema.parse(historyFixture), [runpod]).find(item => item.key === runpod.id)
    expect(line).toMatchObject({ gapDays: 3, gapDaysUntil: { t: '2026-10-15', days: 100 } })
    expect(line?.points.at(-1)).toMatchObject({ t: '2026-12-07', v: 3.10 })
  })

  it('独立的存档线不会混入同厂商不同口径的实时报价', () => {
    const lines = trendSeries('H100', historySchema.parse(historyFixture), latestFixture.series)
    const archive = lines.find(line => line.label === 'vast.ai H100 存档报价下限')
    expect(archive).toMatchObject({ hidden: false, gapDaysUntil: { t: '2025-11-15' } })
    expect(archive?.points.map(point => point.v)).toEqual([1.90, 1.73, 1.80])
    const live = lines.find(line => line.key === latestFixture.series[0].id)
    expect(live?.hidden).toBe(true)
    expect(live?.gapDaysUntil).toBeUndefined()
  })

  it.each(['market', 'neocloud', 'hyperscaler', 'index'] as const)('默认打开 %s 中有效报价时间跨度最长的一条', kind => {
    const short = quote({ id: 'a', value: 2, kind, pricingModel: 'on_demand' })
    const long = { ...short, id: 'z' }
    const history: History = { schemaVersion: 1, series: { a: short, z: long }, rows: [
      ['2023-01-01', 'a', null, null], ['2026-11-01', 'a', 3, null], ['2026-12-01', 'a', 2, null],
      ['2025-06-01', 'z', 4, null], ['2026-12-01', 'z', 2, null],
    ] }
    expect(trendSeries('H100', history, []).filter(line => !line.hidden).map(line => line.key)).toEqual(['z'])
  })

  it('指数组默认打开点数最多的一条：每日指数优先于跨度更长的月度转录', () => {
    const monthly = quote({ id: 'monthly', value: 2, kind: 'index', pricingModel: 'monthly_min' })
    const daily = { ...monthly, id: 'daily', pricingModel: 'composite' }
    const rows: History['rows'] = [
      ['2025-04-01', 'monthly', 4.9, null], ['2025-09-01', 'monthly', 4.5, null], ['2026-11-01', 'monthly', 4.1, null],
      ...Array.from({ length: 10 }, (_, i) => [`2026-06-${String(i + 10)}`, 'daily', 5 + i / 10, null] as History['rows'][number]),
    ]
    const history: History = { schemaVersion: 1, series: { monthly, daily }, rows }
    expect(trendSeries('H100', history, []).filter(line => !line.hidden).map(line => line.key)).toEqual(['daily'])
  })

  it('有 SemiAnalysis 每日综合指数时，长期文案用它，并给出近半年涨跌幅', () => {
    const composite = quote({ id: 'semianalysis:H100:-:composite:-', value: 3.53, source: 'semianalysis', kind: 'index', pricingModel: 'composite', variant: null, label: 'SemiAnalysis H100 现货与合约综合指数' })
    const history: History = { schemaVersion: 1, series: { [composite.id]: composite }, rows: [
      ['2023-10-10', composite.id, 8.75, null], ['2026-06-07', composite.id, 3.0, null], ['2026-12-07', composite.id, 3.53, null],
    ] }
    expect(model.longTrendSummary(trendSeries('H100', history, []))).toBe(
      '把多家报价汇在一起的 H100 租价指数（SemiAnalysis），2023 年 10 月每小时 $8.75，到 2026 年 12 月是 $3.53，便宜了 60%；近半年又涨了 18%（从 $3.00 到 $3.53）。')
  })

  it('长期文案用市场和新兴云里最长的线，近半年可以和长期方向相反', () => {
    const summary = model.longTrendSummary(trendSeries('H100', historyFixture, latestFixture.series))
    expect(summary).toMatch(/RunPod H100 社区云.*2024 年 8 月.*\$3.29.*2026 年 12 月.*\$3.10.*便宜了 6%.*近半年又涨/)
    expect(model.longTrendSummary(trendSeries('H200', historyFixture, latestFixture.series))).toBeNull()
  })

  it('半年附近没有可比报价时，只说已知的长线变化', () => {
    const market = quote({ id: 'market', value: 2, label: '市场中位价' })
    const history: History = { schemaVersion: 1, series: { market }, rows: [
      ['2023-12-01', 'market', 4, null], ['2024-01-01', 'market', 0, null],
      ['2024-06-01', 'market', null, null], ['2024-12-01', 'market', 2, null],
    ] }
    const summary = model.longTrendSummary(trendSeries('H100', history, []))
    expect(summary).toMatch(/2023 年 12 月.*\$4.00.*2024 年 12 月.*\$2.00.*便宜了 50%/)
    expect(summary).not.toContain('半年')
    const short = { ...history, rows: history.rows.slice(1) }
    expect(model.longTrendSummary(trendSeries('H100', short, []))).toBeNull()
  })

  it('一年前的单价取 365 天前前后 20 天内最近的可比点', () => {
    const current = quote({ id: 'market', value: 2 })
    expect(model.priceOneYearAgo(current, [
      ['2025-12-04', 'market', 3, 10], ['2025-12-09', 'market', 4, 10], ['2025-12-07', 'market', 5, 2],
      ['2025-12-07', 'other', 1, null],
    ])).toBe(4)
    expect(model.priceOneYearAgo(current, [['2025-12-27', 'market', 4, null]])).toBe(4)
    expect(model.priceOneYearAgo(current, [['2025-12-28', 'market', 4, null]])).toBeNull()
    expect(model.priceOneYearAgo(undefined, [])).toBeNull()
  })
})

it('北京时间跨日时仍给出准确的本地日期和相对时间', () => {
  expect(beijingTime('2026-12-07T11:02:00Z', Date.parse('2026-12-07T14:05:00Z'))).toBe('12 月 7 日 19:02（3 小时前）')
  expect(beijingTime('2026-12-07T16:45:00Z', Date.parse('2026-12-07T17:04:00Z'))).toBe('12 月 8 日 00:45（不到 1 小时前）')
})
