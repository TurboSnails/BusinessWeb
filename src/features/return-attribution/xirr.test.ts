import { describe, expect, it } from 'vitest'
import { xirr } from './xirr'

const c = (date: string, yuan: number) => ({ date, amount: BigInt(Math.round(yuan * 100)) })

describe('xirr', () => {
  it('一年期手算：-100 -> +110 为 10%（365 天）', () => {
    const r = xirr([c('2023-01-01', -100), c('2024-01-01', 110)])
    expect(r.rate).toBeCloseTo(0.1, 10)
    expect(r.reason).toBe('')
  })
  it('两年期 ACT/365 年化', () => {
    // 730 天：-100 -> 144 即 20%
    const r = xirr([c('2022-01-01', -100), c('2024-01-01', 144)])
    expect(r.rate).toBeCloseTo(Math.pow(1.44, 365 / 730) - 1, 10)
    expect(r.rate).toBeCloseTo(0.2, 10)
  })
  it('经典 Microsoft 例', () => {
    const r = xirr([
      c('2008-01-01', -10000), c('2008-03-01', 2750), c('2008-10-30', 4250),
      c('2009-02-15', 3250), c('2009-04-01', 2750),
    ])
    expect(r.rate).toBeCloseTo(0.373362535, 6)
  })
  it('顺序无关', () => {
    const r = xirr([c('2024-01-01', 110), c('2023-01-01', -100)])
    expect(r.rate).toBeCloseTo(0.1, 10)
  })
  it('同日合并：同日多笔等价于净额', () => {
    const a = xirr([c('2023-01-01', -60), c('2023-01-01', -40), c('2024-01-01', 100), c('2024-01-01', 10)])
    expect(a.rate).toBeCloseTo(0.1, 10)
  })
  it('同日净额为零的日期被忽略', () => {
    const a = xirr([c('2023-01-01', -100), c('2023-06-01', 50), c('2023-06-01', -50), c('2024-01-01', 110)])
    expect(a.rate).toBeCloseTo(0.1, 10)
  })
  it('亏损为负收益率', () => {
    const r = xirr([c('2023-01-01', -100), c('2024-01-01', 80)])
    expect(r.rate).toBeCloseTo(-0.2, 10)
  })
  it('多次入金：逐笔复利手算', () => {
    // -100 @0, -100 @1年, 终值 231 @2年：100(1+r)^2 + 100(1+r) = 231 → 1+r = 1.1
    const r = xirr([c('2022-01-01', -100), c('2023-01-01', -100), c('2024-01-01', 231)])
    // 2022-01-01 -> 2024-01-01 为 730 天，2023-01-01 为 365 天
    expect(r.rate).toBeCloseTo(0.1, 9)
  })
  it('中途出金仍可求解', () => {
    // -100 @0, +55 @1年, +60.5 @2年 => r=10%
    const r = xirr([c('2022-01-01', -100), c('2023-01-01', 55), c('2024-01-01', 60.5)])
    expect(r.rate).toBeCloseTo(0.1, 9)
  })
  it('两种符号变化但只有一个根', () => {
    // 投 -100，取 +50，再投 -10，终值 +80：符号变化 2 次，可能仍唯一
    const r = xirr([c('2022-01-01', -100), c('2022-07-01', 50), c('2023-01-01', -10), c('2023-07-01', 80)])
    expect(r.rate).not.toBeNull()
    expect(r.rate!).toBeGreaterThan(-0.99)
  })
  it('多根：-100, +230, -132（r=10% 与 20%）被拒绝', () => {
    // -100 @0, +230 @1年, -132 @2年 => (1+r)^2 -2.3(1+r)+1.32=0 → 1+r=1.1 或 1.2
    const r = xirr([c('2022-01-01', -100), c('2023-01-01', 230), c('2024-01-01', -132)])
    expect(r.rate).toBeNull()
    expect(r.reason).toContain('多')
  })
  it('极近三根 0、1%、2%（整数年度）不会被当成唯一解', () => {
    // (y-1)(y-1.01)(y-1.02)=y³-3.03y²+3.0602y-1.0302，放大 1e4 后为整数分
    const r = xirr([
      { date: '2021-01-01', amount: 10000n }, { date: '2022-01-01', amount: -30300n },
      { date: '2023-01-01', amount: 30602n }, { date: '2024-01-01', amount: -10302n },
    ])
    expect(r.rate).toBeNull()
    expect(r.reason).toMatch(/多个|无法确认唯一/)
  })
  it('极近三根整体平移到 8%、9%、10% 同样拒绝', () => {
    // (y-1.08)(y-1.09)(y-1.10)=y³-3.27y²+3.5642y-1.29492 → ×1e5
    const r = xirr([
      { date: '2021-01-01', amount: 100000n }, { date: '2022-01-01', amount: -327000n },
      { date: '2023-01-01', amount: 356420n }, { date: '2024-01-01', amount: -129492n },
    ])
    expect(r.rate).toBeNull()
  })
  it('正常交错出入金：账户余额始终为正投入，可证唯一', () => {
    const y = 1.08
    const final = (100 - 20 / y + 30 / (y * y)) * y ** 3
    const r = xirr([
      c('2021-01-01', -100), c('2022-01-01', 20), c('2023-01-01', -30), c('2024-01-01', final),
    ])
    expect(r.rate).toBeCloseTo(0.08, 4)
  })
  it('更长的交错出入金与顺序无关', () => {
    const y = 1.05
    const flows = [-1000, 300, -200, 150, -100]
    const final = flows.reduce((acc, v, i) => acc - v * y ** (5 - i), 0)
    const list = flows.map((v, i) => c(`${2019 + i}-01-01`, v))
    list.push(c('2024-01-01', final))
    const shuffled = [...list].reverse()
    // 2019..2023 与 2024 之间的天数含闰年，ACT/365 与整年有偏差，只验证接近
    expect(xirr(list).rate).toBeCloseTo(0.05, 2)
    expect(xirr(shuffled).rate).toBe(xirr(list).rate)
  })
  it('展示范围边界：-99% ~ +1000%', () => {
    expect(xirr([c('2023-01-01', -100), c('2024-01-01', 1)]).rate).toBeCloseTo(-0.99, 12)
    expect(xirr([c('2023-01-01', -100), c('2024-01-01', 1100)]).rate).toBeCloseTo(10, 12)
    expect(xirr([c('2023-01-01', -100), c('2024-01-01', 0.99)]).rate).toBeNull()
    expect(xirr([c('2023-01-01', -100), c('2024-01-01', 1100.01)]).rate).toBeNull()
    expect(xirr([c('2023-01-01', -100), c('2024-01-01', 1100 - 1)]).rate).toBeCloseTo(9.99, 2)
    expect(xirr([c('2023-01-01', -100), c('2024-01-01', 1200)]).rate).toBeNull()
    expect(xirr([c('2023-01-01', -100), c('2024-01-01', 0.5)]).rate).toBeNull()
  })
  it('只有一个日期：无有效跨度', () => {
    expect(xirr([c('2023-01-01', -100), c('2023-01-01', 110)]).rate).toBeNull()
    expect(xirr([c('2023-01-01', -100), c('2023-01-01', 110)]).reason).toContain('跨度')
    expect(xirr([]).rate).toBeNull()
  })
  it('全为投入或全为回收被拒绝', () => {
    expect(xirr([c('2023-01-01', -100), c('2024-01-01', -100)]).reason).toContain('同时')
    expect(xirr([c('2023-01-01', 100), c('2024-01-01', 100)]).rate).toBeNull()
  })
  it('无根：符号交错但没有解', () => {
    // -100, +10, -100, +10 ... 总体亏损不足以有正解时：最后一笔与第一笔同号→偶数个根
    const r = xirr([c('2023-01-01', -100), c('2023-06-01', 10), c('2024-01-01', -100)])
    expect(r.rate).toBeNull()
  })
  it('极端收益率被拒绝', () => {
    // 1 天涨 50%：年化天文数字
    const up = xirr([c('2023-01-01', -100), c('2023-01-02', 150)])
    expect(up.rate).toBeNull()
    expect(up.reason).toContain('极端')
    // 几乎全亏：-99.9%
    const down = xirr([c('2023-01-01', -100000), c('2024-01-01', 1)])
    expect(down.rate).toBeNull()
  })
  it('日期无效被拒绝', () => {
    expect(xirr([c('2023-02-30', -100), c('2024-01-01', 110)]).rate).toBeNull()
    expect(xirr([c('abc', -100), c('2024-01-01', 110)]).reason).toContain('日期')
  })
  it('闰年按实际天数 ACT/365', () => {
    // 2024-01-01 -> 2025-01-01 为 366 天
    const r = xirr([c('2024-01-01', -100), c('2025-01-01', 110)])
    expect(r.rate).toBeCloseTo(Math.pow(1.1, 365 / 366) - 1, 10)
  })
  it('金额很小或很大都能算（按比例缩放）', () => {
    const big = xirr([c('2023-01-01', -1e10), c('2024-01-01', 1.1e10)])
    expect(big.rate).toBeCloseTo(0.1, 9)
    const tiny = { date: '2023-01-01', amount: -1n }
    expect(xirr([tiny, { date: '2024-01-01', amount: 2n }]).rate).toBeCloseTo(1, 9)
  })
  it('超出安全整数的金额被拒绝', () => {
    const r = xirr([{ date: '2023-01-01', amount: -(2n ** 60n) }, { date: '2024-01-01', amount: 2n ** 60n }])
    expect(r.rate).toBeNull()
  })
  it('三十年长跨度不溢出', () => {
    const r = xirr([c('1995-01-01', -100), c('2025-01-01', 100 * Math.pow(1.07, 30 + 7 / 365))])
    expect(r.rate).toBeCloseTo(0.07, 3)
  })
  it('一万笔流水性能可用并与已知解一致', () => {
    const flows = [] as { date: string; amount: bigint }[]
    // 每笔月度定投 -100，复利 8%/年折现终值
    const start = Date.UTC(2000, 0, 1)
    let fv = 0
    const end = start + 5000 * 86400000
    for (let i = 0; i < 5000; i++) {
      const ms = start + i * 86400000
      flows.push({ date: new Date(ms).toISOString().slice(0, 10), amount: -10000n })
      fv += 100 * Math.pow(1.08, (end - ms) / 86400000 / 365)
    }
    for (let i = 0; i < 5000; i++) flows.push({ date: '2000-01-01', amount: -1n })
    flows.push({ date: new Date(end).toISOString().slice(0, 10), amount: BigInt(Math.round(fv * 100)) })
    const t0 = performance.now()
    const r = xirr(flows)
    const ms = performance.now() - t0
    expect(r.rate).toBeCloseTo(0.08, 3)
    expect(ms).toBeLessThan(3000)
  })
})
