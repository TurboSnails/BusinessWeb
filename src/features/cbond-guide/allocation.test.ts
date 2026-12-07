import { describe, expect, it } from 'vitest'
import { allocate, commission, memberChanges, rebalance } from './allocation'

const candidates = [{ code: 'A', price: 100.123 }, { code: 'B', price: 120.123 }]

describe('整手换算', () => {
  it('扣最低佣金，以整分算每手，保留非负现金并且确定', () => {
    const budget = 1_000_000
    const result = allocate(candidates, budget, 'w1min1')
    expect(result).toEqual(allocate(candidates, budget, 'w1min1'))
    expect(result.targets).toEqual([
      { code: 'A', shares: 40, amount: 400492, fee: 100 },
      { code: 'B', shares: 40, amount: 480492, fee: 100 },
    ])
    expect(result.cash).toBe(118816)
    expect(commission(100_000, 'w2min5')).toBe(500)
    expect(commission(9_999_999, 'w2min5')).toBe(2000)
  })

  it('差一分也不自动减少品种，给佣金后一手合计与等权门槛', () => {
    const result = allocate(candidates, 240445, 'w1min1')
    expect(result).toMatchObject({ reason: 'short', minimum: 240446, oneLotTotal: 220446, targets: [], cash: 240445 })
    expect(allocate(candidates, result.minimum, 'w1min1').targets.map(row => row.shares)).toEqual([10, 10])
  })

  it.each([null, 0, -1])('报价 %s 时不给数量', price => {
    expect(allocate([{ code: 'A', price }], 900000, 'w1min1')).toMatchObject({ reason: 'no-price', targets: [] })
  })

  it('风险行留现金，不拿别的转债补位', () => {
    const result = allocate([...candidates, { code: 'C', price: 400, blocked: true }], 900000, 'w1min1')
    expect(result.targets.map(row => row.code)).toEqual(['A', 'B'])
    expect(result.cash).toBeGreaterThanOrEqual(300000)
  })

  it('无持仓时只按代码区分退出、新入、续持', () => {
    expect(memberChanges(['A', 'C'], ['A', 'B'])).toEqual({ exit: ['C'], enter: ['B'], keep: ['A'] })
  })

  it('续持可减仓，尚未成交的卖款不参与购买；更新成交后才开放买入', () => {
    const prices = [{ code: 'A', price: 100 }, { code: 'B', price: 100 }, { code: 'C', price: 100 }]
    const target = prices.slice(0, 2)
    const before = rebalance(target, prices, { A: 70, B: 0, C: 30 }, 0, 'w1min1')
    expect(before.sells.map(row => [row.code, row.shares])).toEqual([['A', 30], ['C', 30]])
    expect(before.buys).toEqual([])
    expect(before.cashShortfall).toBe(400100)
    expect(before.cash).toBe(0)

    const after = rebalance(target, prices, { A: 40, B: 0, C: 0 }, 599800, 'w1min1')
    expect(after.sells).toEqual([])
    expect(after.buys.map(row => [row.code, row.shares])).toEqual([['B', 40]])
    expect(after.cash).toBe(199700)
  })

  it('已公告强赎的持仓给全部卖出，待核实的只停买不动仓', () => {
    const prices = [
      { code: 'A', price: 100 },
      { code: 'R', price: 130, blocked: true, exit: true },
      { code: 'U', price: 100, blocked: true },
    ]
    const result = rebalance(prices, prices, { A: 30, R: 30, U: 30 }, 0, 'w1min1')
    expect(result.sells.map(row => [row.code, row.shares])).toEqual([['R', 30]])
    expect(result.buys.some(row => row.code === 'R' || row.code === 'U')).toBe(false)
  })
})
