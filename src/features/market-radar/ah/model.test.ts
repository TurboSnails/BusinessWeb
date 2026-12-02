import { describe, expect, it } from 'vitest'
import type { AutomaticFact, BreadthSnapshot } from '../../market-cycle/automation'
import type { MacroContext } from '../../market-cycle/engine'
import { buildIndexView, coverageFor, DIMENSION_ORDER, EMPTY_INPUTS, voteLabel, type CycleInputs } from './model'

const ASOF = '2026-10-17'
const now = '2026-10-17T02:00:00Z'
const fact = (patch: Partial<AutomaticFact>): AutomaticFact => ({
  metricId: 'erp_z', market: 'csi300', value: 1.6, observationDate: '2026-10-16', availableAt: null, firstSeenAt: now, fetchedAt: now,
  source: 'https://www.csindex.com.cn/', unit: 'z-score', kind: 'observed', frequency: 'daily', description: '5年同日ERP', ...patch,
})

const months = Array.from({ length: 20 }, (_, i) => {
  const y = 2025 + Math.floor(i / 12)
  return `${y}-${String((i % 12) + 1).padStart(2, '0')}-01`
})
const cn: MacroContext = {
  series: { m1m2: { latest: { date: '2026-08-01', value: -1 }, history: [['2024-11-01', -10.8], ...months.map((d, i) => [d, -8 + i * 0.3] as [string, number])] } },
}
const us: MacroContext = {
  series: {
    vix: { latest: { date: '2026-10-15', value: 18 }, history: [['2026-09-01', 17], ['2026-10-15', 18]], long: [['2006-01-03', 11.2], ['2026-10-15', 18]] },
    tenYear: { latest: { date: '2026-10-15', value: 4.1 }, history: [['2025-06-30', 4.2], ['2026-09-15', 4.0], ['2026-09-30', 4.05], ['2026-10-08', 4.08], ['2026-10-15', 4.1]] },
  },
}
const breadth: BreadthSnapshot = {
  schemaVersion: 1, generatedAt: now, issues: [],
  markets: {
    csi300: { universeId: 'csi300', universeDate: '2026-10-10', source: 'https://www.csindex.com.cn/', kind: 'observed', observationDate: '2026-10-16', coverage: 0.97, eligible: 291, total: 300, breadth: 45, priorBreadth: 30, exclusions: {}, detail: '同一批成分' },
  },
}

function inputs(patch: Partial<CycleInputs> = {}): CycleInputs {
  return {
    ...EMPTY_INPUTS,
    cn,
    us,
    breadth,
    automatic: {
      schemaVersion: 1, generatedAt: now, issues: [],
      facts: [
        fact({ observationDate: '2026-10-10', value: 1.2 }),
        fact({}),
        fact({ market: 'hsi', metricId: 'pe', value: 13.79, unit: '倍', frequency: 'monthly', observationDate: '2026-09-30', source: 'https://www.hsi.com.hk/' }),
        fact({ market: 'hsi', metricId: 'pe_official_5y_percentile', value: 84.166667, unit: '%', frequency: 'monthly', observationDate: '2026-09-30', source: 'https://www.hsi.com.hk/' }),
        fact({ market: 'all', metricId: 'hk_south_20d', value: 120, unit: '亿元', observationDate: '2026-10-16', source: 'https://data.eastmoney.com/' }),
      ],
    },
    hkPeStart: '2021-09-30',
    ...patch,
  }
}

describe('A股 / 港股雷达：牛熊周期结果 → 展示行', () => {
  it('沪深300：六维按固定顺序，投票、读数、观测日与判定规则来自牛熊周期引擎', () => {
    const view = buildIndexView('csi300', inputs(), ASOF)
    expect(view.rows.map(r => r.id)).toEqual([...DIMENSION_ORDER])
    expect(view.rows.map(r => r.short)).toEqual(['估值', '资金', '宽度', '宏观', '技术', '海外'])
    const byId = Object.fromEntries(view.rows.map(r => [r.id, r]))
    expect(byId.valuation.signal).toBe('bottom')
    expect(byId.valuation.vote).toBe('偏低估')
    expect(byId.valuation.headline).toBe('简化ERP z-score 1.60')
    expect(byId.valuation.observed).toBe('2026-10-16')
    expect(byId.valuation.rule).toContain('ERP z-score')
    expect(byId.breadth.signal).toBe('positive')
    expect(byId.macro.signal).toBe('positive')
    expect(byId.overseas.signal).toBe('neutral')
    expect(view.counts).toEqual({ valid: 4, bottom: 1, positive: 2, risk: 0, missing: 2 })
    expect(view.state).toBe('震荡观察')
    expect(view.stateRule).toBe('以上条件都不满足。')
    expect(view.latest).toBe('2026-10-16')
  })

  it('缺数据：维度显示数据不足和原因，不当中性票；技术缺行情时观测日为空', () => {
    const view = buildIndexView('csi300', inputs(), ASOF)
    const funding = view.rows.find(r => r.id === 'funding')!
    expect(funding.signal).toBe('missing')
    expect(funding.vote).toBe('数据不足 · 融资数据待更新')
    const technical = view.rows.find(r => r.id === 'technical')!
    expect(technical.signal).toBe('missing')
    expect(technical.observed).toBeNull()
    expect(technical.coverage.every(c => c.since === null)).toBe(true)
  })

  it('全部数据都没读到：六维都是数据不足，状态为等待证据，覆盖全为空', () => {
    const view = buildIndexView('csi300', EMPTY_INPUTS, ASOF)
    expect(view.rows).toHaveLength(6)
    expect(view.rows.every(r => r.signal === 'missing' && r.vote.startsWith('数据不足'))).toBe(true)
    expect(view.state).toBe('等待证据')
    expect(view.counts.missing).toBe(6)
    expect(view.latest).toBeNull()
    expect(view.recentCount).toBe(0)
    expect(view.missingCoverage).toBe(view.rows.reduce((n, r) => n + r.coverage.length, 0))
  })

  it('数据覆盖：取每条序列在本站最早的日期，2025 年以后开始的标「历史很短」', () => {
    const data = inputs()
    const valuation = coverageFor('valuation', 'csi300', data)
    expect(valuation).toHaveLength(1)
    expect(valuation[0]).toMatchObject({ since: '2026-10-10', recent: true })
    expect(coverageFor('macro', 'csi300', data)[0]).toMatchObject({ since: '2025-01-01', recent: true })
    const overseas = coverageFor('overseas', 'csi300', data)
    expect(overseas[0]).toMatchObject({ label: 'VIX 恐慌指数', since: '2006-01-03', recent: false })
    expect(overseas[1]).toMatchObject({ since: '2025-06-30', recent: true })
    expect(coverageFor('breadth', 'csi300', data)[0]).toMatchObject({ since: '2026-10-16', recent: true })
    expect(coverageFor('breadth', 'hsi', data)[0]).toMatchObject({ since: null, recent: false })
    const view = buildIndexView('csi300', data, ASOF)
    expect(view.recentCount).toBe(4)
  })

  it('港股：恒指估值用官方月末 PE 分位，覆盖含月报起点与南向；恒生科技注明 2020 年才发布', () => {
    const data = inputs()
    const view = buildIndexView('hsi', data, ASOF)
    expect(view.label).toBe('港股 · 恒生指数')
    const valuation = view.rows.find(r => r.id === 'valuation')!
    expect(valuation.signal).toBe('neutral')
    expect(valuation.vote).toBe('中性')
    expect(valuation.coverage.map(c => [c.since, c.recent])).toEqual([['2021-09-30', false], ['2026-09-30', true]])
    const funding = coverageFor('funding', 'hsi', data)
    expect(funding[1]).toMatchObject({ label: '南向资金近 20 日净买入', since: '2026-10-16', recent: true })
    expect(coverageFor('technical', 'hstech', data)[0].note).toContain('2020 年 7 月')
    expect(buildIndexView('hstech', data, ASOF).rows.find(r => r.id === 'valuation')!.signal).toBe('missing')
  })

  it('voteLabel：不可用的行一律算数据不足，带上原因', () => {
    expect(voteLabel({ available: false, signal: 'bottom' })).toBe('数据不足')
    expect(voteLabel({ available: true, signal: 'risk' })).toBe('偏空 / 风险')
    expect(voteLabel({ available: false, signal: 'missing', pendingReason: '样本覆盖不足' })).toBe('数据不足 · 样本覆盖不足')
  })
})
