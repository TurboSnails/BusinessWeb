import assert from 'node:assert/strict'
import test from 'node:test'
import { filingDeadline, nextPeriodEnd, usFederalHolidays } from './thirteenf-calendar.mjs'

test('截止日顺延', () => {
  assert.equal(filingDeadline('2026-09-30'), '2026-11-16')
  assert.equal(filingDeadline('2026-12-31'), '2027-02-16')
  assert.equal(filingDeadline('2026-03-31'), '2026-05-15')
  assert.equal(filingDeadline('2026-06-30'), '2026-08-14')
})

test('下一期报告期末', () => {
  assert.equal(nextPeriodEnd('2026-09-30'), '2026-12-31')
  assert.equal(nextPeriodEnd('2026-12-31'), '2027-03-31')
})

test('联邦固定日期假日包含跨年的补休日', () => {
  assert.ok(usFederalHolidays(2027).has('2027-12-31'))
  assert.ok(usFederalHolidays(2027).has('2027-07-05'))
  assert.ok(usFederalHolidays(2027).has('2027-06-18'))
  assert.ok(usFederalHolidays(2026).has('2026-11-26'))
})
