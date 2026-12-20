import assert from 'node:assert/strict'
import test from 'node:test'
import { combineSections, contractCalendar, contractPair, leaseRows, mergeRecent, premiumRows, sections } from './lib/silver-physical.mjs'
import { envelopeFor } from './lib/dataset-specs.mjs'

const calendar = contractCalendar(2024, 2027)
const contract = symbol => calendar.find(c => c.symbol === symbol)
const pair = day => contractPair(day, calendar).map(c => c.symbol)

test('合约月末与前月末计营业日，扣周末、Memorial Day 和 Good Friday', () => {
  assert.deepEqual(contract('SIZ26'), { symbol: 'SIZ26', firstNotice: '2026-11-30', lastTrade: '2026-12-29' })
  assert.deepEqual(contract('SIH27'), { symbol: 'SIH27', firstNotice: '2027-02-26', lastTrade: '2027-03-29' })
  assert.deepEqual(contract('SIK27'), { symbol: 'SIK27', firstNotice: '2027-04-30', lastTrade: '2027-05-26' })
  assert.equal(contract('SIH24').lastTrade, '2024-03-26')
})

test('只选相邻主力月，在首个通知日当天换月，跨年继续', () => {
  assert.deepEqual(pair('2026-11-27'), ['SIZ26', 'SIH27'])
  assert.deepEqual(pair('2026-11-30'), ['SIH27', 'SIK27'])
  assert.deepEqual(pair('2027-02-26'), ['SIK27', 'SIN27'])
})

test('溢价用未舍入价格和汇率计算，只输出三地均有报价的日期，按日期排序', () => {
  const sge = new Map([['2026-12-17', 113 * 32.1507 * 7], ['2026-12-16', 100], ['2026-12-15', 100], ['2026-12-14', 103.0001 * 32.1507 * 7]])
  const ny = new Map([['2026-12-18', 100], ['2026-12-17', 100], ['2026-12-15', 100], ['2026-12-14', 100]])
  const fx = new Map([['2026-12-18', 7], ['2026-12-17', 7], ['2026-12-16', 7], ['2026-12-14', 7]])
  assert.deepEqual(premiumRows(sge, ny, fx), [
    ['2026-12-14', 103, 100, 7, 3, -8.85], ['2026-12-17', 113, 100, 7, 13, 0],
  ])
})

test('按自然日 ACT/360 年化，SOFR 仅向前取，近远月及连续价分别对齐', () => {
  const ny = new Map([['2026-12-18', 42], ['2026-12-17', 41], ['2026-12-16', 40], ['2026-12-15', 39]])
  const sofr = new Map([['2026-12-18', 4.5], ['2026-12-16', 4]])
  const prices = new Map([
    ['SIH27', new Map([['2026-12-15', 50], ['2026-12-17', 50], ['2026-12-18', 50]])],
    ['SIK27', new Map([['2026-12-15', 49.5], ['2026-12-16', 50], ['2026-12-17', 50.5], ['2026-12-18', 49.5]])],
  ])
  assert.deepEqual(leaseRows(ny, sofr, calendar, prices), [
    ['2026-12-17', 41, -2.21, 4, 6.21, 'SIH27', 'SIK27', 58],
    ['2026-12-18', 42, 10.71, 4.5, -6.21, 'SIH27', 'SIK27', 58],
  ])
  // 报价库里没有当时应选的近月，不可改拿远月来补。
  const historicalDay = '2026-11-27'
  const laterContracts = new Map([
    ['SIH27', new Map([[historicalDay, 45]])],
    ['SIK27', new Map([[historicalDay, 46]])],
  ])
  assert.deepEqual(leaseRows(new Map([[historicalDay, 42]]), new Map([[historicalDay, 4]]), calendar, laterContracts), [])
})

test('旧行冻结，最近十个交易日允许修订，临时缺报价不删除历史', () => {
  const days = ['04', '05', '06', '07', '08', '11', '12', '13', '14', '15', '18', '19', '20'].map(n => '2026-05-' + n)
  const old = days.slice(0, 12).map(d => [d, 'old'])
  const fresh = days.filter(d => d !== days[6]).map(d => [d, 'new'])
  assert.deepEqual(mergeRecent(old, fresh), days.map((d, i) => [d, i < 3 || i === 6 ? 'old' : 'new']))
  assert.deepEqual(mergeRecent(old.slice(0, 1), fresh), [old[0], ...fresh.slice(1)])
})

test('单边失败或返回倒退数据，保留该部分，另一边追加；asOf 取较早日期', () => {
  const previous = Object.fromEntries(Object.entries(sections).map(([k, v]) => [k, { ...v, rows: [['2026-12-17', 1]] }]))
  for (const [failed, live] of [['premium', 'lease'], ['lease', 'premium']]) {
    for (const unavailable of [undefined, [], [['2026-12-15', 2]]]) {
      const { payload, status } = combineSections(previous, { [failed]: unavailable, [live]: [['2026-12-18', 3]] })
      const next = envelopeFor('silver-physical.json', payload, { status })
      assert.equal(next.status, 'partial')
      assert.equal(next.asOf, '2026-12-17')
      assert.deepEqual(next[failed], previous[failed])
      assert.equal(next[live].rows.length, 2)
    }
  }
  const first = combineSections(null, { premium: [['2026-12-17', 1]] })
  assert.equal(first.status, 'partial')
  assert.deepEqual(first.payload.lease.rows, [])
  const complete = combineSections(previous, { premium: [['2026-12-17', 1]], lease: [['2026-12-18', 2]] })
  assert.equal(complete.status, 'complete')
  assert.equal(envelopeFor('silver-physical.json', complete.payload).asOf, '2026-12-17')
})
