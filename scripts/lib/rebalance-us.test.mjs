import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spyPaymentConflicts, verifyQuotes, verifyPayments } from './rebalance-us.mjs'

const days = ['2023-04-03', '2023-04-04', '2023-04-06', '2023-04-10']
const quotes = {
  unit: 'USD', zone: 'America/New_York', events: {},
  rows: Object.fromEntries(days.map(d => [d, [11, 10, 12, 9, 35]])),
}

test('四价、成交量、日历和公司行动同时成立才能接受行情', () => {
  verifyQuotes('SPY', quotes, days)
  for (const row of [[11, 10], [11, 10, 10, 9, 35], [11, 10, 12, 11, 35], [11, 10, 12, 9, 0]]) {
    assert.throws(() => verifyQuotes('SPY', { ...quotes, rows: { ...quotes.rows, [days[0]]: row } }, days), /2023-04-03/)
  }
  assert.throws(() => verifyQuotes('SPY', { ...quotes, rows: { ...quotes.rows, '2023-04-07': quotes.rows[days[0]] } }, days), /非交易日/)
  for (const event of ['splits', 'capitalGains'])
    assert.throws(() => verifyQuotes('SPY', { ...quotes, events: { [event]: [[days[0], 2]] } }, days), /尚未核对/)
})

test('派付日可以遇到休市或在窗口之后，均不构成可用余额', () => {
  const events = [[days[0], days[1], '2023-04-07', 1], [days[2], days[3], '2023-04-11', 2]]
  const got = verifyPayments('IEF', { [days[0]]: 1, [days[2]]: 2 }, events, days)
  assert.deepEqual(got, { count: 2, sameDay: [], nonSession: ['2023-04-07'], afterWindow: ['2023-04-11'], cashAvailableAt: null })
  assert.deepEqual(verifyPayments('SPY', { [days[0]]: 2 }, [[days[0], null, days[0]]], days).sameDay, [days[0]])
})

test('拒绝漏日、重复、金额冲突、非交易日除息和倒序日期', () => {
  const event = [days[0], days[1], days[3], 1]
  for (const events of [[], [event, event], [[...event.slice(0, 3), 2]], [[days[0], days[2], days[1], 1]],
    [[days[0], days[1], '2023-04-31', 1]], [[days[0], null, days[1], 1]]])
    assert.throws(() => verifyPayments('IEF', { [days[0]]: 1 }, events, days))
  assert.throws(() => verifyPayments('SPY', { '2023-04-07': 1 }, [['2023-04-07', null, days[3]]], days), /除息日/)
  assert.throws(() => verifyPayments('SPY', { [days[0]]: 1 }, [[days[0], days[1], days[0]]], days), /派付日期顺序/)
})

test('保留 SPY 两份相冲突的派付记录和发行人的登记日，不为长窗口选定可用日期', () => {
  const ex = '2006-06-16'
  const [conflict] = spyPaymentConflicts({ [ex]: ex }, [ex, '2006-06-20', '2006-07-31'])
  assert.equal(conflict.exOn, ex)
  assert.equal(conflict.status, 'unresolved')
  assert.deepEqual(conflict.reasons, ['issuer-pay-before-record', 'sources-disagree-on-pay-date'])
  assert.deepEqual(conflict.observations.map(({ recordOn, payOn }) => [recordOn, payOn]),
    [['2006-06-20', ex], [undefined, '2006-07-31']])
  assert.equal(conflict.resolvedPayOn, null)
  assert.equal(conflict.cashAvailableAt, null)
  assert.deepEqual(spyPaymentConflicts({}, days), [])
  assert.throws(() => spyPaymentConflicts({ [ex]: '2006-07-31' }, [ex]), /存档派付日/)
})
