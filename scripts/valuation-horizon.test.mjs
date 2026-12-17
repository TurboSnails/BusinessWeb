import assert from 'node:assert/strict'
import test from 'node:test'
import { PAUSED_SCENARIO_CHANGE } from '../src/data/scenarioPrice.ts'
import { reviewHorizon } from './lib/valuation-horizon.mjs'

function fixture(dividend = false) {
  const market = 'us', code = 'TEST', asOf = '2026-12-16'
  const name = dividend ? 'Dividend' : 'PE'
  const inputs = dividend ? { dividendRate: 2, targetYields: [10, 5, 4] }
    : { rawEpsForward: 2, epsForward: 2, researchMultiples: { low: 10, base: 20, high: 25 } }
  const r = {
    market, code, key: 'us:TEST', currency: 'USD', asOf, status: 'conditional',
    value: { kind: 'undated', date: null, primaryMethod: name, low: 20, base: 40, high: 50 },
    methods: [{ name, inputs, values: [20, 40, 50], applicable: true }],
    sources: [{ id: 'yahoo-batch', url: 'snapshot.json', asOf }], assumptions: [], missing: [], risk: '', expectations: '',
  }
  const c = { market, code, scenarios: [{ name: '基准', assumption: dividend ? '年化股息' : '2027E EPS $3' }] }
  return { r, c }
}

test('原稿的盈利财年与本次快照、兑现日分开，不改原记录', () => {
  const { r, c } = fixture()
  const copy = structuredClone(r)
  const out = reviewHorizon(r, c)
  assert.deepEqual(r, copy)
  assert.deepEqual(out.value, r.value)
  assert.equal(out.methods[0].inputs.researchPeriodLabel, '2027E EPS')
  assert.equal(out.methods[0].inputs.forecastPeriod, null)
  assert.equal(out.methods[0].inputs.targetDate, null)
  r.value.kind = 'future'
  assert.equal(reviewHorizon(r, c), r)
})

test('无派息期间只复算股息率敏感性，反推盈利则写出来源', () => {
  const { r, c } = fixture(true)
  assert.match(reviewHorizon(r, c).pricing, /特别股息/)
  r.methods[0].inputs.targetYields[1] = 6
  assert.throws(() => reviewHorizon(r, c), /三档/)
  const other = fixture()
  other.r.methods[0].inputs.rawEpsForward = null
  assert.match(reviewHorizon(other.r, other.c).methods[0].formula, /报价 ÷ 前瞻市盈率/)
})

test('暂停旧模型后不重新发布任何数值方法或价差', () => {
  const { r, c } = fixture()
  c.scenarios[0].change = PAUSED_SCENARIO_CHANGE
  const out = reviewHorizon(r, c)
  assert.equal(out.status, 'insufficient')
  assert.equal(out.value, null)
  assert.equal(out.comparison, null)
  assert.equal(out.methods[0].values, null)
  assert.deepEqual(out.methods[0].inputs.archivedValues, [20, 40, 50])
})

test('主体、报价时点、三档任一不符即中止批次', () => {
  const { r, c } = fixture()
  assert.throws(() => reviewHorizon(r, { ...c, market: 'hk' }), /身份/)
  r.sources[0].asOf = '2026-12-17'
  assert.throws(() => reviewHorizon(r, c), /同期/)
  r.sources[0].asOf = r.asOf
  r.value.high += 0.01
  assert.throws(() => reviewHorizon(r, c), /三档/)
})
