import assert from 'node:assert/strict'
import test from 'node:test'
import { commonClose } from './lib/etf-common-close.mjs'
import { shadowChecks } from '../src/features/strategy-lab/monitor/shadowChecks.ts'

const end = '2026-12-31'
const prices = {
  SPY: [['2026-12-29', 1], [end, 2], ['2027-01-01', 3], ['2027-01-04', 4]],
  XLP: [['2026-12-29', 1], ['2026-12-30', 1], [end, 2], ['2027-01-01', 3], ['2027-01-04', 0]],
}
const first = new Date('2027-01-01T09:00Z')
test('共同观测去掉休市、未收盘、非正数，取真实交集并拒绝倒退', () => {
  const close = (at, previous) => commonClose(prices, ['SPY', 'XLP'], new Date(at), previous)
  assert.equal(close('2026-12-31T20:59Z'), '2026-12-29')
  assert.equal(close('2026-12-31T21:00Z'), end)
  assert.equal(close(first), end)
  assert.equal(close('2027-01-04T21:00Z'), end)
  assert.throws(() => close(first, '2027-01-04'), /倒退/)
  assert.throws(() => commonClose(prices, ['SPY', 'XLV'], first), /XLV/)
})
for (const key of ['sector', 'defensive']) {
  test(key + ' 月初等待限于首个收盘数据到期前，部分失败、过期和日期不符不能通过', () => {
    const file = { current: { month: '2027-01', period: null }, latestCommonClose: end, asOf: end, status: 'complete', until: '2027-11' }
    const check = (patch = {}, now = first) => shadowChecks(key, { ...file, ...patch }, new Date(now))[0].status
    assert.equal(check(), 'pending')
    assert.equal(check({}, '2027-01-04T20:59Z'), 'pending')
    assert.equal(check({}, '2027-01-04T21:00Z'), 'pending')
    assert.equal(check({}, '2027-01-05T00:00Z'), 'broken')
    for (const patch of [{ status: 'partial' }, { latestCommonClose: null }, { asOf: '2026-12-30' },
      { latestCommonClose: '2026-12-30', asOf: '2026-12-30' }, { current: null }, { current: { month: '2027-02', period: null } }])
      assert.equal(check(patch), 'broken')
    const current = { month: '2027-01', period: [end, '2027-01-04'] }
    assert.equal(check({ current }, '2027-01-05T02:00Z'), 'broken')
    assert.equal(check({ current, asOf: '2027-01-04', latestCommonClose: '2027-01-04' }, '2027-01-05T02:00Z'), 'ok')
    assert.equal(check({ current: null }, '2027-12-05T02:00Z'), 'ok')
  })
}
