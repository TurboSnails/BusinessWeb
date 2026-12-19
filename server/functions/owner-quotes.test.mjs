import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseQuotes } from './owner-quotes.js'

const line = (code, price, time = '15:12:00') => {
  const fields = Array(36).fill('')
  fields[2] = code + '.OQ'
  fields[3] = price
  fields[4] = price - 1
  fields[30] = '2026-12-16 ' + time
  fields[35] = 'USD'
  return 'v_us' + code + '="' + fields.join('~') + '";'
}
test('quotes match by code, reject partial, stale, duplicate, mismatched and invalid batches', () => {
  const parse = text => parseQuotes(text, ['GOOG', 'MSFT'])
  const a = line('MSFT', 420)
  const b = line('GOOG', 260, '15:11:59')
  assert.deepEqual(parse(a + b), { asOf: '2026-12-16 15:12:00', prices: { GOOG: 260, MSFT: 420 }, previousClose: { GOOG: 259, MSFT: 419 } })
  assert.deepEqual(parse(a + b.replace('~259~', '~0~')).previousClose, { MSFT: 419 })
  for (const bad of ['', a, b.replace('GOOG.OQ', 'GOOGL.OQ'), b.replace('USD', 'HKD'), b.replace('15:11', '14:11'), line('GOOG', 0), line('GOOG', 'NaN'), b + b]) {
    assert.throws(() => parse(a + bad))
  }
})

test('after the close, NYSE auction stamps (16:05:51) and Nasdaq stamps (16:00:02) form one batch', () => {
  const batch = parseQuotes(line('MSFT', 452, '16:00:02') + line('AXP', 302, '16:05:51'), ['MSFT', 'AXP'])
  assert.equal(batch.asOf, '2026-12-16 16:05:51')
  assert.throws(() => parseQuotes(line('MSFT', 452, '15:40:00') + line('AXP', 302, '16:05:51'), ['MSFT', 'AXP']))
})
