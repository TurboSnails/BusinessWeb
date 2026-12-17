import { describe, expect, it } from 'vitest'
import { measure, type Point } from './metrics'

const D = (n: number) => `2026-01-${String(n).padStart(2, '0')}`
const series = (nav: number[], bench: number[] = nav.map(() => 1)): Point[] =>
  nav.map((v, i) => ({ date: D(i + 1), nav: v, benchmark: bench[i] }))
const near = (a: number, b: number) => expect(a).toBeCloseTo(b, 10)

describe('measure 收益与相对', () => {
  // 手算：nav 2→3.3，基准 10→11；净值比 .2,.2727,.125,.2667,.3 相对首日 1,1.3636,.625,1.3333,1.5
  const m = measure(series([2, 3, 1.5, 2.4, 3.3], [10, 11, 12, 9, 11]))!
  it('非 1 起点各自从首日归一', () => {
    near(m.strategy, 0.65)
    near(m.benchmark, 0.1)
    near(m.excess, 0.55)
    near(m.relative, 0.5)
  })
  it('trail 逐日值', () => {
    expect(m.trail.map(t => t.date)).toEqual([D(1), D(2), D(3), D(4), D(5)])
    near(m.trail[1].strategy, 0.5)
    near(m.trail[1].benchmark, 0.1)
    near(m.trail[2].relative, 0.625 - 1)
    near(m.trail[2].drawdown, -0.5)
    near(m.trail[3].drawdown, 2.4 / 3 - 1)
    expect(m.trail[0]).toEqual({ date: D(1), strategy: 0, benchmark: 0, relative: 0, drawdown: 0 })
    expect(m.trail[4].drawdown).toBe(0)
  })
  it('策略回撤：3→1.5 谷，次高 3.3 收复', () => {
    expect(m.drawdown).toEqual({
      current: 0, worst: -0.5, peak: D(5), days: 0, longest: 3,
      worstPeak: D(2), trough: D(3), recovered: D(5),
    })
  })
  it('相对回撤：1.3636→.625 为 -13/24，第 5 日收复', () => {
    near(m.lag.worst, -13 / 24)
    expect(m.lag.worstPeak).toBe(D(2))
    expect(m.lag.trough).toBe(D(3))
    expect(m.lag.recovered).toBe(D(5))
    expect(m.lag.longest).toBe(3)
    expect(m.lag.current).toBe(0)
    expect(m.lag.days).toBe(0)
  })
})

describe('先大幅领先再连续回吐但累计仍领先', () => {
  // 基准不动，相对净值=策略净值：1,1.5,1.4,1.3,1.2
  const m = measure(series([1, 1.5, 1.4, 1.3, 1.2]))!
  it('累计仍为正，但相对高点回撤 -20%、已 3 天未收复', () => {
    near(m.excess, 0.2)
    near(m.relative, 0.2)
    near(m.lag.current, -0.2)
    expect(m.lag).toEqual({
      current: m.lag.current, worst: m.lag.current, peak: D(2), days: 3, longest: 3,
      worstPeak: D(2), trough: D(5), recovered: null,
    })
    near(m.drawdown.current, -0.2)
  })
  it('回撤不是连跌天数：中途小反弹不影响高点日', () => {
    const r = measure(series([1, 1.5, 1.2, 1.3, 1.25]))!
    expect(r.lag.peak).toBe(D(2))
    expect(r.lag.days).toBe(3)
    near(r.lag.worst, 1.2 / 1.5 - 1)
    expect(r.lag.trough).toBe(D(3))
  })
})

describe('休市与日历日', () => {
  it('周五高点、周一低、周二回升：按自然日计 4 天', () => {
    const pts: Point[] = [
      { date: '2026-01-02', nav: 1, benchmark: 1 }, // 周五
      { date: '2026-01-05', nav: 0.9, benchmark: 1 }, // 周一
      { date: '2026-01-06', nav: 0.95, benchmark: 1 },
    ]
    const m = measure(pts)!
    expect(m.drawdown.days).toBe(4)
    expect(m.drawdown.longest).toBe(4)
    expect(m.drawdown.peak).toBe('2026-01-02')
    expect(m.drawdown.trough).toBe('2026-01-05')
    near(m.drawdown.worst, -0.1)
    near(m.drawdown.current, -0.05)
    expect(m.drawdown.recovered).toBeNull()
  })
  it('跨月跨年与闰年', () => {
    const m = measure([
      { date: '2023-12-31', nav: 1, benchmark: 1 },
      { date: '2024-02-29', nav: 0.9, benchmark: 1 },
      { date: '2024-03-01', nav: 0.9, benchmark: 1 },
    ])!
    expect(m.drawdown.days).toBe(61) // 12-31→01-31 = 31，→02-29 = 60，→03-01 = 61
  })
})

describe('不同恢复期', () => {
  it('两段回撤：最深者是第二段，最长也是第二段，平高算收复', () => {
    // 1,.9,1(平高收复),.8,.85,1(平高收复),1.1
    const m = measure(series([1, 0.9, 1, 0.8, 0.85, 1, 1.1]))!
    near(m.drawdown.worst, -0.2)
    expect(m.drawdown).toEqual({
      current: 0, worst: m.drawdown.worst, peak: D(7), days: 0, longest: 3,
      worstPeak: D(3), trough: D(4), recovered: D(6),
    })
  })
  it('最深在前且已收复，当前另一段未收复', () => {
    // 1,.5,1,.9,.95 ：第一段 2 天最深 -50%；第二段 peak D3 至 D5 共 2 天
    const m = measure(series([1, 0.5, 1, 0.9, 0.95]))!
    near(m.drawdown.worst, -0.5)
    expect(m.drawdown.worstPeak).toBe(D(1))
    expect(m.drawdown.trough).toBe(D(2))
    expect(m.drawdown.recovered).toBe(D(3))
    near(m.drawdown.current, -0.05)
    expect(m.drawdown.peak).toBe(D(3))
    expect(m.drawdown.days).toBe(2)
    expect(m.drawdown.longest).toBe(2)
  })
  it('最长一段在未收复的当前段', () => {
    const m = measure(series([1, 0.9, 1, 0.9, 0.9, 0.9, 0.9]))!
    expect(m.drawdown.longest).toBe(4) // D3→D7
    expect(m.drawdown.days).toBe(4)
    expect(m.drawdown.recovered).toBe(D(3))
  })
  it('最深回撤之后同高点下继续更深：谷底取最深且恢复期清空', () => {
    const m = measure(series([1, 0.9, 0.95, 0.8, 0.9]))!
    near(m.drawdown.worst, -0.2)
    expect(m.drawdown.trough).toBe(D(4))
    expect(m.drawdown.recovered).toBeNull()
    expect(m.drawdown.longest).toBe(4)
  })
  it('平高重置起点：持平后再跌从持平日起算', () => {
    const m = measure(series([1, 1, 0.9]))!
    expect(m.drawdown.peak).toBe(D(2))
    expect(m.drawdown.days).toBe(1)
    expect(m.drawdown.worstPeak).toBe(D(2))
  })
  it('最深并列取最早一次', () => {
    const m = measure(series([1, 0.9, 1, 0.9, 1]))!
    expect(m.drawdown.worstPeak).toBe(D(1))
    expect(m.drawdown.trough).toBe(D(2))
    expect(m.drawdown.recovered).toBe(D(3))
  })
  it('一路新高：从未下跌', () => {
    const m = measure(series([1, 1.1, 1.2]))!
    expect(m.drawdown).toEqual({
      current: 0, worst: 0, peak: D(3), days: 0, longest: 0,
      worstPeak: D(1), trough: D(1), recovered: null,
    })
  })
  it('一路下跌：未收复，最长=到末日', () => {
    const m = measure(series([1, 0.9, 0.8]))!
    near(m.drawdown.current, -0.2)
    expect(m.drawdown.days).toBe(2)
    expect(m.drawdown.longest).toBe(2)
    expect(m.drawdown.recovered).toBeNull()
  })
})

describe('浮点噪声保护', () => {
  it('0.1+0.2 与 0.3 视为持平：重置起点并算收复', () => {
    const a = measure(series([0.1 + 0.2, 0.2, 0.3]))!
    expect(a.drawdown.recovered).toBe(D(3))
    expect(a.drawdown.current).toBe(0)
    expect(a.drawdown.peak).toBe(D(3))
    const b = measure(series([0.3, 0.3 - 5e-17, 0.3]))!
    expect(b.drawdown.worst).toBe(0)
    expect(b.drawdown.recovered).toBeNull()
    expect(b.drawdown.days).toBe(0)
  })
  it('不产生 -0', () => {
    const m = measure(series([1, 1]))!
    expect(Object.is(m.strategy, 0)).toBe(true)
    expect(Object.is(m.drawdown.current, 0)).toBe(true)
    expect(Object.is(m.lag.worst, 0)).toBe(true)
  })
})

describe('坏数据整串返回 null', () => {
  const ok = series([1, 1.1])
  const bad = (i: number, patch: Partial<Point>) => ok.map((p, k) => (k === i ? { ...p, ...patch } : p))
  it.each<[string, Point[]]>([
    ['空', []],
    ['单点', series([1])],
    ['日期相同', [ok[0], { ...ok[1], date: ok[0].date }]],
    ['日期倒序', [ok[1], ok[0]]],
    ['日期格式', bad(1, { date: '2026-1-2' })],
    ['带时间', bad(1, { date: '2026-01-02T00:00:00' })],
    ['不存在的日期', bad(1, { date: '2026-02-30' })],
    ['非闰年 2/29', bad(1, { date: '2026-02-29' })],
    ['月份 13', bad(1, { date: '2026-13-01' })],
    ['净值 0', bad(0, { nav: 0 })],
    ['净值负', bad(1, { nav: -1 })],
    ['净值 NaN', bad(1, { nav: NaN })],
    ['净值 Infinity', bad(1, { nav: Infinity })],
    ['基准 0', bad(1, { benchmark: 0 })],
    ['基准 NaN', bad(0, { benchmark: NaN })],
    ['基准负无穷', bad(1, { benchmark: -Infinity })],
    ['净值字符串', bad(1, { nav: '1.1' as unknown as number })],
    ['日期非字符串', bad(1, { date: 20260102 as unknown as string })],
    ['成员为 null', [ok[0], null as unknown as Point]],
  ])('%s', (_name, pts) => {
    expect(measure(pts)).toBeNull()
  })
  it('坏点在中间或末尾也整串作废', () => {
    expect(measure(series([1, 1.1, NaN, 1.2]))).toBeNull()
    expect(measure([...series([1, 1.1]), { date: D(2), nav: 1, benchmark: 1 }])).toBeNull()
  })
  it('非数组', () => {
    expect(measure(null as unknown as Point[])).toBeNull()
  })
})

describe('极值', () => {
  it('溢出得到非有限数时整串 null', () => {
    expect(measure(series([1e-300, 1e308]))).toBeNull()
    expect(measure(series([1e300, 1e300], [1e-300, 1e-300]))).toBeNull()
  })
  it('大幅涨跌仍有限且正确', () => {
    const m = measure(series([1e-6, 1e6], [1, 1]))!
    near(m.strategy / 1e12, 1)
    expect(m.drawdown.worst).toBe(0)
    const d = measure(series([1e6, 1e-6]))!
    near(d.drawdown.worst, 1e-12 - 1)
    expect(d.strategy).toBeCloseTo(-1, 10)
  })
  it('最小两点与最大日期', () => {
    const m = measure([
      { date: '0001-01-01', nav: 1, benchmark: 1 },
      { date: '9999-12-31', nav: 2, benchmark: 1 },
    ])!
    near(m.strategy, 1)
  })
})
