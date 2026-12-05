import assert from 'node:assert/strict'
import test from 'node:test'
import { filingDeadline, isScheduledRefreshDate, nextPeriodEnd, usFederalHolidays } from './thirteenf-calendar.mjs'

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


test('允许 2027 年 2 月和 5 月顺延后的截止日加 2 天或 7 天', () => {
  for (const day of ['2027-02-18', '2027-02-23', '2027-05-19', '2027-05-24']) {
    assert.equal(isScheduledRefreshDate(new Date(day + 'T06:00:00Z')), true, day)
  }
  for (const day of ['2027-02-16', '2027-02-17', '2027-02-21', '2027-02-24', '2027-05-16', '2027-05-18', '2027-05-21', '2027-05-25', '2027-06-19']) {
    assert.equal(isScheduledRefreshDate(new Date(day + 'T06:00:00Z')), false, day)
  }
})
