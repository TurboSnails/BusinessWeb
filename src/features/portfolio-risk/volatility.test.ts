import { describe, expect, it } from 'vitest'
import type { Series } from './replay'
import type { Portfolio } from './types'
import { volatility } from './volatility'

const pf = (holdings: Portfolio['holdings'], cash = 0n, asOf = '2021-12-31'): Portfolio => ({
  asOf, cash, holdings, total: cash + holdings.reduce((t, h) => t + h.value, 0n),
})
const days = (n: number, from = '2020-01-01') =>
  Array.from({ length: n }, (_, i) => new Date(Date.parse(`${from}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10))
const mk = (values: number[], weekly?: boolean): Series => ({ dates: days(values.length), values, ...(weekly ? { weekly } : {}) })
const path = (rets: number[]) => rets.reduce<number[]>((a, r) => [...a, a[a.length - 1] * (1 + r)], [100])
const H = (symbol: string, value: bigint) => ({ symbol, currency: 'USD' as const, value })
const x = Array.from({ length: 30 }, (_, i) => (i % 2 ? -0.01 : 0.01))
const neg = x.map(v => -v)
const W = ['2020-01-01', '2020-03-01'] as const

describe('volatility', () => {
  it('手算：单一标的 w=0.5，x=±1%', () => {
    const r = volatility(pf([H('A', 500n)], 500n), new Map([['USD:A', mk(path(x))]]), ...W)
    // 均值 0 的 ±0.01 交替 30 点：样本方差=30*1e-4/29；组合收益=0.5x
    const sd = Math.sqrt((30 * 1e-4) / 29)
    expect(r.n).toBe(30)
    expect(r.factor).toBeCloseTo(365.25, 10)
    expect(r.annual).toBeCloseTo(0.5 * sd * Math.sqrt(365.25), 8)
    expect(r.rows[0].own).toBeCloseTo(sd * Math.sqrt(365.25), 8)
    expect(r.rows[0].contribution).toBeCloseTo(r.annual!, 10)
    expect(r.rows[0].share).toBeCloseTo(1, 10)
    expect(r.cash).toBe(0.5)
    expect(r.covered).toBe(0.5)
    expect(r.unknown).toBe(0)
    expect(r.common).toHaveLength(31)
  })

  it('可加性：贡献和=组合年化，占比和=1；对冲标的为负贡献、占比可超 100%', () => {
    const y = x.map((v, i) => (i < 20 ? v : -v) * 0.5)
    const series = new Map([['USD:A', mk(path(x))], ['USD:B', mk(path(y))], ['USD:C', mk(path(neg))]])
    const r = volatility(pf([H('A', 600n), H('B', 200n), H('C', 100n)], 100n), series, ...W)
    const c = r.rows.map(v => v.contribution!)
    expect(c.reduce((s, v) => s + v, 0)).toBeCloseTo(r.annual!, 10)
    expect(r.rows.reduce((s, v) => s + v.share!, 0)).toBeCloseTo(1, 10)
    const rc = r.rows.find(v => v.key === 'USD:C')!
    expect(rc.contribution!).toBeLessThan(0)
    expect(r.rows.find(v => v.key === 'USD:A')!.share!).toBeGreaterThan(1)
  })

  it('同键合并且不限前 20', () => {
    const hs = Array.from({ length: 25 }, (_, i) => H(`S${i}`, 10n))
    const series = new Map(hs.map(h => [`USD:${h.symbol}`, mk(path(x))]))
    const r = volatility(pf([...hs, H('S0', 5n)]), series, ...W)
    expect(r.rows).toHaveLength(25)
    expect(r.rows[0].key).toBe('USD:S0')
    expect(r.rows[0].weight).toBeCloseTo(15 / 255, 12)
  })

  it('缺价/无效/周线/不足整只未覆盖，视为不变', () => {
    const series = new Map<string, Series>([
      ['USD:A', mk(path(x))],
      ['USD:W', mk(path(x), true)],
      ['USD:I', { dates: days(31), values: [...path(x).slice(0, 30), -1] }],
      ['USD:S', mk(path(x).slice(0, 20))],
    ])
    const r = volatility(pf([H('A', 400n), H('M', 100n), H('W', 100n), H('I', 100n), H('S', 100n)], 200n), series, ...W)
    const by = (k: string) => r.rows.find(v => v.key === `USD:${k}`)!
    for (const k of ['M', 'W', 'I', 'S']) {
      expect(by(k).reason).toMatch(/未纳入/)
      expect(by(k).own).toBeNull()
      expect(by(k).contribution).toBeNull()
      expect(by(k).share).toBeNull()
    }
    expect(by('M').reason).toContain('缺少')
    expect(by('W').reason).toContain('周线')
    expect(r.covered).toBeCloseTo(0.4, 12)
    expect(r.unknown).toBeCloseTo(0.4, 12)
    expect(by('A').share).toBeCloseTo(1, 10)
    expect(r.annual).toBeCloseTo(0.4 * Math.sqrt((30 * 1e-4) / 29) * Math.sqrt(365.25), 8)
  })

  it('全部未覆盖、共同日不足：annual/factor 为 null', () => {
    const r0 = volatility(pf([H('M', 100n)]), new Map(), ...W)
    expect(r0.annual).toBeNull()
    expect(r0.common).toEqual([])
    expect(r0.unknown).toBe(1)
    const a = mk(path(x))
    const b: Series = { dates: days(31, '2020-01-20'), values: path(x) }
    const r = volatility(pf([H('A', 50n), H('B', 50n)]), new Map([['USD:A', a], ['USD:B', b]]), '2020-01-01', '2020-03-01')
    expect(r.n).toBeLessThan(30)
    expect(r.annual).toBeNull()
    expect(r.factor).toBeNull()
    expect(r.rows[0].contribution).toBeNull()
    expect(r.rows[0].reason).toBeTruthy()
  })

  it('间隔 >7 日跳过，factor 按有效间隔天数', () => {
    const d = days(40)
    const dates = [...d.slice(0, 20), ...d.slice(20).map(s => new Date(Date.parse(s) + 20 * 86_400_000).toISOString().slice(0, 10))]
    const vals = path(Array.from({ length: 39 }, (_, i) => (i % 2 ? -0.01 : 0.01)))
    const r = volatility(pf([H('A', 100n)]), new Map([['USD:A', { dates, values: vals }]]), '2020-01-01', '2020-12-31')
    expect(r.skipped).toBe(1)
    expect(r.n).toBe(38)
    expect(r.factor).toBeCloseTo((365.25 * 38) / 38, 10)
  })

  it('不晚于估值日；近零波动不除零', () => {
    const flat = mk(Array.from({ length: 31 }, () => 100))
    const r = volatility(pf([H('A', 100n)], 0n, '2020-01-20'), new Map([['USD:A', flat]]), ...W)
    expect(r.n).toBe(0)
    const r2 = volatility(pf([H('A', 100n)]), new Map([['USD:A', flat]]), ...W)
    expect(r2.annual).toBe(0)
    expect(r2.rows[0].own).toBe(0)
    expect(r2.rows[0].contribution).toBeNull()
    expect(r2.rows[0].share).toBeNull()
    expect(r2.rows[0].reason).toContain('近零')
  })

  it('非法输入抛错', () => {
    expect(() => volatility(pf([H('A', 100n)]), new Map(), '2020-03-01', '2020-01-01')).toThrow()
    expect(() => volatility({ ...pf([H('A', 100n)]), total: 5n }, new Map(), ...W)).toThrow()
  })
})
