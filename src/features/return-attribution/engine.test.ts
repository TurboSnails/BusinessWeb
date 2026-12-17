import { describe, expect, it } from 'vitest'
import { calculate } from './engine'
import type { Entry, Ledger, Mark } from './types'

let seq = 0
const e = (p: Partial<Entry> & Pick<Entry, 'kind' | 'currency' | 'amount'>): Entry => ({
  id: `e${++seq}`, date: '2026-01-02', rate: p.currency === 'CNY' ? '1' : '7', fee: '0.00', tax: '0.00', ...p,
})
const ledger = (entries: Entry[], marks: Mark[] = [], rates: Ledger['rates'] = {}, asOf = '2026-03-01'): Ledger =>
  ({ version: 1, asOf, entries, marks, rates })
const errs = (l: Ledger) => calculate(l).errors.map(x => x.message).join('|')

describe('单币种人民币：买卖分红手续费', () => {
  // 现金 100000-10005+4992+180=95167；已实现 5000-4000=1000；未实现 7000-6000=1000
  const l = ledger([
    e({ kind: 'deposit', currency: 'CNY', amount: '100000.00' }),
    e({ kind: 'buy', currency: 'CNY', amount: '10000.00', symbol: '600000', shares: '1000', fee: '5.00' }),
    e({ kind: 'sell', currency: 'CNY', amount: '5000.00', symbol: '600000', shares: '400', fee: '3.00', tax: '5.00' }),
    e({ kind: 'dividend', currency: 'CNY', amount: '200.00', symbol: '600000', tax: '20.00' }),
  ], [{ currency: 'CNY', symbol: '600000', shares: '600', amount: '7000.00' }])
  it('分解精确', () => {
    const r = calculate(l)
    expect(r.errors).toEqual([])
    expect(r.missing).toEqual([])
    expect(r.totals).toMatchObject({
      deposits: 10000000n, withdrawals: 0n, netCapital: 10000000n, realized: 100000n, unrealized: 100000n,
      dividends: 20000n, fees: 800n, taxes: 2500n, securityFx: 0n, cashFx: 0n, exchangeFx: 0n,
      cash: 9516700n, securities: 700000n, ending: 10216700n, profit: 216700n, residual: 0n,
    })
    expect(r.cash).toEqual([{ currency: 'CNY', balance: 9516700n, valueCny: 9516700n, fx: 0n }])
    const p = r.positions[0]
    expect(p).toMatchObject({ shares: '600', cost: 600000n, value: 700000n, realized: 100000n, unrealized: 100000n, profit: 216700n })
  })
})

describe('多币种：换汇、FIFO 跨批卖出、分红、现金汇兑', () => {
  const entries = [
    e({ kind: 'deposit', currency: 'CNY', amount: '100000.00', date: '2026-01-02' }),
    e({ kind: 'exchange', currency: 'CNY', amount: '72000.00', toCurrency: 'USD', toAmount: '10000.00', toRate: '7.25', date: '2026-01-03' }),
    e({ kind: 'buy', currency: 'USD', amount: '3000.00', symbol: 'X', shares: '10', rate: '7.1', fee: '1.00', date: '2026-01-04' }),
    e({ kind: 'buy', currency: 'USD', amount: '2000.00', symbol: 'X', shares: '5', rate: '7.3', date: '2026-01-05' }),
    e({ kind: 'sell', currency: 'USD', amount: '4800.00', symbol: 'X', shares: '12', rate: '7.4', fee: '2.00', tax: '3.00', date: '2026-02-01' }),
    e({ kind: 'dividend', currency: 'USD', amount: '50.00', symbol: 'X', rate: '7.3', tax: '5.00', date: '2026-02-10' }),
  ]
  const marks: Mark[] = [{ currency: 'USD', symbol: 'X', shares: '3', amount: '1500.00' }]
  it('手算分项', () => {
    const r = calculate(ledger(entries, marks, { USD: '7.5' }))
    expect(r.errors).toEqual([])
    expect(r.totals).toEqual({
      deposits: 10000000n, withdrawals: 0n, netCapital: 10000000n,
      realized: 740000n, unrealized: 225000n, dividends: 36500n, fees: 2190n, taxes: 5870n,
      securityFx: 122000n, cashFx: 138810n, exchangeFx: 50000n,
      cash: 2800000n + 7379250n, securities: 1125000n, ending: 11304250n, profit: 1304250n, residual: 0n,
    })
    expect(r.cash.map(c => [c.currency, c.balance, c.valueCny, c.fx])).toEqual([
      ['CNY', 2800000n, 2800000n, 0n], ['USD', 983900n, 7379250n, 138810n],
    ])
    expect(r.positions[0]).toMatchObject({
      shares: '3', cost: 120000n, value: 150000n, valueCny: 1125000n, realized: 740000n, unrealized: 225000n,
      fx: 122000n, dividends: 36500n, fees: 2190n, taxes: 5870n,
    })
  })
  it('缺估值、缺汇率：totals 为 null，但仍返回已知字段', () => {
    const r = calculate(ledger(entries))
    expect(r.errors).toEqual([])
    expect(r.totals).toBeNull()
    expect(r.missing).toEqual(['USD X 缺少期末市值', '缺少 USD 期末汇率'])
    expect(r.positions[0]).toMatchObject({ shares: '3', cost: 120000n, value: null, valueCny: null, unrealized: null, fx: null, profit: null, realized: 740000n, dividends: 36500n })
    expect(r.cash.find(c => c.currency === 'USD')).toMatchObject({ balance: 983900n, valueCny: null, fx: null })
    expect(r.cash.find(c => c.currency === 'CNY')).toMatchObject({ balance: 2800000n, valueCny: 2800000n })
  })
  it('份额不符进入 missing，市值不采信', () => {
    const r = calculate(ledger(entries, [{ currency: 'USD', symbol: 'X', shares: '4', amount: '1500.00' }], { USD: '7.5' }))
    expect(r.totals).toBeNull()
    expect(r.missing).toHaveLength(1)
    expect(r.missing[0]).toContain('不符')
    expect(r.positions[0].value).toBeNull()
  })
  it('有市值缺汇率：保留原币市值', () => {
    const r = calculate(ledger(entries, marks))
    expect(r.missing).toEqual(['缺少 USD 期末汇率'])
    expect(r.positions[0]).toMatchObject({ value: 150000n, valueCny: null, unrealized: null })
  })
})

describe('清仓与零现金不需要期末汇率', () => {
  it('美元全部入出，无期末汇率也出总计', () => {
    const r = calculate(ledger([
      e({ kind: 'deposit', currency: 'USD', amount: '1000.00', rate: '7' }),
      e({ kind: 'buy', currency: 'USD', amount: '1000.00', symbol: 'AAPL', shares: '10', rate: '7' }),
      e({ kind: 'sell', currency: 'USD', amount: '1200.00', symbol: 'AAPL', shares: '10', rate: '8' }),
      e({ kind: 'withdraw', currency: 'USD', amount: '1200.00', rate: '8' }),
    ]))
    expect(r.missing).toEqual([])
    // 已实现 9600-8000=1600，证券汇兑 8000-7000=1000；净投入 7000-9600=-2600，利润 2600
    expect(r.totals).toMatchObject({ realized: 160000n, securityFx: 100000n, cashFx: 0n, netCapital: -260000n, ending: 0n, profit: 260000n, residual: 0n })
    expect(r.positions[0]).toMatchObject({ shares: '0', cost: 0n, value: 0n, valueCny: 0n, unrealized: 0n, fx: 100000n, profit: 260000n })
  })
  it('现金归零但曾产生汇兑差：差额计入现金汇兑', () => {
    const r = calculate(ledger([
      e({ kind: 'deposit', currency: 'USD', amount: '100.00', rate: '7' }),
      e({ kind: 'withdraw', currency: 'USD', amount: '100.00', rate: '7.2' }),
    ]))
    expect(r.cash[0]).toMatchObject({ balance: 0n, valueCny: 0n, fx: 2000n })
  })
})

describe('尾差：份额分摊最后一笔消尾差', () => {
  it('部分卖出的批次成本与期末', () => {
    const r = calculate(ledger([
      e({ kind: 'deposit', currency: 'USD', amount: '200.00', rate: '7' }),
      e({ kind: 'buy', currency: 'USD', amount: '100.00', symbol: 'T', shares: '3', rate: '7.01' }),
      e({ kind: 'sell', currency: 'USD', amount: '40.00', symbol: 'T', shares: '1', rate: '7.5' }),
    ], [{ currency: 'USD', symbol: 'T', shares: '2', amount: '80.00' }], { USD: '7.5' }))
    expect(r.errors).toEqual([])
    expect(r.positions[0]).toMatchObject({ cost: 6667n, realized: 5002n, unrealized: 9997n, fx: 4901n })
    expect(r.totals).toMatchObject({ cashFx: 5100n, profit: 25000n, residual: 0n })
  })
})

describe('开仓持仓', () => {
  it('opening 按市值直接入本金，不动现金', () => {
    const r = calculate(ledger([
      e({ kind: 'opening', currency: 'HKD', amount: '1000.00', symbol: '0700', shares: '10', rate: '0.9' }),
    ], [{ currency: 'HKD', symbol: '0700', shares: '10', amount: '1100.00' }], { HKD: '0.92' }))
    // 本金 900；期末 1012；利润 112 = 未实现 1100*.92-1000*.92=92 + 汇兑 920-900=20
    expect(r.cash).toEqual([])
    expect(r.totals).toMatchObject({ deposits: 90000n, netCapital: 90000n, unrealized: 9200n, securityFx: 2000n, ending: 101200n, profit: 11200n, residual: 0n })
  })
})

describe('错误检测', () => {
  const dep = (o: Partial<Entry> = {}) => e({ kind: 'deposit', currency: 'CNY', amount: '100.00', ...o })
  it('重复 id', () => {
    const r = calculate(ledger([dep({ id: 'a' }), dep({ id: 'a' })]))
    expect(r.errors.some(x => x.entryId === 'a' && x.message.includes('重复'))).toBe(true)
    expect(r.totals).toBeNull()
  })
  it('超卖', () => {
    const r = calculate(ledger([
      dep({ amount: '1000.00' }),
      e({ kind: 'buy', currency: 'CNY', amount: '100.00', symbol: 'A', shares: '1' }),
      e({ id: 'sellx', kind: 'sell', currency: 'CNY', amount: '100.00', symbol: 'A', shares: '2' }),
    ]))
    expect(r.errors).toEqual([{ message: 'A 超卖：卖出 2，持有 1', entryId: 'sellx' }])
  })
  it('现金为负', () => {
    expect(errs(ledger([dep(), e({ id: 'w', kind: 'withdraw', currency: 'CNY', amount: '100.01' })]))).toContain('现金不足')
    expect(errs(ledger([dep({ amount: '100.00' }), e({ kind: 'buy', currency: 'CNY', amount: '100.00', symbol: 'A', shares: '1', fee: '0.01' })]))).toContain('现金不足')
  })
  it('日期：无效、倒序、晚于估值日', () => {
    expect(errs(ledger([dep({ date: '2026-02-30' })]))).toContain('日期无效')
    expect(errs(ledger([dep({ date: '2026-02-02' }), dep({ date: '2026-02-01' })]))).toContain('升序')
    expect(errs(ledger([dep({ date: '2026-03-02' })]))).toContain('晚于估值日')
    expect(calculate(ledger([dep({ date: '2026-02-02' }), dep({ date: '2026-02-02' })])).errors).toEqual([])
  })
  it('金额、汇率、费用格式', () => {
    expect(errs(ledger([dep({ amount: '10.5' })]))).toContain('金额')
    expect(errs(ledger([dep({ amount: '0.00' })]))).toContain('金额')
    expect(errs(ledger([dep({ amount: '1000000000000.00' })]))).toContain('金额')
    expect(errs(ledger([e({ kind: 'deposit', currency: 'USD', amount: '1.00', rate: '7.123456789' })]))).toContain('汇率')
    expect(errs(ledger([e({ kind: 'deposit', currency: 'USD', amount: '1.00', rate: '0' })]))).toContain('汇率')
    expect(errs(ledger([dep({ rate: '1.0' })]))).toContain('人民币汇率')
    expect(errs(ledger([dep({ fee: '1.00' })]))).toContain('不能附手续费')
    expect(errs(ledger([dep({ tax: '-1.00' })]))).toContain('税费格式')
  })
  it('symbol、shares、换汇字段', () => {
    expect(errs(ledger([dep({ symbol: 'A' })]))).toContain('不应有证券代码')
    expect(errs(ledger([e({ kind: 'buy', currency: 'CNY', amount: '1.00', symbol: 'a', shares: '1' })]))).toContain('证券代码无效')
    expect(errs(ledger([e({ kind: 'buy', currency: 'CNY', amount: '1.00', symbol: 'A', shares: '1.00001' })]))).toContain('份额')
    expect(errs(ledger([e({ kind: 'dividend', currency: 'CNY', amount: '1.00', symbol: 'A', shares: '1' })]))).toContain('不应有份额')
    expect(errs(ledger([e({ kind: 'exchange', currency: 'CNY', amount: '1.00', toCurrency: 'CNY', toAmount: '1.00', toRate: '1' })]))).toContain('不能相同')
    expect(errs(ledger([dep({ toCurrency: 'USD' })]))).toContain('只有换汇')
    expect(errs(ledger([dep({ note: 'x'.repeat(101) })]))).toContain('备注')
  })
  it('估值与汇率格式', () => {
    expect(errs(ledger([], [{ currency: 'USD', symbol: 'A', shares: '1', amount: '1' }]))).toContain('金额无效')
    expect(errs(ledger([], [], { USD: '-1' }))).toContain('汇率无效')
    expect(errs(ledger([], [
      { currency: 'USD', symbol: 'A', shares: '1', amount: '1.00' }, { currency: 'USD', symbol: 'A', shares: '1', amount: '1.00' },
    ]))).toContain('重复')
  })
  it('空账本无错误，总计全零', () => {
    const r = calculate(ledger([]))
    expect(r.errors).toEqual([])
    expect(r.totals).toMatchObject({ profit: 0n, residual: 0n })
  })
})
