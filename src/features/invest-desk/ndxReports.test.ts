import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Datasets } from './types'
import { ndxReports } from './ndxReports'

const root = resolve(process.cwd(), 'public/data')
const load = (name: string): unknown => JSON.parse(readFileSync(resolve(root, `${name}.json`), 'utf8'))

const real = (): Datasets => ({
  'earnings-track': load('earnings-track'),
  'index-history': load('index-history'),
})

describe('ndxReports', () => {
  it('真实夹具给出成分样本超预期读数，非指数增长，to=/earnings', () => {
    const data = real()
    const day = (data['earnings-track'] as {asOf:string}).asOf
    const memberDay = (data['index-history'] as {indexes:{ndx:{agg:{date:string}}}}).indexes.ndx.agg.date
    const r = ndxReports(data, day > memberDay ? day : memberDay)
    expect(r).toBeTruthy()
    expect(r!.id).toBe('earnings')
    expect(r!.to).toBe('/earnings')
    expect([...r!.state].length).toBeGreaterThanOrEqual(2)
    expect([...r!.state].length).toBeLessThanOrEqual(7)
    expect(r!.observation).toMatch(/不代表指数盈利增速/)
    expect(r!.observation).toMatch(/计入 \d+ 家/)
    expect(r!.metrics).toHaveLength(1)
    expect(r!.metrics[0]!.label).toMatch(/超预期/)
    // 样本至少 5
    const m = r!.observation.match(/（(\d+)\/(\d+)）/)
    expect(m).toBeTruthy()
    expect(Number(m![2])).toBeGreaterThanOrEqual(5)
    expect(r!.metrics[0].points[0][1]).toBeCloseTo(100 * Number(m![1]) / Number(m![2]), 1)
  })

  it('非法 day 或缺源返回 undefined', () => {
    expect(ndxReports(real(), '2026-13-01')).toBeUndefined()
    expect(ndxReports({}, '2026-12-17')).toBeUndefined()
    expect(ndxReports({ 'earnings-track': load('earnings-track') }, '2026-12-17')).toBeUndefined()
  })

  it('样本少于5返回 undefined，且每公司至多一次、只收美股同代码', () => {
    const tiny: Datasets = {
      'index-history': {
        indexes: {
          ndx: {
            members: [
              { code: 'AAA' },
              { code: 'BBB' },
              { code: 'CCC' },
              { code: 'DDD' },
            ],
          },
        },
      },
      'earnings-track': {
        schemaVersion: 1,
        asOf: '2026-12-10',
        events: [
          {
            market: 'us', code: 'AAA', name: 'A', date: '2026-11-01', period: null, periodEnd: null,
            forecasts: [{ asOf: '2026-10-01', eps: 1, revenue: null, currency: 'USD', source: 't', analysts: 1, revenueAnalysts: null }],
            result: { asOf: '2026-11-02', epsActual: 1.2, revenueActual: null, currency: 'USD', source: 't', revenuePeriodEnd: null },
          },
          {
            market: 'us', code: 'AAA', name: 'A', date: '2026-12-01', period: null, periodEnd: null,
            forecasts: [{ asOf: '2026-11-01', eps: 1, revenue: null, currency: 'USD', source: 't', analysts: 1, revenueAnalysts: null }],
            result: { asOf: '2026-12-02', epsActual: 0.8, revenueActual: null, currency: 'USD', source: 't', revenuePeriodEnd: null },
          },
          {
            market: 'cn', code: 'BBB', name: 'B', date: '2026-11-15', period: null, periodEnd: null,
            forecasts: [{ asOf: '2026-10-01', eps: 1, revenue: null, currency: 'CNY', source: 't', analysts: 1, revenueAnalysts: null }],
            result: { asOf: '2026-11-16', epsActual: 1.5, revenueActual: null, currency: 'CNY', source: 't', revenuePeriodEnd: null },
          },
          {
            market: 'us', code: 'ZZZ', name: 'Z', date: '2026-11-20', period: null, periodEnd: null,
            forecasts: [{ asOf: '2026-10-01', eps: 1, revenue: null, currency: 'USD', source: 't', analysts: 1, revenueAnalysts: null }],
            result: { asOf: '2026-11-21', epsActual: 1.1, revenueActual: null, currency: 'USD', source: 't', revenuePeriodEnd: null },
          },
          {
            market: 'us', code: 'CCC', name: 'C', date: '2026-11-10', period: null, periodEnd: null,
            forecasts: [{ asOf: '2026-10-01', eps: 1, revenue: null, currency: 'USD', source: 't', analysts: 1, revenueAnalysts: null }],
            result: { asOf: '2026-11-11', epsActual: null, revenueActual: null, currency: 'USD', source: 't', revenuePeriodEnd: null },
          },
        ],
      },
    }
    expect(ndxReports(tiny, '2026-12-10')).toBeUndefined()

    // 扩到 5 家美股成员且均有依据 → 有读数，AAA 只计一次（较新披露日）
    const members = ['AAA', 'BBB', 'CCC', 'DDD', 'EEE'].map(code => ({ code }))
    const mk = (code: string, date: string, actual: number) => ({
      market: 'us', code, name: code, date, period: null, periodEnd: null,
      forecasts: [{ asOf: '2026-10-01', eps: 1, revenue: null, currency: 'USD', source: 't', analysts: 1, revenueAnalysts: null }],
      result: { asOf: date, epsActual: actual, revenueActual: null, currency: 'USD', source: 't', revenuePeriodEnd: null },
    })
    const ok: Datasets = {
      'index-history': { indexes: { ndx: { members } } },
      'earnings-track': {
        schemaVersion: 1,
        asOf: '2026-12-10',
        events: [
          mk('AAA', '2026-11-01', 1.2),
          mk('AAA', '2026-12-01', 0.5), // 较新且低于预期，应取代旧的
          mk('BBB', '2026-11-05', 1.1),
          mk('CCC', '2026-11-06', 1.1),
          mk('DDD', '2026-11-07', 1.1),
          mk('EEE', '2026-11-08', 1.1),
          // 币种不一致 → 无依据
          {
            market: 'us', code: 'BBB', name: 'B', date: '2026-11-20', period: null, periodEnd: null,
            forecasts: [{ asOf: '2026-10-01', eps: 1, revenue: null, currency: 'USD', source: 't', analysts: 1, revenueAnalysts: null }],
            result: { asOf: '2026-11-21', epsActual: 2, revenueActual: null, currency: 'CNY', source: 't', revenuePeriodEnd: null },
          },
        ],
      },
    }
    const r = ndxReports(ok, '2026-12-10')
    expect(r).toBeTruthy()
    expect(r!.observation).toMatch(/BBB、CCC、DDD、EEE、AAA/)
    // AAA 只出现一次（取较新披露日）
    expect(r!.observation.match(/\bAAA\b/g)?.length ?? r!.observation.split('AAA').length - 1).toBe(1)
    // 4 above + 1 below (AAA 新) → 80% → 多数超预期
    expect(r!.state).toBe('多数超预期')
    expect(r!.metrics[0]!.points[0]![1]).toBe(80)
  })

  it('不把无事前预期的结果算进样本', () => {
    const members = ['A1', 'A2', 'A3', 'A4', 'A5'].map(code => ({ code }))
    const data: Datasets = {
      'index-history': { indexes: { ndx: { members } } },
      'earnings-track': {
        schemaVersion: 1,
        asOf: '2026-12-01',
        events: [
          {
            market: 'us', code: 'A1', name: '1', date: '2026-11-01', period: null, periodEnd: null,
            forecasts: [],
            result: { asOf: '2026-11-02', epsActual: 2, revenueActual: null, currency: 'USD', source: 't', revenuePeriodEnd: null },
          },
          ...['A2', 'A3', 'A4', 'A5'].map(code => ({
            market: 'us', code, name: code, date: '2026-11-10', period: null, periodEnd: null,
            forecasts: [{ asOf: '2026-10-01', eps: 1, revenue: null, currency: 'USD', source: 't', analysts: 1, revenueAnalysts: null }],
            result: { asOf: '2026-11-11', epsActual: 1.2, revenueActual: null, currency: 'USD', source: 't', revenuePeriodEnd: null },
          })),
        ],
      },
    }
    expect(ndxReports(data, '2026-12-01')).toBeUndefined()
  })
})
