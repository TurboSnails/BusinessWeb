import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyFactsetInsight } from './lib/factset-insight.mjs'

const url = d => `https://advantage.factset.com/x/EarningsInsight_${d}.pdf`
const rows = [
  { date: '2026-11-13', url: url('111326'), quarter: 'Q3 2026', kind: 'blended', growth: 31.9, nextQuarter: 'Q4 2026', nextGrowth: 28.3,
    fpe: 18.3, epsChange: { quarter: 'third', since: 'September 30', value: 3.3 }, cy: { 2026: 33.3, 2027: 16.2 } },
  { date: '2026-12-04', url: url('120426'), quarter: 'Q4 2026', kind: 'estimated', growth: 29.5, nextQuarter: 'Q1 2027', nextGrowth: 20.8,
    fpe: 17.5, epsChange: { quarter: 'third', since: 'September 30', value: 4.8 }, cy: { 2026: 34.4, 2027: 16.5 } },
  { date: '2026-12-11', url: url('121126'), quarter: 'Q4 2026', kind: 'estimated', growth: 29.4, nextQuarter: 'Q1 2027', nextGrowth: 20.5,
    fpe: 16.6, epsChange: { quarter: 'third', since: 'September 30', value: -5.1 }, cy: { 2026: 34.4, 2027: 16.3 } },
]
const series = {
  spxEarningsNow: { name: '旧名', unit: '%', history: [['2026-11-13', 31.9]], refreshError: '旧错误' },
  spxFactSetFpe: { name: 'FPE', unit: '倍', scope: 's', frequency: '周频', benchmark5y: 19.8,
    history: [['2026-09-30', 19], ['2026-11-13', 18.3], ['2026-11-20', 17.1]] },
  other: { history: [['2026-01-01', 1]] },
}

test('盈利读数逐期并入，最新一期决定名称、口径与来源', () => {
  const out = applyFactsetInsight(series, rows)
  assert.deepEqual(out.spxEarningsNow.history, [['2026-11-13', 31.9], ['2026-12-04', 29.5], ['2026-12-11', 29.4]])
  assert.equal(out.spxEarningsNow.name, '标普 500 四季度盈利同比（预估）')
  assert.match(out.spxEarningsNow.scope, /2026 年四季度盈利同比预估/)
  assert.equal(out.spxEarningsNow.source, url('121126'))
  assert.equal(out.spxEarningsNow.releasedAt, '2026-12-11')
  assert.equal(out.spxEarningsNow.refreshError, undefined)
  assert.equal(out.spxEarningsNextQuarter.name, '标普 500 一季度盈利增长预期')
  assert.deepEqual(out.spxEarningsThisYear.history.map(p => p[1]), [33.3, 34.4, 34.4])
  assert.equal(out.spxEarningsThisYear.name, '标普 500 2026 年盈利增长预期')
  assert.deepEqual(out.spxEarningsNextYear.history.at(-1), ['2026-12-11', 16.3])
  assert.deepEqual(out.spxForwardEpsChange.history.at(-1), ['2026-12-11', -5.1])
  assert.equal(out.spxForwardEpsChange.name, '标普 500 预期 EPS 较三季度末变化')
  assert.match(out.spxForwardEpsChange.scope, /2026 年 9 月 30 日/)
  assert.equal(out.other, series.other)
})

test('前瞻市盈率只追加已有最新日期之后的周报，保留原有字段', () => {
  const out = applyFactsetInsight(series, rows)
  assert.deepEqual(out.spxFactSetFpe.history, [['2026-09-30', 19], ['2026-11-13', 18.3], ['2026-11-20', 17.1], ['2026-12-04', 17.5], ['2026-12-11', 16.6]])
  assert.equal(out.spxFactSetFpe.benchmark5y, 19.8)
  assert.equal(out.spxFactSetFpe.name, 'FPE')
  assert.equal(out.spxFactSetFpe.releasedAt, '2026-12-11')
})

test('1 月的周报：基准季末在上一年，本年切到新的一年', () => {
  const jan = [{ date: '2027-01-08', url: url('010827'), quarter: 'Q4 2026', kind: 'estimated', growth: 28, fpe: 16,
    epsChange: { quarter: 'fourth', since: 'December 31', value: 0.4 }, cy: { 2026: 34, 2027: 16 } }]
  const out = applyFactsetInsight({}, jan)
  assert.match(out.spxForwardEpsChange.scope, /2026 年 12 月 31 日/)
  assert.equal(out.spxEarningsThisYear.name, '标普 500 2027 年盈利增长预期')
  assert.deepEqual(out.spxEarningsThisYear.history, [['2027-01-08', 16]])
  assert.equal(out.spxFactSetFpe, undefined)
})

test('没有周报记录时原样返回', () => {
  assert.equal(applyFactsetInsight(series, []), series)
})
