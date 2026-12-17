import { describe, expect, it } from 'vitest'
import { replay, type Series } from './replay'
import type { Portfolio } from './types'

const near = (a: number, b: number) => expect(a).toBeCloseTo(b, 12)

const pf = (holdings: Portfolio['holdings'], cash: bigint, asOf = '2020-04-01'): Portfolio => ({
  asOf,
  cash,
  holdings,
  total: cash + holdings.reduce((t, h) => t + h.value, 0n),
})

const ser = (dates: string[], values: number[]): Series => ({ dates, values })

const mapOf = (...entries: [string, Series][]) => new Map(entries)

describe('replay 手算', () => {
  it('买持两标的+现金：impact 不放大，path/drawdown 含未知不变', () => {
    // 总额 1000：QQQ 300、AAPL 500、现金 200
    // 日：02-19 → 02-26 → 03-05；QQQ 100/90/80；AAPL 100/85/70
    const series = mapOf(
      ['USD:QQQ', ser(['2020-02-19', '2020-02-26', '2020-03-05'], [100, 90, 80])],
      ['USD:AAPL', ser(['2020-02-19', '2020-02-26', '2020-03-05'], [100, 85, 70])],
    )
    const r = replay(
      pf([
        { symbol: 'QQQ', currency: 'USD', value: 300n },
        { symbol: 'AAPL', currency: 'USD', value: 500n },
      ], 200n),
      series,
      '2020-02-19',
      '2020-03-05',
    )
    near(r.cash, 0.2)
    near(r.covered, 0.8)
    near(r.unknown, 0)
    // impact = 0.3*(-0.2) + 0.5*(-0.3) = -0.21，不除以 covered
    near(r.impact!, -0.21)
    near(r.drawdown!, -0.21)
    expect(r.path.map(p => p.day)).toEqual(['2020-02-19', '2020-02-26', '2020-03-05'])
    near(r.path[0].change, 0)
    near(r.path[1].change, 0.3 * (0.9 - 1) + 0.5 * (0.85 - 1)) // -0.105
    near(r.path[2].change, -0.21)
    const bySym = Object.fromEntries(r.rows.map(row => [row.symbol, row]))
    near(bySym.AAPL.change!, -0.3)
    near(bySym.AAPL.impact!, 0.5 * -0.3)
    near(bySym.QQQ.change!, -0.2)
    near(bySym.QQQ.impact!, 0.3 * -0.2)
    expect(r.rows.map(row => row.symbol)).toEqual(['AAPL', 'QQQ']) // 权重降序
  })

  it('未知按不变：只拖覆盖部分，impact 仍对总资产', () => {
    const series = mapOf(['USD:QQQ', ser(['2020-02-19', '2020-03-05'], [100, 80])])
    const r = replay(
      pf([
        { symbol: 'QQQ', currency: 'USD', value: 500n },
        { symbol: 'XYZ', currency: 'USD', value: 300n },
      ], 200n),
      series,
      '2020-02-19',
      '2020-03-05',
    )
    near(r.covered, 0.5)
    near(r.unknown, 0.3)
    near(r.cash, 0.2)
    near(r.impact!, 0.5 * -0.2) // -0.1，不放大成 -0.2
    near(r.path[1].change, -0.1)
    near(r.drawdown!, -0.1)
    const xyz = r.rows.find(row => row.symbol === 'XYZ')!
    expect(xyz.change).toBeNull()
    expect(xyz.impact).toBeNull()
  })

  it('同代码同币种合并权重；跨币种不混', () => {
    const series = mapOf(
      ['USD:QQQ', ser(['2020-01-02', '2020-01-03'], [100, 110])],
      ['HKD:QQQ', ser(['2020-01-02', '2020-01-03'], [50, 40])],
    )
    const r = replay(
      pf([
        { symbol: 'QQQ', currency: 'USD', value: 100n },
        { symbol: 'QQQ', currency: 'USD', value: 100n },
        { symbol: 'QQQ', currency: 'HKD', value: 200n },
      ], 600n),
      series,
      '2020-01-02',
      '2020-01-03',
    )
    near(r.covered, 0.4)
    near(r.cash, 0.6)
    near(r.impact!, 0.2 * 0.1 + 0.2 * -0.2) // 0.02 - 0.04 = -0.02
    expect(r.rows).toHaveLength(2)
  })

  it('共同交易日取交集，去掉单边有价的日子', () => {
    const series = mapOf(
      ['USD:QQQ', ser(['2020-01-02', '2020-01-03', '2020-01-06'], [100, 101, 102])],
      ['USD:SPY', ser(['2020-01-02', '2020-01-06'], [200, 210])], // 缺 01-03
    )
    const r = replay(
      pf([
        { symbol: 'QQQ', currency: 'USD', value: 500n },
        { symbol: 'SPY', currency: 'USD', value: 500n },
      ], 0n),
      series,
      '2020-01-02',
      '2020-01-06',
    )
    expect(r.path.map(p => p.day)).toEqual(['2020-01-02', '2020-01-06'])
    near(r.impact!, 0.5 * (102 / 100 - 1) + 0.5 * (210 / 200 - 1))
  })

  it('回撤取峰谷：先涨后跌深于终点', () => {
    // 权重 1：100 → 150 → 90；终点 -10%，回撤 90/150-1 = -40%
    const series = mapOf(['USD:QQQ', ser(['2020-01-02', '2020-01-03', '2020-01-06'], [100, 150, 90])])
    const r = replay(pf([{ symbol: 'QQQ', currency: 'USD', value: 100n }], 0n), series, '2020-01-02', '2020-01-06')
    near(r.impact!, -0.1)
    near(r.drawdown!, 90 / 150 - 1)
  })

  it('起止同日：涨跌与回撤为 0', () => {
    const series = mapOf(['USD:QQQ', ser(['2020-01-02'], [42])])
    const r = replay(pf([{ symbol: 'QQQ', currency: 'USD', value: 100n }], 0n), series, '2020-01-02', '2020-01-02')
    near(r.impact!, 0)
    near(r.drawdown!, 0)
    expect(r.path).toEqual([{ day: '2020-01-02', change: 0 }])
  })

  it('无覆盖序列：impact/drawdown 为 null，path 空', () => {
    const r = replay(
      pf([{ symbol: 'XYZ', currency: 'CNY', value: 800n }], 200n),
      new Map(),
      '2020-01-02',
      '2020-01-06',
    )
    near(r.covered, 0)
    near(r.unknown, 0.8)
    near(r.cash, 0.2)
    expect(r.impact).toBeNull()
    expect(r.drawdown).toBeNull()
    expect(r.path).toEqual([])
    expect(r.rows[0]).toMatchObject({ symbol: 'XYZ', change: null, impact: null })
  })

  it('纯现金：无 path', () => {
    const r = replay(pf([], 1000n), new Map(), '2020-01-02', '2020-01-06')
    near(r.cash, 1)
    near(r.covered, 0)
    expect(r.impact).toBeNull()
    expect(r.path).toEqual([])
    expect(r.rows).toEqual([])
  })
})

describe('replay 拒绝', () => {
  const ok = mapOf(['USD:QQQ', ser(['2020-01-02', '2020-01-03'], [100, 110])])
  const base = pf([{ symbol: 'QQQ', currency: 'USD', value: 100n }], 0n)

  it('缺起点或终点', () => {
    expect(() => replay(base, mapOf(['USD:QQQ', ser(['2020-01-03'], [110])]), '2020-01-02', '2020-01-03'))
      .toThrow(/起点/)
    expect(() => replay(base, mapOf(['USD:QQQ', ser(['2020-01-02'], [100])]), '2020-01-02', '2020-01-03'))
      .toThrow(/终点/)
  })

  it('乱序、重复日期', () => {
    expect(() => replay(base, mapOf(['USD:QQQ', ser(['2020-01-03', '2020-01-02'], [110, 100])]), '2020-01-02', '2020-01-03'))
      .toThrow(/乱序/)
    expect(() => replay(base, mapOf(['USD:QQQ', ser(['2020-01-02', '2020-01-02'], [100, 101])]), '2020-01-02', '2020-01-02'))
      .toThrow(/乱序/)
  })

  it('非正价格与 NaN/Infinity', () => {
    expect(() => replay(base, mapOf(['USD:QQQ', ser(['2020-01-02', '2020-01-03'], [100, 0])]), '2020-01-02', '2020-01-03'))
      .toThrow(/非正/)
    expect(() => replay(base, mapOf(['USD:QQQ', ser(['2020-01-02', '2020-01-03'], [100, -1])]), '2020-01-02', '2020-01-03'))
      .toThrow(/非正/)
    expect(() => replay(base, mapOf(['USD:QQQ', ser(['2020-01-02', '2020-01-03'], [100, NaN])]), '2020-01-02', '2020-01-03'))
      .toThrow(/非正|非数/)
    expect(() => replay(base, mapOf(['USD:QQQ', ser(['2020-01-02', '2020-01-03'], [100, Infinity])]), '2020-01-02', '2020-01-03'))
      .toThrow(/非正|非数/)
  })

  it('日线序列内过疏（>21 自然日）', () => {
    expect(() => replay(
      base,
      mapOf(['USD:QQQ', ser(['2020-01-02', '2020-02-01'], [100, 110])]),
      '2020-01-02',
      '2020-02-01',
    )).toThrow(/缺口/)
  })

  it('日线允许境内长假量级缺口（≤21）', () => {
    const r = replay(
      base,
      mapOf(['USD:QQQ', ser(['2020-01-02', '2020-01-23'], [100, 110])]),
      '2020-01-02',
      '2020-01-23',
    )
    near(r.impact!, 0.1)
  })

  it('共同交易日长缺口（交集跳空 >21）', () => {
    const series = mapOf(
      ['USD:QQQ', ser(['2020-01-02', '2020-01-03', '2020-02-01'], [100, 101, 102])],
      ['USD:SPY', ser(['2020-01-02', '2020-02-01'], [200, 210])],
    )
    expect(() => replay(
      pf([
        { symbol: 'QQQ', currency: 'USD', value: 50n },
        { symbol: 'SPY', currency: 'USD', value: 50n },
      ], 0n),
      series,
      '2020-01-02',
      '2020-02-01',
    )).toThrow(/缺口/)
  })

  it('周线：7 日间隔可回放，>12 拒绝', () => {
    const weekly = (dates: string[], values: number[]): Series => ({ dates, values, weekly: true })
    const ok = replay(
      pf([{ symbol: 'SMH', currency: 'USD', value: 100n }], 0n, '2020-02-01'),
      mapOf(['USD:SMH', weekly(['2020-01-03', '2020-01-10', '2020-01-17'], [100, 90, 80])]),
      '2020-01-03',
      '2020-01-17',
    )
    near(ok.impact!, -0.2)
    expect(ok.path.map(p => p.day)).toEqual(['2020-01-03', '2020-01-10', '2020-01-17'])
    expect(() => replay(
      pf([{ symbol: 'SMH', currency: 'USD', value: 100n }], 0n, '2020-02-01'),
      mapOf(['USD:SMH', weekly(['2020-01-03', '2020-01-17'], [100, 80])]),
      '2020-01-03',
      '2020-01-17',
    )).toThrow(/缺口/)
  })

  it('日线与周线混合：按共同观测日', () => {
    const series = mapOf(
      ['USD:QQQ', ser(['2020-01-03', '2020-01-06', '2020-01-10', '2020-01-13', '2020-01-17'], [100, 101, 102, 103, 104])],
      ['USD:SMH', { dates: ['2020-01-03', '2020-01-10', '2020-01-17'], values: [50, 45, 40], weekly: true }],
    )
    const r = replay(
      pf([
        { symbol: 'QQQ', currency: 'USD', value: 500n },
        { symbol: 'SMH', currency: 'USD', value: 500n },
      ], 0n, '2020-02-01'),
      series,
      '2020-01-03',
      '2020-01-17',
    )
    expect(r.path.map(p => p.day)).toEqual(['2020-01-03', '2020-01-10', '2020-01-17'])
    near(r.impact!, 0.5 * (104 / 100 - 1) + 0.5 * (40 / 50 - 1))
  })

  it('历史终点晚于估值日', () => {
    expect(() => replay(base, ok, '2020-01-02', '2020-04-02')).toThrow(/估值日/)
  })

  it('起点晚于终点、非法日期', () => {
    expect(() => replay(base, ok, '2020-01-03', '2020-01-02')).toThrow(/起点晚于终点/)
    expect(() => replay(base, ok, '2020-1-2', '2020-01-03')).toThrow(/非法/)
    expect(() => replay(base, ok, '2020-01-02', '2020-02-30')).toThrow(/非法/)
  })

  it('dates/values 长度不一致', () => {
    expect(() => replay(base, mapOf(['USD:QQQ', { dates: ['2020-01-02'], values: [1, 2] }]), '2020-01-02', '2020-01-02'))
      .toThrow(/长度/)
  })

  it('组合总额不一致或负数', () => {
    expect(() => replay({ asOf: '2020-04-01', total: 50n, cash: 100n, holdings: [] }, ok, '2020-01-02', '2020-01-03'))
      .toThrow(/不一致/)
    expect(() => replay({ asOf: '2020-04-01', total: 100n, cash: -1n, holdings: [{ symbol: 'QQQ', currency: 'USD', value: 101n }] }, ok, '2020-01-02', '2020-01-03'))
      .toThrow(/现金/)
  })

  it('有序列键但空序列', () => {
    expect(() => replay(base, mapOf(['USD:QQQ', ser([], [])]), '2020-01-02', '2020-01-03')).toThrow(/空/)
  })
})

it('跨市场周线恰逢另一市场休市，保留端点贡献但不推断区间回撤',()=>{
  const r=replay({asOf:'2025-04-11',total:100n,cash:0n,holdings:[
    {symbol:'XLK',currency:'USD',value:50n},{symbol:'510300',currency:'CNY',value:50n},
  ]},new Map([
    ['USD:XLK',{weekly:true,dates:['2025-03-28','2025-04-04','2025-04-11'],values:[100,80,90]}],
    ['CNY:510300',{dates:['2025-03-28','2025-04-03','2025-04-07','2025-04-11'],values:[100,101,85,104]}],
  ]),'2025-03-28','2025-04-11')
  expect(r.impact).toBeCloseTo(-0.03)
  expect(r.drawdown).toBeNull()
  expect(r.path).toEqual([])
})
