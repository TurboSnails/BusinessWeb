import { describe, expect, it } from 'vitest'
import { example, money, revise, validateBook } from './book'
import { parseBackup, serializeBackup } from './storage'

describe('归因账本验收', () => {
  it('买卖和分红分项与外币现金手算对平', () => {
    const r = validateBook(parseBackup(serializeBackup(example)), example.asOf)
    expect(r.totals).toEqual({
      deposits: 1000000n, withdrawals: 0n, netCapital: 1000000n,
      cash: 720480n, securities: 438000n, ending: 1158480n,
      realized: 28800n, unrealized: 87600n, dividends: 14200n, fees: 1420n, taxes: 1420n,
      securityFx: 20800n, cashFx: 9920n, exchangeFx: 0n, profit: 158480n, residual: 0n,
    })
    expect(money(-100000000000000001n)).toBe('−1,000,000,000,000,000.01')
  })

  it('编辑备注不改估值，改变股数撤下原市值，跨日撤下全部旧估值', () => {
    const sell = example.entries[4]
    expect(revise(example, sell.id, { ...sell, note: '结算' }).marks).toEqual(example.marks)
    const changed = revise(example, sell.id, { ...sell, shares: '3' })
    expect(changed.marks).toEqual([])
    expect(validateBook(changed, example.asOf).totals).toBeNull()
    const later = revise(example, sell.id, { ...sell, date: '2026-07-01' })
    expect(later).toMatchObject({ rates: {}, marks: [], asOf: '2026-07-01' })
    expect(() => validateBook(later, example.asOf)).toThrow(/晚于今天/)
  })

  it('拒绝删除关键入金，拒绝导入不匹配的市值', () => {
    expect(() => validateBook(revise(example, 'a', null), example.asOf)).toThrow(/现金不足/)
    expect(() => validateBook({ ...example, marks: [{ ...example.marks[0], shares: '4' }] }, example.asOf)).toThrow(/份额/)
  })
})
