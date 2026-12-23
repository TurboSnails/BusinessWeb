import test from 'node:test'
import assert from 'node:assert/strict'
import { addDays, isTradingDay } from './lib/trading-calendar.mjs'
import { extendValuation, monthlyAverages, parseShillerCsv, settleMonths } from './lib/shiller-valuation.mjs'

const sessions = (from, to) => {
  const out = []
  for (let day = from; day <= to; day = addDays(day, 1)) if (isTradingDay('us', day)) out.push(day)
  return out
}
const flat = (from, to, price) => sessions(from, to).map(day => [day, price])
const rows = [
  { month: '2026-09', price: 7600, dividend: 82, earnings: 295, cape: 40 },
  { month: '2026-10', price: 7700, dividend: null, earnings: null, cape: 40.4 },
  { month: '2026-11', price: 7400, dividend: null, earnings: null, cape: 38.4 },
]
const previous = [['2026-09-01', 25.76], ['2026-10-01', 26.1], ['2026-11-01', 25.73], ['2026-11-20', 23.55]]

test('走完的月份用月均价记一行，当月只留最新收盘；断更那天的临时读数不再代表整个月', () => {
  const closes = [...flat('2026-11-02', '2026-11-30', 7400), ...flat('2026-12-01', '2026-12-22', 7318)]
  assert.deepEqual(extendValuation('spxPe', { rows, closes, previous, from: '2026-11' }),
    [['2026-11-01', 25.08], ['2026-12-22', 24.81]])
  const cape = [['2026-09-01', 40.1], ['2026-10-01', 40.6], ['2026-11-20', 36.44]]
  assert.deepEqual(extendValuation('shillerCape', { rows, closes, previous: cape, from: '2026-11' }),
    [['2026-11-01', 38.4], ['2026-12-22', 37.97]])
  const dy = [['2026-09-30', 1.08], ['2026-10-31', 1.06], ['2026-11-20', 1.17]]
  assert.deepEqual(extendValuation('spxDividendYield', { rows, closes, previous: dy, from: '2026-11' }),
    [['2026-11-30', 1.11], ['2026-12-22', 1.12]])
})

test('12 月最后一个交易日收盘后，12 月就按月均价定稿；跨年后接着记 1 月', () => {
  const december = [...flat('2026-11-02', '2026-11-30', 7400), ...flat('2026-12-01', '2026-12-31', 7300)]
  assert.deepEqual(extendValuation('spxPe', { rows, closes: december, previous, from: '2026-11' }).at(-1), ['2026-12-01', 24.75])
  assert.deepEqual(extendValuation('spxPe', { rows, closes: [...december, ['2027-01-04', 7250]], previous, from: '2026-11' }).slice(-2),
    [['2026-12-01', 24.75], ['2027-01-04', 24.58]])
})

test('月末那天没有收盘就不算整月', () => {
  const closes = flat('2026-11-02', '2026-11-27', 7400)
  assert.equal(monthlyAverages(closes, '2026-11').size, 0)
  assert.deepEqual(extendValuation('spxPe', { rows, closes, previous, from: '2026-11' }), [['2026-11-27', 25.08]])
})

test('口径对不上、盈利太旧或没有新收盘时不接', () => {
  const closes = flat('2026-11-02', '2026-11-30', 7400)
  assert.throws(() => extendValuation('spxPe', { rows, closes, previous: [['2026-09-01', 20], ['2026-11-20', 23]], from: '2026-11' }), /相差/)
  assert.throws(() => extendValuation('spxPe', { rows, closes: flat('2027-06-01', '2027-06-10', 7400), previous, from: '2026-11' }), /太旧/)
  assert.throws(() => extendValuation('spxPe', { rows, closes: [], previous, from: '2026-11' }), /没有更新/)
})

test('月份走完后去掉逐日累积的临时读数，当月的保留；没有月度行的月份不动', () => {
  assert.deepEqual(settleMonths([['2026-10-01', 1], ['2026-10-15', 2], ['2026-11-18', 3], ['2026-12-01', 4], ['2026-12-22', 5]]),
    [['2026-10-01', 1], ['2026-11-18', 3], ['2026-12-01', 4], ['2026-12-22', 5]])
  assert.deepEqual(settleMonths([['2026-10-20', 1], ['2026-10-31', 2], ['2026-11-18', 3]]), [['2026-10-31', 2], ['2026-11-18', 3]])
})

test('CSV 表头变了或行数太少就拒绝', () => {
  assert.throws(() => parseShillerCsv('Date,Price\n2026-01-01,1'), /表头/)
})
