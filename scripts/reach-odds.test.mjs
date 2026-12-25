import test from 'node:test'
import assert from 'node:assert/strict'
import { countHits, forwardDrop, monthEnds, summarize, tiers, volatility } from './reach-odds.mjs'
import { envelopeFor } from './lib/dataset-specs.mjs'

test('只看月末之后的收盘，跌到门槛当天就算，缺价或没走完不算', () => {
  const prices = [100, 105, 95, 60]
  assert.ok(Math.abs(forwardDrop(prices, 0, 1) + 5) < 1e-10)
  assert.deepEqual(countHits([forwardDrop(prices, 0, 2)]).hits, [1, 1, 0, 0, 0, 0, 0, 0])
  assert.deepEqual(countHits([forwardDrop(prices, 0, 3)]).hits, Array(8).fill(1))
  assert.equal(forwardDrop(prices, 1, 3), null)
  assert.equal(forwardDrop([100, 0, 75], 0, 2), 25)
  assert.equal(forwardDrop([100, 0, 0], 0, 2), null)
  assert.equal(forwardDrop([100, null, 60], 0, 2), null)
  assert.deepEqual(monthEnds(['2005-12-30', '2006-01-30', '2006-01-31', '2006-02-28', '2006-03-01']), [2, 3])
})

test('一个月一只全中，另一个月三只都没中，按月一半，合并四分之一', () => {
  const rows = [[30], [0, 0, 0]].map((v, i) => ({ month: '2020-0' + (i + 1), ...countHits(v) }))
  const { monthly, pooled, count, years } = summarize(rows, true)
  assert.equal(count, 4)
  assert.equal(monthly[5], 0.5)
  assert.equal(pooled[5], 0.25)
  assert.equal(monthly[7], 0)
  assert.deepEqual(years, {})
  const months = Array.from({ length: 12 }, (_, i) => ({ ...rows[i % 2], month: '2020-' + String(i + 1).padStart(2, '0') }))
  assert.equal(summarize(months, true).years['2020'][5], 0.5)
})

test('波动只用起点及以前，缺一年不分档，各市场每个月单独排', () => {
  // log(2), -log(2) 的样本标准差是 sqrt(2) * log(2)。
  assert.ok(Math.abs(volatility([1, 2, 1, 999], 2, 2) - Math.SQRT2 * Math.log(2)) < 1e-12)
  assert.equal(volatility([1, 2], 1, 2), null)
  assert.equal(volatility([1, null, 2], 2, 2), null)
  assert.deepEqual([...tiers([0.3, null, 0.1, 0.2])], [[2, 'low'], [3, 'mid'], [0, 'high']])
})

test('年度外壳用实际最后收盘日', () => {
  const body = { markets: { cn: { lastClose: '2026-12-25' }, hk: { lastClose: '2026-12-24' } } }
  const meta = envelopeFor('reach-odds.json', body)
  assert.equal(meta.frequency, 'annual')
  assert.equal(meta.calendar, 'days')
  assert.equal(meta.expectedLagDays, 380)
  assert.equal(meta.asOf, '2026-12-25')
})
