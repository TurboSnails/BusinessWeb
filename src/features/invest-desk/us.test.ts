import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Datasets, Metric, Reading } from './types'
import { stale, statusOf } from './model'
import { normalizeDate, parsePoints, quarterFromName, samplePercentile, usReadings } from './us'

const root = resolve(process.cwd(), 'public/data')
const load = (name: string): unknown => JSON.parse(readFileSync(resolve(root, `${name}.json`), 'utf8'))

const realData = (): Datasets => ({
  'us-market-data': load('us-market-data'),
  'macro-us': load('macro-us'),
  'market-radar-summary': load('market-radar-summary'),
})

const byId = (rows: Reading[], id: string) => rows.find(r => r.id === id)!

function assertMetricShape(m: Metric) {
  expect(m.label.length).toBeGreaterThan(0)
  expect(m.unit.length).toBeGreaterThan(0)
  expect(m.unit).not.toBe('pp')
  expect(m.source.length).toBeGreaterThan(0)
  expect(['日', '周', '月', '季']).toContain(m.frequency)
  expect(m.note.length).toBeGreaterThan(0)
  expect(m.points.length).toBeGreaterThan(0)
  expect(m.points.length).toBeLessThanOrEqual(/近50年|三个月修正/.test(m.label) ? 600 : 120)
  for (let i = 1; i < m.points.length; i++) {
    expect(m.points[i]![0] >= m.points[i - 1]![0]).toBe(true)
  }
  const dates = m.points.map(p => p[0])
  expect(new Set(dates).size).toBe(dates.length)
  for (const [d, v] of m.points) {
    expect(normalizeDate(d)).toBe(d)
    expect(typeof v).toBe('number')
    expect(Number.isFinite(v)).toBe(true)
  }
  if (m.url !== undefined) expect(m.url).toMatch(/^https?:\/\//)
  if (m.releasedAt !== undefined) expect(normalizeDate(m.releasedAt)).toBe(m.releasedAt)
}

function assertReading(r: Reading) {
  expect([...r.state].length).toBeGreaterThanOrEqual(2)
  expect([...r.state].length).toBeLessThanOrEqual(7)
  expect(r.observation.length).toBeGreaterThan(0)
  expect(r.observation).not.toMatch(/；|;|\bpp\b|us-market-data|macro-us|spxPe|finraDebtYoy|spxEarningsNow|sahm\b/)
  expect(r.counter).not.toMatch(/；|;|\bpp\b|us-market-data|macro-us|\.spx|\.sahm|\.finra/)
  expect(r.counter.length).toBeGreaterThan(0)
  expect(r.to.startsWith('/')).toBe(true)
  expect(r.metrics.length).toBeLessThanOrEqual(r.id === 'valuation' ? 5 : r.id === 'earnings' ? 6 : 3)
  for (const m of r.metrics) assertMetricShape(m)
}

describe('normalizeDate / parsePoints', () => {
  it('拒绝非法日历日', () => {
    expect(normalizeDate('2026-02-30')).toBeNull()
    expect(normalizeDate('2026-13-01')).toBeNull()
    expect(normalizeDate('2026-01-01T12:00:00Z')).toBe('2026-01-01')
    expect(normalizeDate('bad')).toBeNull()
  })

  it('严格丢弃空与非有限数，不把空转成0', () => {
    expect(parsePoints([
      ['2026-01-01', 1],
      ['2026-01-02', null],
      ['2026-01-03', ''],
      ['2026-02-30', 9],
      ['2026-01-07', 0],
      ['2026-01-07', 2],
      ['2026-01-08', 3],
    ])).toEqual([
      ['2026-01-01', 1],
      ['2026-01-07', 2],
      ['2026-01-08', 3],
    ])
  })

  it('升序去重并截到最近120点', () => {
    const unique = Array.from({ length: 150 }, (_, i) => {
      const dt = new Date(Date.UTC(2015, 0, 1 + i))
      return [dt.toISOString().slice(0, 10), i]
    })
    const pts = parsePoints(unique)
    expect(pts).toHaveLength(120)
    expect(pts[0]![1]).toBe(30)
    expect(pts.at(-1)![1]).toBe(149)
  })
})

describe('quarterFromName / samplePercentile', () => {
  it('从 name 提取季度', () => {
    expect(quarterFromName('标普 500 三季度盈利同比')).toBe('三季度')
    expect(quarterFromName('Q2 blended')).toBe('二季度')
    expect(quarterFromName('')).toBe('当季')
  })

  it('分位为≤末值占比', () => {
    expect(samplePercentile([['2020-01-01', 1], ['2020-02-01', 3], ['2020-03-01', 2]])).toBeCloseTo(2 / 3)
  })
})

describe('usReadings · 真实夹具', () => {
  it('返回四维且不 throw', () => {
    const rows = usReadings(realData())
    expect(rows.map(r => r.id)).toEqual(['valuation', 'macro', 'liquidity', 'earnings'])
    for (const r of rows) assertReading(r)
    expect(rows.every(r => r.state !== '资料不足')).toBe(true)
  })

  it('估值按近120点分位，标明样本期数量与标准，不用武断倍数', () => {
    const v = byId(usReadings(realData()), 'valuation')
    expect(v.metrics[0]!.label).toMatch(/实际PE/)
    expect(v.metrics.map(m => m.label)).toEqual(['标普500实际PE', '标普500实际PE · 近50年', '标普500远期PE', '标普500 CAPE', '标普500 CAPE · 近50年'])
    expect(v.metrics[0]!.points.length).toBe(120)
    for (const long of [v.metrics[1]!, v.metrics[4]!]) {
      expect(long.points.length).toBeGreaterThan(590)
      expect(long.points.length).toBeLessThanOrEqual(600)
      expect(new Set(long.points.map(p => p[0].slice(0, 7))).size).toBe(long.points.length)
    }
    expect(v.metrics[1]!.points.at(-1)).toEqual(v.metrics[0]!.points.at(-1))
    expect(v.observation).toMatch(/放到近50年（\d{4}-\d{2}起\d+个月）看分位约\d+%/)
    expect(v.observation).toMatch(/近120点有效样本/)
    expect(v.observation).toMatch(/分位约\d+%/)
    expect(v.observation).toMatch(/≥80%偏高/)
    expect(v.observation).toMatch(/≤20%偏低/)
    expect(v.observation + v.counter).not.toMatch(/20倍|25倍/)
    const rank = samplePercentile(v.metrics[0]!.points)!
    const cape = samplePercentile(v.metrics[4]!.points.slice(-120))!
    expect(v.state).toBe(rank >= .8 ? '估值偏高' : rank <= .2 ? '估值偏低' : cape >= .7 ? '估值略高' : cape <= .3 ? '估值略低' : '估值中性')
    expect(v.to).toBe('/invest/index-valuation')
  })

  it('最近一年的市盈率看着一般、按十年利润算偏贵时，说有点贵，不和指数估值页说反', () => {
    const months = Array.from({ length: 120 }, (_, i) => `${2017 + Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}-01`)
    const at = (cape: (i: number) => number) => {
      const series = (f: (i: number) => number) => ({ unit: '倍', frequency: '月频', history: months.map((d, i) => [d, f(i)]) })
      return byId(usReadings({ 'us-market-data': { series: { spxPe: series(i => i === 119 ? 25 : i % 2 ? 20 : 30), shillerCape: series(cape) } } }), 'valuation')
    }
    expect(at(i => 20 + i)).toMatchObject({ state: '估值略高', observation: expect.stringContaining('近十年分位约100%') })
    expect(at(i => 200 - i).state).toBe('估值略低')
    expect(at(i => i === 119 ? 25 : i % 2 ? 20 : 30).state).toBe('估值中性')
  })

  it('市盈率来源连不上、只剩月中临时值时，两周后就标待更新，不再说贵不贵', () => {
    const file = (extra: object, last = '2026-11-20') => ({ 'us-market-data': { series: { spxPe: { unit: '倍', frequency: '月频', history: [...Array.from({ length: 30 }, (_, i) => ['2024-' + String(i % 12 + 1).padStart(2, '0') + '-' + (i < 12 ? '01' : i < 24 ? '02' : '03'), 20 + i]), [last, 23.55]], ...extra } } } })
    const at = (data: Datasets, day: string) => statusOf(byId(usReadings(data), 'valuation'), day)
    expect(at(file({ refreshError: '来源连接失败' }), '2026-12-03')).not.toBe('待更新')
    expect(at(file({ refreshError: '来源连接失败' }), '2026-12-24')).toBe('待更新')
    expect(at(file({}), '2026-12-24')).not.toBe('待更新')
    // 月初的正式月度值仍按月频
    expect(at(file({ refreshError: '来源连接失败' }, '2026-12-01'), '2026-12-24')).not.toBe('待更新')
  })

  it('官方还没到发布日的数据不标待更新，真的漏了一期才标', () => {
    const readings = usReadings(realData())
    const late = (label: string, last: string, day: string) => {
      const m = readings.flatMap(r => r.metrics).find(x => x.label.startsWith(label))!
      return stale({ ...m, points: [[last, 1]] }, day)
    }
    // 11 月失业率要用到 1 月上旬，11 月 PCE 要用到 1 月底
    expect(late('失业率', '2026-11-01', '2027-01-08')).toBe(false)
    expect(late('失业率', '2026-11-01', '2027-01-20')).toBe(true)
    expect(late('核心PCE', '2026-11-01', '2027-01-29')).toBe(false)
    expect(late('核心PCE', '2026-11-01', '2027-02-15')).toBe(true)
    // 二季度盈利和企业利润要用到年底
    expect(late('标普过去12个月EPS', '2026-06-30', '2026-12-31')).toBe(false)
    expect(late('企业利润占GDP', '2026-06-30', '2027-01-20')).toBe(true)
    // FactSet 停一期不算断，停两期算
    expect(late('预期EPS较季末变动', '2026-12-11', '2026-12-24')).toBe(false)
    expect(late('预期EPS较季末变动', '2026-12-11', '2026-12-28')).toBe(true)
  })

  it('估值来源换成 Shiller 数据时写明来源名', () => {
    const file = { series: { spxPe: { unit: '倍', frequency: '月频', source: 'https://shillerdata.com/', history: [['2026-11-01', 25], ['2026-12-01', 26]] } } }
    expect(byId(usReadings({ 'us-market-data': file }), 'valuation').metrics[0]).toMatchObject({ source: 'Shiller 数据', url: 'https://shillerdata.com/' })
  })

  it('宏观只标触发与否，单位不用pp', () => {
    const r = byId(usReadings(realData()), 'macro')
    expect(r.metrics[0]!.label).toMatch(/萨姆/)
    expect(r.metrics[0]!.unit).toBe('百分点')
    expect(['萨姆规则触发', '萨姆规则未触发']).toContain(r.state)
    expect(r.state).toBe(r.metrics[0].points.at(-1)![1] >= .5 ? '萨姆规则触发' : '萨姆规则未触发')
    expect(r.observation + r.counter).not.toMatch(/衰退/)
    expect(r.to).toBe('/invest/macro-posture')
  })

  it('融资仅判正负并带CFTC', () => {
    const r = byId(usReadings(realData()), 'liquidity')
    expect(r.metrics[0]!.label).toMatch(/融资/)
    expect(['融资同比增加', '融资同比减少', '融资同比持平']).toContain(r.state)
    expect(r.state).toBe(['融资同比减少','融资同比持平','融资同比增加'][1 + Math.sign(r.metrics[0].points.at(-1)![1])])
    expect(r.metrics.some(m => /CFTC|杠杆|资管/.test(m.label))).toBe(true)
    expect(r.to).toBe('/monitor?tab=us-market&view=liquidity')
  })

  it('盈利标题含混合或预估与季度，状态只标同比方向，不冒充已实现', () => {
    const r = byId(usReadings(realData()), 'earnings')
    expect(r.metrics[0]!.label).toMatch(/（混合）|（预估）/)
    expect(r.metrics[0]!.label).toMatch(/[一二三四]季度|当季/)
    expect(r.metrics[0]!.note).toMatch(/不是已实现盈利/)
    expect(['同比为正', '同比为负', '同比持平']).toContain(r.state)
    expect(r.observation).toMatch(r.metrics[0]!.label.includes('预估') ? /财报季前全部为分析师预估/ : /已报与未报预测混合/)
    expect(r.observation).toMatch(/非已实现盈利/)
    expect(r.observation + r.counter).not.toMatch(/过去\s*12\s*月|雷达|高增|扩张/)
    const fwd = r.metrics.find(m => /预期EPS|季末/.test(m.label))
    expect(fwd?.note).toMatch(/不等于上修家数/)
    expect(r.to).toBe('/invest/market-radar')
  })

  it('盈利景气补上雷达摘要里的长序列：已实现EPS同比、前瞻修正、企业利润占GDP', () => {
    const r = byId(usReadings(realData()), 'earnings')
    const labels = r.metrics.map(m => m.label)
    expect(labels.slice(-3)).toEqual(['标普过去12个月EPS同比 · 近50年', '前瞻EPS三个月修正', '企业利润占GDP · 近50年'])
    const eps = r.metrics.find(m => /EPS同比/.test(m.label))!
    expect(eps.frequency).toBe('季')
    expect(eps.points.length).toBeGreaterThanOrEqual(190)
    expect(Number(eps.points[0]![0].slice(0, 4))).toBeGreaterThanOrEqual(1975)
    expect(r.observation).toMatch(/已实现口径的过去12个月EPS同比 [+-]?\d+\.\d%（\d{4}-\d{2}季末），在近50年\d+个季度中分位约\d+%/)
    const without = byId(usReadings({ ...realData(), 'market-radar-summary': null }), 'earnings')
    expect(without.state).toBe(r.state)
    expect(without.metrics.length).toBe(r.metrics.length - 3)
  })

  it('不读雷达分数，雷达坏掉也不改结论', () => {
    const base = realData()
    const a = usReadings(base)
    const b = usReadings({
      ...base,
      'market-radar-summary': { indicators: [{ id: 'pe', score: -1 }, { id: 'epsYoy', score: 1 }] },
    })
    const c = usReadings({ ...base, 'market-radar-summary': null })
    expect(byId(a, 'valuation').state).toBe(byId(b, 'valuation').state)
    expect(byId(a, 'earnings').state).toBe(byId(b, 'earnings').state)
    expect(byId(a, 'valuation').state).toBe(byId(c, 'valuation').state)
  })
})

describe('usReadings · 错误夹具', () => {
  it('缺源各维资料不足且不 throw，不露字段名', () => {
    const rows = usReadings({})
    expect(rows).toHaveLength(4)
    for (const r of rows) {
      expect(r.state).toBe('资料不足')
      expect(r.metrics).toEqual([])
      assertReading(r)
    }
  })

  it('主指标缺失时 metrics 为空，不顶替，空值不转0', () => {
    const data: Datasets = {
      'us-market-data': {
        series: {
          spxPe: { unit: '倍', frequency: '月频', source: 'https://www.multpl.com/s-p-500-pe-ratio', history: [['2026-01-01', null], ['2026-02-30', 12]] },
          spxFactSetFpe: {
            unit: '倍',
            frequency: '周频',
            source: 'https://advantage.factset.com/x.pdf',
            releasedAt: '2026-11-20',
            history: [['2026-11-20', 17.1]],
          },
          finraDebtYoy: { unit: '%', frequency: '月频', source: 'https://www.finra.org/x', history: [] },
          cftcSpxLev: { unit: '%', frequency: '周频', source: 'https://publicreporting.cftc.gov/x', history: [['2026-12-14', -5.5]] },
          spxEarningsNow: { name: '标普 500 三季度盈利同比', unit: '%', frequency: '周频', source: 'https://insight.factset.com/x.pdf', history: [['2026-11-13', '']] },
          spxForwardEpsChange: {
            unit: '%',
            frequency: '周频',
            source: 'https://advantage.factset.com/x.pdf',
            history: [['2026-11-20', 4.4]],
          },
        },
      },
      'macro-us': {
        series: {
          sahm: { fred: 'SAHMREALTIME', unit: 'pp', frequency: 'monthly', history: [['2026-11-01', undefined]], long: [] },
          unrate: { fred: 'UNRATE', unit: '%', frequency: 'monthly', long: [['2026-11-01', 4]] },
        },
      },
    }
    const rows = usReadings(data)
    expect(() => usReadings(data)).not.toThrow()
    for (const id of ['valuation', 'macro', 'liquidity', 'earnings'] as const) {
      const r = byId(rows, id)
      expect(r.state).toBe('资料不足')
      expect(r.metrics).toEqual([])
      assertReading(r)
    }
  })

  it('PE样本太少只报数', () => {
    const hist = Array.from({ length: 10 }, (_, i) => [`2026-${String(i + 1).padStart(2, '0')}-01`, 20 + i])
    const rows = usReadings({
      'us-market-data': {
        series: {
          spxPe: { unit: '倍', frequency: '月频', source: 'https://www.multpl.com/s-p-500-pe-ratio', history: hist },
        },
      },
    })
    const v = byId(rows, 'valuation')
    expect(v.state).toBe('仅报读数')
    expect(v.observation).toMatch(/只报数/)
    expect(v.metrics[0]!.points.length).toBe(10)
  })

  it('非对象入参不 throw', () => {
    const rows = usReadings({
      'us-market-data': 'nope',
      'macro-us': 3,
      'market-radar-summary': null,
    } as Datasets)
    expect(rows).toHaveLength(4)
    expect(rows.every(r => r.state === '资料不足')).toBe(true)
  })
})
