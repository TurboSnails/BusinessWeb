import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Datasets, Metric, Reading } from './types'
import { qqqReadings } from './qqq'
import { usReadings } from './us'

const root = resolve(process.cwd(), 'public/data')
const load = (name: string): unknown => JSON.parse(readFileSync(resolve(root, `${name}.json`), 'utf8'))

const realData = (): Datasets => ({
  'index-history': load('index-history'),
  'us-market-data': load('us-market-data'),
  'macro-us': load('macro-us'),
})

const byId = (rows: Reading[], id: string) => rows.find(r => r.id === id)!

function assertMetric(m: Metric) {
  expect(m.label.length).toBeGreaterThan(0)
  expect(m.unit.length).toBeGreaterThan(0)
  expect(m.source.length).toBeGreaterThan(0)
  expect(['日', '周', '月', '季']).toContain(m.frequency)
  expect(m.points.length).toBeGreaterThan(0)
  expect(m.points.length).toBeLessThanOrEqual(120)
  for (let i = 1; i < m.points.length; i++) {
    expect(m.points[i]![0] >= m.points[i - 1]![0]).toBe(true)
  }
}

function assertReading(r: Reading) {
  expect([...r.state].length).toBeGreaterThanOrEqual(2)
  expect([...r.state].length).toBeLessThanOrEqual(7)
  expect(r.observation.length).toBeGreaterThan(0)
  expect(r.counter.length).toBeGreaterThan(0)
  expect(r.to.startsWith('/')).toBe(true)
  expect(r.observation + r.counter).not.toMatch(/；|标普500|spxEarnings|spxPe/)
  for (const m of r.metrics) assertMetric(m)
}

describe('qqqReadings · 真实夹具', () => {
  it('返回四维且不 throw', () => {
    const rows = qqqReadings(realData())
    expect(rows.map(r => r.id)).toEqual(['valuation', 'macro', 'liquidity', 'earnings'])
    for (const r of rows) assertReading(r)
  })

  it('估值用 ndx.agg 滚动与远期，独立时标覆盖率方法，不用标普分位', () => {
    const v = byId(qqqReadings(realData()), 'valuation')
    expect(v.state).toBe('仅报读数')
    expect(v.metrics[0]!.label).toMatch(/滚动PE/)
    expect(v.metrics[1]!.label).toMatch(/远期PE/)
    const rollDate = v.metrics[0]!.points.at(-1)![0]
    const fwdDate = v.metrics[1]!.points.at(-1)![0]
    expect(rollDate).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(fwdDate).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    // 远期序列应有独立历史点（fpe）或至少有汇总日
    expect(v.metrics[1]!.points.length).toBeGreaterThanOrEqual(1)
    expect(v.observation).toMatch(/覆盖/)
    expect(v.observation).toMatch(/市值加权调和平均|成分股/)
    expect(v.observation + v.counter + v.state).not.toMatch(/标普|分位约|≥80%/)
    const {agg} = (realData()['index-history'] as { indexes: { ndx: { agg: {ttm: number; fwd: number} } } }).indexes.ndx
    expect(v.metrics[0]!.points.at(-1)![1]).toBeCloseTo(agg.ttm, 1)
    expect(v.metrics[1]!.points.at(-1)![1]).toBeCloseTo(agg.fwd, 1)
    expect(v.to).toBe('/invest/index-valuation')
  })

  it('宏观复用 usReadings 宏观维', () => {
    const data = realData()
    const q = byId(qqqReadings(data), 'macro')
    const u = usReadings(data).find(r => r.id === 'macro')!
    expect(q).toEqual(u)
  })

  it('流动性用纳指 CFTC 两序列', () => {
    const r = byId(qqqReadings(realData()), 'liquidity')
    expect(r.metrics[0]!.label).toMatch(/纳指.*杠杆|杠杆.*纳指/)
    expect(r.metrics.some(m => /资管/.test(m.label))).toBe(true)
    expect(r.metrics[0]!.points.length).toBe(120)
    expect(['杠杆净多', '杠杆净空', '杠杆为零']).toContain(r.state)
    expect(r.to).toBe('/monitor?tab=us-market&view=liquidity')
  })

  it('盈利资料不足且不冒充标普，带验证线索', () => {
    const r = byId(qqqReadings(realData()), 'earnings')
    expect(r.state).toBe('资料不足')
    expect(r.metrics).toEqual([])
    expect(r.observation).toMatch(/纳指/)
    expect(r.observation).toMatch(/不用标普|不.*标普/)
    expect(r.counter).toMatch(/验证线索|FactSet|盈利/)
  })
})

describe('qqqReadings · 错误夹具', () => {
  it('缺源不 throw', () => {
    const rows = qqqReadings({})
    expect(rows).toHaveLength(4)
    expect(byId(rows, 'valuation').state).toBe('资料不足')
    expect(byId(rows, 'liquidity').state).toBe('资料不足')
    expect(byId(rows, 'earnings').state).toBe('资料不足')
    expect(byId(rows, 'valuation').metrics).toEqual([])
    expect(byId(rows, 'liquidity').metrics).toEqual([])
  })

  it('有远期无滚动时不以远期顶替主判断', () => {
    const rows = qqqReadings({
      'index-history': {
        indexes: {
          ndx: {
            fpe: [['2026-12-01', 17]],
            agg: { date: '2026-12-17', fwd: 17, fwdCovered: 1, fwdCount: 100, ttm: null, ttmCovered: null, total: 100, got: 100 },
          },
        },
      },
    })
    const v = byId(rows, 'valuation')
    expect(v.state).toBe('资料不足')
    expect(v.metrics).toEqual([])
    expect(v.observation).toMatch(/滚动PE/)
  })

  it('非法日期与空值不转0', () => {
    const rows = qqqReadings({
      'index-history': {
        indexes: {
          ndx: {
            fpe: [['2026-02-30', 20], ['2026-12-01', null]],
            agg: { date: 'bad', fwd: 17, ttm: 25, ttmCovered: 0.9, fwdCovered: 1, total: 100, got: 100 },
          },
        },
      },
      'us-market-data': {
        series: {
          cftcNdxLev: { unit: '%', frequency: '周频', source: 'https://publicreporting.cftc.gov/x', history: [['2026-12-14', ''], ['2026-12-07', -1]] },
        },
      },
    })
    expect(byId(rows, 'valuation').state).toBe('资料不足')
    const liq = byId(rows, 'liquidity')
    expect(liq.metrics[0]!.points).toEqual([['2026-12-07', -1]])
  })
})
