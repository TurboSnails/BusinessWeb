import { expect, it } from 'vitest'
import { diffReports } from './diffReports'
import { importReport } from './storage'
import fixture from './report.fixture.json'

const report = () => importReport(JSON.stringify(fixture))

it('相同快照和假设不产生变化', () => {
  expect(diffReports(report(), report())).toEqual({ facts: [], estimates: [], skipped: [] })
})

it('分开列出同口径读数、来源和三种情景假设变化', () => {
  const next = report()
  next.snapshot.facts.price.value = 330
  next.snapshot.facts.price.sourceId = 'other'
  next.assumptions.scenarios.base.requiredReturn = 0.213
  next.assumptions.scenarios.bear.pe = 4
  next.assumptions.scenarios.bull.dcf = { kind: 'fcff', discountRate: 0.1, terminalGrowth: 0.03, cashflows: [1, 2], shares: 10 }
  const previous = report()
  previous.assumptions.scenarios.bull.dcf = { ...next.assumptions.scenarios.bull.dcf, discountRate: 0.08 }
  const changes = diffReports(previous, next)
  expect(changes.facts.join()).toContain('333.69 → 330')
  expect(changes.facts.join()).toContain('quote → other')
  expect(changes.estimates.join()).toContain('21.3%')
  expect(changes.estimates.join()).toContain('悲观 · PE')
  expect(changes.estimates.join()).toContain('乐观 · DCF 折现率 8% → 10%')
})

it.each([{ currency: 'EUR' }, { unit: 'millions' }, { basis: 'annual' }, { periodEnd: '2025-01-01' },
  { periodStart: '2025-01-01' }, { status: 'conflict' }, { value: null }])('口径缺失或冲突时不计算价格变化 %#', patch => {
  const next = report()
  Object.assign(next.snapshot.facts.price, { value: 0 }, patch)
  const result = diffReports(report(), next)
  expect(result.facts).toEqual([])
  expect(result.skipped.join()).toContain('现价')
})

it('换公司、预测年、币种时分别拒绝不合适的比较', () => {
  const next = report()
  next.assumptions.scenarios.base.year++
  expect(diffReports(report(), next).skipped).toContain('基准预测年度不同（2026 → 2027）')
  next.snapshot.security.quoteCurrency = 'EUR'
  expect(diffReports(report(), next).estimates).toEqual([])
  next.snapshot.security.code = 'META'
  expect(diffReports(report(), next).skipped).toEqual(['不是同一证券'])
})

it('同一来源标识的网址变化、区间起日及折现股数分别列出', () => {
  const previous = report(), next = report()
  next.snapshot.sources[0].url = 'https://example.com/updated'
  next.snapshot.facts.price.periodStart = '2025-06-01'
  previous.assumptions.scenarios.base.dcf = { kind: 'fcfe', discountRate: 0.1, terminalGrowth: 0, shares: 10, cashflows: [1] }
  next.assumptions.scenarios.base.dcf = { ...previous.assumptions.scenarios.base.dcf, shares: 12 }
  const diff = diffReports(previous, next)
  expect(diff.facts.join()).toContain('来源链接或标题变更')
  expect(diff.skipped.join()).toContain('2025-06-01')
  expect(diff.estimates).toContain('基准 · DCF 股数 10 → 12')
})

import { disagreements, laterPeriod, methodRange, presentValue, snapshotPrice } from './compareValues'
import { METHODS } from './types'

it('预测倍数法仅用折现后的值，DCF 不重复折现，排除不适用和负数', () => {
  const a = report()
  for (const m of METHODS) a.assumptions.methodSuitability[m].applicable = m === 'pe'
  Object.assign(a.results.base.pe, { price: 1000, presentPrice: 300 })
  expect(presentValue(a,'pe')).toBe(300)
  expect(methodRange(a)).toBeNull()
  a.assumptions.methodSuitability.dcf.applicable = true
  Object.assign(a.results.base.dcf, { status:'calculated', price:400, presentPrice:200 })
  expect(methodRange(a)).toEqual({low:{method:'pe',price:300},high:{method:'dcf',price:400}})
  a.results.base.dcf.price = -1
  expect(methodRange(a)).toBeNull()
  a.results.base.pe.presentPrice = null
  expect(presentValue(a,'pe')).toBeNull()
})

it('同一快照同年才提示报价两侧的结果和适用性差异，报价冲突时不推断', () => {
  const a = report(), b = report()
  a.results.base.pe.presentPrice = 300
  b.results.base.pe.presentPrice = 400
  b.assumptions.methodSuitability.dcf.applicable = !a.assumptions.methodSuitability.dcf.applicable
  expect(disagreements(a,b)).toHaveLength(2)
  const stale = structuredClone(a)
  stale.snapshot.facts.price.periodEnd = '2026-09-01'
  const another = structuredClone(b)
  another.snapshot.facts.price.periodEnd = '2026-09-01'
  expect(disagreements(stale,another)).toHaveLength(1)
  b.snapshot.facts.price.status = 'conflict'
  expect(snapshotPrice(b)).toBeNull()
  expect(disagreements(a,b)).toEqual([])
  a.snapshot.facts.price.status = 'conflict'
  expect(disagreements(a,b)).toHaveLength(1)
  b.assumptions.scenarios.base.year++
  expect(disagreements(a,b)).toEqual([])
})

it('新一期核对排除跨证券、不同口径、缺失、未来期末和同期', () => {
  const a = report(), b = report()
  expect(laterPeriod(a,[b])).toBeNull()
  b.snapshot.facts.revenue.periodEnd = '2026-09-26'
  expect(laterPeriod(a,[b])).toBe(b)
  for (const patch of [{periodEnd:'2030-01-01'}, {status:'missing'}, {basis:'quarter'}, {periodEnd:''}, {currency:'HKD'}]) {
    const next = structuredClone(b)
    Object.assign(next.snapshot.facts.revenue,patch)
    expect(laterPeriod(a,[next])).toBeNull()
  }
  b.snapshot.security.code = 'OTHER'
  expect(laterPeriod(a,[b])).toBeNull()
})
