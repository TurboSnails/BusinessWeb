import { describe, expect, it } from 'vitest'
import { contributionCheck, entryCnyFen, expectedInMonth, recentMonths } from './contributionCheck'
import type { Contribution } from './types'
import type { Entry } from '../return-attribution/types'

const monthly: Contribution = { id: 'c1', label: '工资定投', amount: { currency: 'CNY', amount: '5000.00' }, intervalMonths: 1, anchor: '2026-08-10', enabled: true, acknowledgedDates: [] }
const quarterly: Contribution = { ...monthly, id: 'c2', amount: { currency: 'CNY', amount: '3000.50' }, intervalMonths: 3, anchor: '2026-09-05' }
const entry = (date: string, kind: Entry['kind'], amount: string, currency: Entry['currency'] = 'CNY', rate = '1'): Entry =>
  ({ id: date + kind + amount, date, kind, currency, amount, rate, fee: '0', tax: '0' })

describe('定投预算与实际入金', () => {
  it('最近 6 个月从旧到新，跨年正确', () => {
    expect(recentMonths('2027-01-15', 3)).toEqual(['2026-11', '2026-12', '2027-01'])
  })

  it('按自然月汇总多条定投；锚点之前的月份不计，停用的不计', () => {
    expect(expectedInMonth(monthly, '2026-07')).toBe(0n)
    expect(expectedInMonth(monthly, '2026-12')).toBe(500000n)
    expect(expectedInMonth(quarterly, '2026-12')).toBe(300050n)
    expect(expectedInMonth(quarterly, '2026-11')).toBe(0n)
    expect(expectedInMonth({ ...monthly, enabled: false }, '2026-12')).toBe(0n)
  })

  it('只算入金与出金，美元按当日汇率折人民币；分红和换汇不算外部投入', () => {
    const rows = contributionCheck([monthly, quarterly], [
      entry('2026-12-10', 'deposit', '5000.00'),
      entry('2026-12-11', 'deposit', '400.00', 'USD', '7.1'),
      entry('2026-12-12', 'dividend', '300.00'),
      entry('2026-12-13', 'exchange', '1000.00'),
      entry('2026-11-20', 'withdraw', '200.00'),
    ], '2026-12-21')
    const dec = rows.at(-1)!
    expect(dec).toEqual({ month: '2026-12', expectedFen: 800050n, depositFen: 784000n, withdrawFen: 0n })
    expect(rows.at(-2)).toMatchObject({ month: '2026-11', expectedFen: 500000n, depositFen: 0n, withdrawFen: 20000n })
  })

  it('没有账本时实到为 null（待补），不当成零', () => {
    const rows = contributionCheck([monthly], null, '2026-12-21')
    expect(rows.every(r => r.depositFen === null && r.withdrawFen === null)).toBe(true)
    expect(rows.at(-1)?.expectedFen).toBe(500000n)
  })

  it('原币乘汇率四舍五入到分', () => {
    expect(entryCnyFen({ amount: '100.01', rate: '7.12345' })).toBe(71242n)
  })
})
