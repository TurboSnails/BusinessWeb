import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { asiaReadings, collectPoints, normalizePoints, parsePoints } from './asia'
import type { Datasets, Reading } from './types'

const root = resolve(process.cwd(), 'public/data')

function loadJson(name: string): unknown {
  return JSON.parse(readFileSync(resolve(root, `${name}.json`), 'utf8'))
}

function realDatasets(): Datasets {
  return {
    'cn-market-data': loadJson('cn-market-data'),
    'macro-cn': loadJson('macro-cn'),
    'macro-hk': loadJson('macro-hk'),
    'market-cycle': loadJson('market-cycle'),
    'index-history': loadJson('index-history'),
    'market-cycle-hk-pe-history': loadJson('market-cycle-hk-pe-history'),
    'market-cycle-auto': loadJson('market-cycle-auto'),
    'cycle-hk-south': loadJson('cycle-hk-south'),
  }
}

const IDS = ['valuation', 'macro', 'liquidity', 'earnings'] as const

function assertReadingShape(r: Reading) {
  expect(IDS).toContain(r.id)
  expect(r.state.length).toBeGreaterThanOrEqual(2)
  expect(r.state.length).toBeLessThanOrEqual(7)
  expect(r.observation.length).toBeGreaterThan(0)
  expect(r.counter.length).toBeGreaterThan(0)
  expect(r.to.startsWith('/')).toBe(true)
  expect(r.metrics.length).toBeLessThanOrEqual(3)
  for (const m of r.metrics) {
    expect(m.points.length).toBeGreaterThan(0)
    expect(m.points.length).toBeLessThanOrEqual(120)
    for (let i = 1; i < m.points.length; i++) {
      expect(m.points[i]![0] >= m.points[i - 1]![0]).toBe(true)
    }
    const dates = m.points.map(([d]) => d)
    expect(new Set(dates).size).toBe(dates.length)
  }
}

function assertNoInternalPaths(text: string) {
  expect(text).not.toMatch(/index-history|macro-cn|macro-hk|cn-market-data|cycle-hk-south|market-cycle-hk-pe|series\.|indexes\.|rows\[|\.history/)
}

describe('parsePoints / collectPoints / normalizePoints', () => {
  it('drops null/empty/NaN and never coerces empty to 0', () => {
    expect(parsePoints([
      ['2026-01-01', 1],
      ['2026-01-02', null],
      ['2026-01-03', ''],
      ['2026-01-04', Number.NaN],
      ['2026-01-05', 0],
      ['bad', 2],
      ['2026-01-06'],
      ['2025-02-30', 3],
    ])).toEqual([
      ['2026-01-01', 1],
      ['2026-01-05', 0],
    ])
  })

  it('rejects non-calendar dates via isCalendarDate', () => {
    expect(collectPoints([['2026-13-01', 1], ['2026-04-31', 2], ['2026-04-15', 3]])).toEqual([
      ['2026-04-15', 3],
    ])
  })

  it('dedupes by date keeping last, sorts ascending, caps display at 120', () => {
    const many: [string, number][] = []
    const start = Date.parse('2025-01-01T00:00:00.000Z')
    for (let i = 0; i < 150; i++) {
      const day = new Date(start + i * 86400000).toISOString().slice(0, 10)
      many.push([day, i])
    }
    many.push(['2026-06-01', 1], ['2026-06-01', 9])
    const all = collectPoints(many)
    const out = normalizePoints(many)
    expect(all.length).toBe(151)
    expect(out.length).toBe(120)
    expect(out.at(-1)).toEqual(['2026-06-01', 9])
    for (let i = 1; i < out.length; i++) expect(out[i]![0] >= out[i - 1]![0]).toBe(true)
    expect(all.length).toBeGreaterThan(out.length)
  })
})

describe('asiaReadings with real public/data', () => {
  const data = realDatasets()

  it('cn returns four dimensions with primary metrics and sample-scoped percentiles', () => {
    const readings = asiaReadings('cn', data)
    expect(readings.map(r => r.id)).toEqual([...IDS])
    readings.forEach(assertReadingShape)

    const [valuation, macro, liquidity, earnings] = readings
    expect(valuation.state).not.toBe('资料不足')
    expect(valuation.metrics[0]?.label).toContain('沪深300')
    expect(valuation.metrics[0]?.frequency).toBe('月')
    const months = valuation.metrics[0]!.points.map(([date]) => date.slice(0, 7))
    expect(new Set(months).size).toBe(months.length)
    expect(valuation.metrics[0]?.note).toContain('从周线取样')
    expect(valuation.metrics[0]?.points.length).toBeLessThanOrEqual(120)
    expect(valuation.observation).toMatch(/自 \d{4}-\d{2}-\d{2} 起共 \d+ 点分位/)
    expect(valuation.observation).not.toMatch(/全历史/)
    expect(valuation.to).toBe('/invest/index-valuation')

    expect(macro.state).toMatch(/景气/)
    expect(macro.metrics[0]?.label).toContain('PMI')
    const m1 = macro.metrics.find(m => m.label.includes('M1'))
    expect(m1?.source).toBe('人民银行')

    expect(liquidity.state).toMatch(/杠杆|样本不足/)
    expect(liquidity.metrics[0]?.label).toContain('融资')
    expect(liquidity.metrics[0]?.note).toContain('沪深北融资余额占三地流通市值')
    expect(liquidity.metrics[0]?.points.length).toBe(120)
    expect(liquidity.observation).toMatch(/自 \d{4}-\d{2}-\d{2} 起共 \d+ 点分位/)

    expect(earnings.state).toMatch(/盈利/)
    expect(earnings.metrics[0]?.label).toContain('盈利同比')
  })

  it('加息后按目标区间上限说在升；只有月均利率时才退回月均', () => {
    const fed = { unit: '%', history: [['2026-10-01', 3.88], ['2026-11-01', 3.88]] }
    const fedTarget = { unit: '%', history: [['2026-11-30', 4], ['2026-12-23', 4.25]] }
    const at = (series: object) => asiaReadings('hk', { 'macro-hk': { series } }).find(r => r.id === 'macro')!
    expect(at({ fed, fedTarget })).toMatchObject({ state: '外部利率抬升', observation: expect.stringContaining('美联储利率上限 4.25%（2026-12-23），前值 4.00%') })
    expect(at({ fed })).toMatchObject({ state: '外部利率平稳', observation: expect.stringContaining('外部联邦基金利率 3.88%') })
  })

  it('hk frames Fed as external and southbound as HKD complete months', () => {
    const readings = asiaReadings('hk', data)
    expect(readings.map(r => r.id)).toEqual([...IDS])
    readings.forEach(assertReadingShape)

    const [valuation, macro, liquidity, earnings] = readings
    expect(valuation.state).not.toBe('资料不足')
    expect(valuation.metrics[0]?.label).toContain('恒指')
    expect(valuation.observation).toMatch(/自 \d{4}-\d{2}-\d{2} 起共 \d+ 点分位/)

    expect(macro.state).toMatch(/外部利率/)
    expect(macro.metrics[0]?.label).toMatch(/外部/)
    expect(macro.observation).toMatch(/外部|美联储/)
    expect(macro.observation).toMatch(/只反映港股面对的外部利率环境/)
    expect(macro.metrics[0]?.note).toMatch(/非香港本地经济/)

    expect(liquidity.state).toMatch(/南向/)
    expect(liquidity.metrics[0]?.unit).toBe('亿港元')
    expect(liquidity.metrics[0]?.note).toMatch(/已走完自然月/)
    expect(liquidity.observation).toMatch(/亿港元/)
    expect(liquidity.observation).toMatch(/已走完/)
    const rolling = liquidity.metrics.find(m => m.label.includes('20日'))
    expect(rolling?.unit).toBe('亿元人民币')

    expect(earnings.state).toBe('资料不足')
    expect(earnings.metrics).toEqual([])
    assertNoInternalPaths(earnings.observation)
    assertNoInternalPaths(earnings.counter)
  })

  it('does not throw on unexpected market payload shapes mixed in', () => {
    expect(() => asiaReadings('cn', { ...data, garbage: { nested: [1, 2, 3] } })).not.toThrow()
    expect(() => asiaReadings('hk', { ...data, 'macro-us': { series: {} } })).not.toThrow()
  })
})

describe('asiaReadings error fixtures', () => {
  it('empty datasets → all 资料不足, no throw, no internal field names', () => {
    const cn = asiaReadings('cn', {})
    const hk = asiaReadings('hk', {})
    expect(cn).toHaveLength(4)
    expect(hk).toHaveLength(4)
    for (const r of [...cn, ...hk]) {
      expect(r.state).toBe('资料不足')
      expect(r.metrics).toEqual([])
      assertNoInternalPaths(r.observation)
      assertNoInternalPaths(r.counter)
    }
  })

  it('malformed series do not coerce blanks to zero judgments', () => {
    const data: Datasets = {
      'index-history': {
        indexes: {
          csi300: {
            ref: {
              points: [
                ['2026-01-01', null],
                ['2026-01-08', ''],
                ['2026-01-15', 'NaN'],
                ['2026-02-30', 12],
              ],
            },
          },
        },
      },
      'cn-market-data': {
        series: {
          cnMarginRatio: { history: [['2026-01-01', null], ['2026-01-02', '']] },
          cnCsi300EpsYoy: { history: [['2026-01-31', undefined]] },
          cnPmi: { history: [['2026-01-31', null]] },
        },
      },
      'macro-cn': { series: { pmi: { history: [['2026-01-01', '']] } } },
      'macro-hk': { series: { fed: { history: [['2026-01-01', null]] } } },
      'market-cycle-hk-pe-history': {
        rows: [
          { date: '2026-01-31', hsi: null },
          { date: '2026-02-28', hsi: '' },
          { date: '2026-03-31', hsi: 0 },
        ],
      },
      'cycle-hk-south': {
        months: [{ month: '2026-01', lastDate: '2026-01-31', net: null }],
      },
    }
    const cn = asiaReadings('cn', data)
    const hk = asiaReadings('hk', data)
    expect(cn.every(r => r.state === '资料不足')).toBe(true)
    expect(hk.every(r => r.state === '资料不足')).toBe(true)
    for (const r of [...cn, ...hk]) {
      assertNoInternalPaths(r.observation)
      assertNoInternalPaths(r.counter)
    }
  })

  it('primary missing keeps 资料不足 even if secondary-like data exists', () => {
    const data: Datasets = {
      'index-history': {
        indexes: {
          csi300: {
            ref: { points: [] },
            fpe: [['2026-12-01', 11.1]],
          },
        },
      },
      'cn-market-data': {
        series: {
          cnTenYear: { history: [['2026-12-17', 1.49]], frequency: '日频', unit: '%' },
          cnAmount: { history: [['2026-12-17', 8000]], frequency: '日频', unit: '亿元' },
          cnCsi300Roe: { history: [['2026-12-01', 10]], frequency: '月频', unit: '%' },
        },
      },
    }
    const [valuation, , liquidity, earnings] = asiaReadings('cn', data)
    expect(valuation.state).toBe('资料不足')
    expect(valuation.metrics).toEqual([])
    expect(liquidity.state).toBe('资料不足')
    expect(earnings.state).toBe('资料不足')
  })

  it('thin sample shows metrics but does not judge high/low', () => {
    const pePoints: [string, number][] = []
    for (let i = 1; i <= 10; i++) pePoints.push([`2026-01-${String(i).padStart(2, '0')}`, 10 + i * 0.1])
    const data: Datasets = {
      'index-history': {
        indexes: { csi300: { ref: { points: pePoints } } },
      },
    }
    const [valuation] = asiaReadings('cn', data)
    expect(valuation.state).toBe('样本不足')
    expect(valuation.metrics[0]?.points).toEqual([['2026-01-10', 11]])
    expect(valuation.observation).toMatch(/暂不判高低/)
    expect(valuation.observation).toMatch(/自 2026-01-10 起仅 1 点/)
  })

  it('恒指市盈率：冻结留档之后的月份用每日采集补上，不改旧月份，不收非官方来源', () => {
    const official = 'https://www.hsi.com.hk/content/hsi.xlsx'
    const fact = (observationDate: string, value: number, extra = {}) => ({ metricId: 'pe', market: 'hsi', kind: 'observed', frequency: 'monthly', source: official, observationDate, value, ...extra })
    const data: Datasets = {
      'market-cycle-hk-pe-history': { rows: [{ date: '2026-09-30', hsi: 13.79, publishedAt: '2026-10-02', source: 'https://www.hsi.com.hk/a.pdf' }] },
      'market-cycle-auto': { facts: [fact('2026-11-30', 12.82), fact('2026-09-30', 99), fact('2026-10-30', 13.04),
        fact('2026-12-31', 88, { source: 'https://eniu.com/x' }), fact('2026-12-31', 77, { market: 'hstech' })] },
    }
    const m = asiaReadings('hk', data).find(r => r.id === 'valuation')!.metrics[0]!
    expect(m.points).toEqual([['2026-09-30', 13.79], ['2026-10-30', 13.04], ['2026-11-30', 12.82]])
    expect(m.url).toBe(official)
    expect(m.releasedAt).toBeUndefined()
  })

  it('wrong types at file root do not throw', () => {
    const data: Datasets = {
      'cn-market-data': 'not-json-object',
      'macro-cn': 3,
      'index-history': [],
      'market-cycle-hk-pe-history': null,
      'cycle-hk-south': true,
      'macro-hk': { series: 'nope' },
      'market-cycle': { markets: 'x' },
    }
    expect(() => asiaReadings('cn', data)).not.toThrow()
    expect(() => asiaReadings('hk', data)).not.toThrow()
    expect(asiaReadings('cn', data).every(r => r.state === '资料不足')).toBe(true)
    expect(asiaReadings('hk', data).every(r => r.state === '资料不足')).toBe(true)
  })
})
