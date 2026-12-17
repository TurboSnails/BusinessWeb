import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { sentiment } from './sentiment'
import type { Datasets, Market, Metric } from './types'

const root = resolve(process.cwd(), 'public/data')
const load = (name: string): unknown => JSON.parse(readFileSync(resolve(root, `${name}.json`), 'utf8'))

const day = '2026-12-17'

const real = (): Datasets => ({
  'us-market-data': load('us-market-data'),
  'cn-market-data': load('cn-market-data'),
  'macro-hk': load('macro-hk'),
  'index-history': load('index-history'),
})

function assertMetric(m: Metric, dayCap: string) {
  expect(m.label.length).toBeGreaterThan(0)
  expect(m.unit.length).toBeGreaterThan(0)
  expect(m.source.length).toBeGreaterThan(0)
  expect(['日', '周', '月', '季']).toContain(m.frequency)
  expect(m.note.length).toBeGreaterThan(0)
  expect(m.note).not.toMatch(/买入|卖出|加仓|减仓|建议持有/)
  expect(m.points.length).toBeGreaterThan(0)
  expect(m.points.length).toBeLessThanOrEqual(120)
  for (let i = 1; i < m.points.length; i++) {
    expect(m.points[i]![0] > m.points[i - 1]![0]).toBe(true)
  }
  expect(new Set(m.points.map(p => p[0])).size).toBe(m.points.length)
  for (const [d, v] of m.points) {
    expect(d).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(d <= dayCap).toBe(true)
    expect(Number.isFinite(v)).toBe(true)
  }
  if (m.url !== undefined) expect(m.url).toMatch(/^https?:\/\//)
}

describe('sentiment 真实库四市场', () => {
  const data = real()

  it.each<[Market, number, string[]]>([
    ['us', 3, ['CNN 恐惧与贪婪指数', 'VIX（Cboe）', 'AAII 散户多空差']],
    ['qqq', 3, ['CNN 恐惧与贪婪指数', 'VIX（Cboe）', 'AAII 散户多空差']],
    ['cn', 3, ['涨跌停家数差', '封板率', '股指期权成交量 PCR']],
    ['hk', 2, ['恒指十年高点回撤', '恒指近20日年化波动']],
  ])('%s 返回可核验代理且不超过 3 项', (market, n, labels) => {
    const rows = sentiment(market, data, day)
    expect(rows).toHaveLength(n)
    expect(rows.map(r => r.label)).toEqual(labels)
    for (const m of rows) assertMetric(m, day)
    for (const m of rows) {
      expect(m.note).toMatch(/不作|不是|只|代理|阈值/)
    }
  })

  it('us/qqq 明确美国全市场口径且末值可核', () => {
    const us = sentiment('us', data, day)
    const qqq = sentiment('qqq', data, day)
    expect(us.map(m => [m.label, m.points.at(-1)])).toEqual(qqq.map(m => [m.label, m.points.at(-1)]))
    expect(us.every(m => /美国全市场/.test(m.note))).toBe(true)
    const fg = us.find(m => m.label.startsWith('CNN'))!
    expect(fg.points.at(-1)).toEqual(['2026-12-17', 25])
    expect(fg.unit).toBe('分')
    const vix = us.find(m => m.label.startsWith('VIX'))!
    expect(vix.points.at(-1)![0]).toBe('2026-12-16')
    expect(vix.points.at(-1)![1]).toBeCloseTo(23.77)
    const spread = us.find(m => m.label.includes('多空差'))!
    expect(spread.unit).toBe('百分点')
    expect(spread.points.at(-1)).toEqual(['2026-12-16', 39.2 - 40.2])
  })

  it('cn 涨跌停差为同日相减且不把缺失当 0', () => {
    const rows = sentiment('cn', data, day)
    const diff = rows.find(m => m.label === '涨跌停家数差')!
    expect(diff.points.at(-1)).toEqual(['2026-12-17', 48 - 8])
    const seal = rows.find(m => m.label === '封板率')!
    expect(seal.points.at(-1)).toEqual(['2026-12-17', 64])
    const pcr = rows.find(m => m.label === '股指期权成交量 PCR')!
    expect(pcr.points.at(-1)![1]).toBeCloseTo(0.72)
  })

  it('hk 回撤末值与源一致，波动为正', () => {
    const rows = sentiment('hk', data, day)
    const dd = rows.find(m => m.label.includes('回撤'))!
    expect(dd.points.at(-1)).toEqual(['2026-12-14', 33.77])
    const vol = rows.find(m => m.label.includes('波动'))!
    expect(vol.points.at(-1)![1]).toBeGreaterThan(0)
  })
})

describe('sentiment 校验与拒绝', () => {
  it('非法观测日返回空', () => {
    expect(sentiment('us', real(), '2026-02-30')).toEqual([])
    expect(sentiment('cn', real(), 'bad')).toEqual([])
  })

  it('拒绝未来 asOf / 未来点 / 错误 calendar', () => {
    const base = load('us-market-data') as Record<string, unknown>
    expect(sentiment('us', { 'us-market-data': { ...base, asOf: '2026-12-18' } }, day)).toEqual([])
    expect(sentiment('us', { 'us-market-data': { ...base, calendar: 'cn' } }, day)).toEqual([])
    expect(sentiment('us', { 'us-market-data': { ...base, status: 'failed' } }, day)).toEqual([])

    const clipped = sentiment('us', { 'us-market-data': base }, '2026-12-10')
    for (const m of clipped) {
      expect(m.points.every(([d]) => d <= '2026-12-10')).toBe(true)
      expect(m.points.at(-1)![0] <= '2026-12-10').toBe(true)
    }
  })

  it('乱值与缺失不补零；多空只在同日配对', () => {
    const rows = sentiment('us', {
      'us-market-data': {
        schemaVersion: 1,
        asOf: '2026-12-16',
        calendar: 'us',
        status: 'complete',
        series: {
          fearGreed: {
            name: 'CNN', unit: '分', frequency: '日频', source: 'https://www.cnn.com/markets/fear-and-greed',
            history: [
              ['2026-12-14', 30],
              ['2026-12-15', null],
              ['2026-12-16', 101],
              ['2026-12-16', 22],
              ['2026-02-30', 50],
            ],
          },
          vixDaily: {
            name: 'VIX', unit: '点', frequency: '日频', source: 'https://cdn.cboe.com/x',
            history: [['2026-12-15', 0], ['2026-12-16', 18]],
          },
          retailBull: {
            name: 'bull', unit: '%', frequency: '周频', source: 'https://www.aaii.com/sentimentsurvey',
            history: [['2026-12-09', 40], ['2026-12-16', 45]],
          },
          retailBear: {
            name: 'bear', unit: '%', frequency: '周频', source: 'https://www.aaii.com/sentimentsurvey',
            history: [['2026-12-02', 30], ['2026-12-16', 35]],
          },
        },
      },
    }, day)
    const fg = rows.find(m => m.label.startsWith('CNN'))!
    expect(fg.points).toEqual([['2026-12-14', 30], ['2026-12-16', 22]])
    const vix = rows.find(m => m.label.startsWith('VIX'))!
    expect(vix.points).toEqual([['2026-12-16', 18]])
    const spread = rows.find(m => m.label.includes('多空'))!
    expect(spread.points).toEqual([['2026-12-16', 10]])
  })

  it('cn 一侧缺失不记差；身份冲突整包空', () => {
    const ok = load('cn-market-data') as Record<string, unknown>
    expect(sentiment('cn', { 'cn-market-data': { ...ok, calendar: 'us' } }, day)).toEqual([])
    const rows = sentiment('cn', {
      'cn-market-data': {
        asOf: '2026-12-17', calendar: 'cn', status: 'complete',
        series: {
          cnLimitUp: { unit: '家', frequency: '日频', source: 'https://quote.eastmoney.com/ztb/', history: [['2026-12-16', 10], ['2026-12-17', 20]] },
          cnLimitDown: { unit: '家', frequency: '日频', source: 'https://quote.eastmoney.com/ztb/', history: [['2026-12-16', 3]] },
          cnSealRate: { unit: '%', frequency: '日频', source: 'https://quote.eastmoney.com/ztb/', history: [['2026-12-17', 55]] },
          cnOptionPcr: { unit: '倍', frequency: '日频', source: 'http://www.cffex.com.cn/sj/hqsj/rtj/', history: [['2026-12-17', 0.9]] },
        },
      },
    }, day)
    expect(rows.find(m => m.label === '涨跌停家数差')!.points).toEqual([['2026-12-16', 7]])
  })

  it('每项最多 120 点且升序', () => {
    const history = Array.from({ length: 150 }, (_, i) => {
      const d = new Date(Date.UTC(2025, 0, 1 + i))
      return [d.toISOString().slice(0, 10), 20 + (i % 10)]
    })
    const rows = sentiment('us', {
      'us-market-data': {
        asOf: history.at(-1)![0], calendar: 'us', status: 'complete',
        series: {
          fearGreed: { unit: '分', frequency: '日频', source: 'https://www.cnn.com/markets/fear-and-greed', history },
        },
      },
    }, history.at(-1)![0] as string)
    expect(rows).toHaveLength(1)
    expect(rows[0]!.points).toHaveLength(120)
    assertMetric(rows[0]!, history.at(-1)![0] as string)
  })

  it('港股无可靠源时返回空', () => {
    expect(sentiment('hk', {}, day)).toEqual([])
    expect(sentiment('hk', { 'macro-hk': { asOf: day, calendar: 'us', status: 'complete', series: {} } }, day)).toEqual([])
  })
})
