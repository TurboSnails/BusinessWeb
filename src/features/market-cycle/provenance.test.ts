import { describe, expect, it } from 'vitest'
import { dimensionProvenance, weeklyLast, type ExtraData, type ProvenanceInput } from './provenance'
import type { AutomaticFact, AutomaticSnapshot } from './automation'
import type { Evidence, MacroContext } from './engine'

const T = '2026-12-01T10:00:00Z'
const fact = (over: Partial<AutomaticFact>): AutomaticFact => ({ metricId: 'erp_z', market: 'csi300', value: 0.5, observationDate: '2026-12-01', availableAt: null, firstSeenAt: T, fetchedAt: T,
  source: 'https://example.com/x', unit: '', kind: 'observed', frequency: 'daily', description: '', ...over })
const row = (id: string, available = true, extra: Partial<Evidence> = {}): Evidence => ({ id, name: id, signal: available ? 'neutral' : 'missing', detail: 'x', available, ...extra })
const base = (over: Partial<ProvenanceInput>): ProvenanceInput => ({ market: 'csi300', row: row('valuation'), asOf: '2026-12-02', automatic: null, breadth: null, snapshot: null, cn: null, us: null, extra: null, ...over })
const snap = (facts: AutomaticFact[], extra: Partial<AutomaticSnapshot> = {}): AutomaticSnapshot => ({ schemaVersion: 1, generatedAt: T, facts, issues: [], ...extra })

describe('维度数据档案', () => {
  it('weeklyLast 按自然周取最后一个点', () => {
    expect(weeklyLast([['2026-11-30', 1], ['2026-12-02', 2], ['2026-12-07', 3], ['2026-11-24', 0]])).toEqual([['2026-11-24', 0], ['2026-12-02', 2], ['2026-12-07', 3]])
  })
  it('沪深300估值：写出5年窗口与同日点数；参考线由同一窗口均值、标准差换算现行 z 门槛', () => {
    const z = fact({ description: '简化ERP=…的5年滚动z-score，窗口2021-10-18~2026-10-16，同日交集1212点，样本标准差(n-1)，均值5.651、标准差0.707；' })
    const p = dimensionProvenance(base({ automatic: snap([z, fact({ metricId: 'erp', value: 6, observationDate: '2026-11-30' }), fact({ metricId: 'erp', value: 6.2 })]) }))
    const vote = p.sources.find(s => s.label.startsWith('ERP 5年标准分'))!
    expect(vote.since).toBe('2021-10-18')
    expect(vote.points).toBe(1212)
    expect(p.charts[0].id).toBe('erp-archive')
    const lines = p.charts[0].lines!.map(l => Number(l.value.toFixed(4)))
    expect(lines).toEqual([Number((5.651 + 1.5 * 0.707).toFixed(4)), 5.651, Number((5.651 - 0.707).toFixed(4))])
    // 采集端写入 5 年窗口后改画窗口序列
    const w = { windowStart: '2021-12-02', end: '2026-12-01', n: 1210, mean: 5.6, sd: 0.7, points: [['2021-12-03', 5.1], ['2026-12-01', 6.2]] as [string, number][] }
    expect(dimensionProvenance(base({ automatic: snap([z], { erpWindow: w }) })).charts[0].title).toMatch(/5年窗口 2021-12-02～2026-12-01/)
  })
  it('过期事实标「已过期」并写出距今天数', () => {
    const p = dimensionProvenance(base({ row: row('funding', false), automatic: snap([fact({ metricId: 'financing_buy_ratio_pct', value: 10.4, observationDate: '2026-11-01' })]) }))
    const ratio = p.sources[0]
    expect(ratio.status).toBe('stale')
    expect(ratio.note).toMatch(/距今31天，超过日频有效期14天/)
    expect(p.sources[1].status).toBe('missing')
  })
  it('港股估值：官方月末PE拼接审计种子与新月份，亏损月不画', () => {
    const extra: ExtraData = { cnMarket: null, breadthHistory: null, hkPe: { rows: [{ date: '2021-09-30', hsi: 15.9, hstech: -139.8 }, { date: '2021-10-29', hsi: 15.1, hstech: 40.1 }, { date: '2021-11-30', hsi: 14.2, hstech: 38 }] } }
    const p = dimensionProvenance(base({ market: 'hstech', extra, automatic: snap([fact({ metricId: 'pe', market: 'hstech', value: 24.86, observationDate: '2026-11-30', frequency: 'monthly' })]) }))
    expect(p.charts[0].points.map(x => x[0])).toEqual(['2021-10-29', '2021-11-30', '2026-11-30'])
    expect(p.charts[0].note).toMatch(/1个指数整体亏损月/)
  })
  it('M1−M2 长史在 2025 新口径处画竖线；美股宽度写明缺什么', () => {
    const extra: ExtraData = { hkPe: null, breadthHistory: null, cnMarket: { series: { cnM1M2: { history: [['2008-01-31', 1.6], ['2024-12-31', -6], ['2026-10-31', -2.7]] } } } }
    const cn: MacroContext = { series: { m1m2: { latest: { date: '2026-10-01', value: -2.7 }, history: [['2026-10-01', -2.7]] } } }
    const p = dimensionProvenance(base({ row: row('macro'), cn, extra }))
    expect(p.charts[0].marks).toEqual([{ date: '2025-01-01', label: '2025 M1新口径' }])
    expect(p.sources[0].status).toBe('ok')
    const us = dimensionProvenance(base({ market: 'spx', row: row('breadth', false) }))
    expect(us.missing).toMatch(/尚未接入/)
    expect(us.sources[0].note).toMatch(/缺当期成分名单/)
  })
})
