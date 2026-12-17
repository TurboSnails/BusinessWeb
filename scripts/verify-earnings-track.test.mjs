import { test } from 'node:test'
import assert from 'node:assert/strict'
import { verifyTrack } from './verify-earnings-track.mjs'

function example() {
  const f = { asOf: '2026-12-01', currency: 'USD', eps: 0, revenue: 88, analysts: 2, revenueAnalysts: 1, source: 'yahoo' }
  const result = { asOf: '2026-12-03', currency: 'USD', epsActual: 0.6, revenueActual: null, source: 'yahoo', revenuePeriodEnd: null }
  const item = { name: 'Sample', market: 'us', code: 'ABC', date: '2026-12-02', period: 'Q3', periodEnd: null }
  return {
    file: { schemaVersion: 1, asOf: result.asOf, events: [{ ...item, forecasts: [{ ...f }], result: { ...result } }] },
    versions: [{ today: f.asOf, items: [{ ...item, consensus: f }] }, { today: result.asOf, items: [{ ...item, result }] }],
  }
}

test('零预期保留，存档日期相同但事后出现或沿用均拒绝', () => {
  const { file, versions } = example()
  assert.equal(verifyTrack(file, versions).comparableEps, 1)
  versions[0].items[0].carried = true
  assert.throws(() => verifyTrack(file, versions), /日历证据/)
  versions[0].items[0].carried = false
  versions[0].today = '2026-12-02'
  assert.throws(() => verifyTrack(file, versions), /日历证据/)
})

test('即便新版日历同步改数也不能覆盖旧版预期和首见结果', () => {
  const { file, versions } = example()
  const previous = structuredClone(file)
  file.events[0].forecasts[0].eps = versions[0].items[0].consensus.eps = 3
  assert.throws(() => verifyTrack(file, versions, previous), /预期被改写/)
  file.events[0].result.epsActual = versions[1].items[0].result.epsActual = 1
  assert.throws(() => verifyTrack(file, versions, previous), /首见结果被修改/)
})

test('改写实际值、错配营收和重复事件均不能发布', () => {
  const { file, versions } = example()
  const event = file.events[0]
  event.result.epsActual = 2
  assert.throws(() => verifyTrack(file, versions), /结果无法追溯/)
  event.result.epsActual = 0.6
  event.result.revenueActual = 90
  assert.throws(() => verifyTrack(file, versions), /营收期末/)
  event.result.revenueActual = null
  file.events.push(event)
  assert.throws(() => verifyTrack(file, versions), /重复事件/)
})
