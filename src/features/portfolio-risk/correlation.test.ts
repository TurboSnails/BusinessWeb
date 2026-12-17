import { describe, expect, it } from 'vitest'
import { correlate } from './correlation'
import type { Series } from './replay'
import type { Portfolio } from './types'

const pf = (holdings: Portfolio['holdings'], cash = 0n, asOf = '2021-12-31'): Portfolio => ({
  asOf, cash, holdings, total: cash + holdings.reduce((t, h) => t + h.value, 0n),
})
const days = (n: number, from = '2020-01-01') =>
  Array.from({ length: n }, (_, i) => new Date(Date.parse(`${from}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10))
const mk = (values: number[], weekly?: boolean): Series => ({ dates: days(values.length), values, ...(weekly ? { weekly } : {}) })
// 价格由收益序列累乘
const path = (rets: number[]) => rets.reduce<number[]>((a, r) => [...a, a[a.length - 1] * (1 + r)], [100])
const H = (symbol: string, value: bigint) => ({ symbol, currency: 'USD' as const, value })
// 31 个价格 -> 30 个收益
const base = Array.from({ length: 30 }, (_, i) => (i % 2 ? 0.02 : -0.01))

describe('correlate', () => {
  it('同向、反向、手算 r=0.6；covered 与排序', () => {
    // 手算：x=[1,-1,1,-1,...] y 与 x 相关
    const x = Array.from({ length: 30 }, (_, i) => (i % 2 ? -0.01 : 0.01))
    const neg = x.map(v => -v)
    // y 前 15 个与 x 同号，其余 15 个为 [+,+,-,-,...] 相关 = 0.6? 用独立计算检验
    const y = x.map((v, i) => (i < 20 ? v : -v))
    // x、y 均值 0；sxy = 20*1e-4 - 10*1e-4 = 1e-3；sxx=syy=30e-4 => r=1/3
    const series = new Map([
      ['USD:A', mk(path(x))], ['USD:B', mk(path(x.map(v => v * 2)))], ['USD:C', mk(path(neg))], ['USD:D', mk(path(y))],
    ])
    const r = correlate(pf([H('A', 400n), H('B', 300n), H('C', 200n), H('D', 50n)], 50n), series, '2020-01-01', '2020-02-01')
    const get = (l: string, rr: string) => r.pairs.find(p => p.left === `USD:${l}` && p.right === `USD:${rr}`)!
    expect(get('A', 'B').r).toBeCloseTo(1, 9)
    expect(get('A', 'C').r).toBeCloseTo(-1, 9)
    expect(get('A', 'D').r!).toBeCloseTo(1 / 3, 6)
    expect(get('A', 'B').n).toBe(30)
    expect(get('A', 'B').from).toBe('2020-01-01')
    expect(get('A', 'B').to).toBe('2020-01-31')
    expect(r.pairs).toHaveLength(6)
    expect(r.covered).toBeCloseTo(0.95, 12)
    expect(r.missing).toEqual([])
    expect(r.omitted).toBe(0)
  })

  it('缺价、周线、非法、样本不足：标记且不当 0；covered 不含它们', () => {
    const series = new Map([
      ['USD:A', mk(path(base))], ['USD:B', mk(path(base.map(v => v * 3)))],
      ['USD:W', mk(path(base), true)], ['USD:S', mk(path(base.slice(0, 10)))],
      ['USD:X', { dates: ['2020-01-01', '2020-01-02'], values: [1, 0] }],
    ])
    const r = correlate(
      pf([H('A', 100n), H('B', 90n), H('W', 80n), H('S', 70n), H('X', 60n), H('M', 50n)]),
      series, '2020-01-01', '2020-02-01',
    )
    expect(r.missing).toEqual(['USD:W', 'USD:S', 'USD:X', 'USD:M'])
    expect(r.covered).toBeCloseTo(190 / 450, 12)
    const why = (k: string) => r.pairs.find(p => p.left === 'USD:A' && p.right === `USD:${k}`)!
    expect(why('W').reason).toBe('weekly')
    expect(why('S').reason).toBe('insufficient')
    expect(why('X').reason).toBe('invalid')
    expect(why('M').reason).toBe('missing')
    expect(why('M').r).toBeNull()
    expect(why('M').n).toBe(0)
    expect(r.pairs.find(p => p.right === 'USD:B')!.r).toBeCloseTo(1, 9)
  })

  it('常量不给 r；<30 对收益不给 r', () => {
    const flat = mk(Array(31).fill(10))
    const series = new Map([['USD:A', mk(path(base))], ['USD:F', flat], ['USD:B', mk(path(base).slice(0, 30))]])
    const r = correlate(pf([H('A', 3n), H('F', 2n), H('B', 1n)]), series, '2020-01-01', '2020-02-01')
    expect(r.pairs.find(p => p.right === 'USD:F')).toMatchObject({ r: null, reason: 'constant', n: 30 })
    // B 仅 30 个价格 -> 资产本身样本不足
    expect(r.pairs.find(p => p.right === 'USD:B')).toMatchObject({ r: null, reason: 'insufficient' })
    expect(r.missing).toEqual(['USD:B'])
  })

  it('间隔>7 自然日的收益跳过；共同日取交集', () => {
    // A 全日线 41 天；B 缺 2020-01-11..01-20（间隔 > 7）
    const rets = Array.from({ length: 40 }, (_, i) => (i % 3 === 0 ? 0.03 : -0.01 + (i % 2) * 0.005))
    const a = mk(path(rets))
    const keep = a.dates.map((d, i) => [d, a.values[i]] as const).filter(([d]) => d <= '2020-01-10' || d >= '2020-01-21')
    const b: Series = { dates: keep.map(k => k[0]), values: keep.map(k => k[1]) }
    const r = correlate(pf([H('A', 2n), H('B', 1n)]), new Map([['USD:A', a], ['USD:B', b]]), '2020-01-01', '2020-02-10')
    // 共同日 41-10=31 天，间隔 1 的收益 = 30 - 1（01-10→01-21 跳过） ... 共同日 1..10 与 21..41 => 10+21=31，收益 9+20=29
    expect(r.pairs[0].n).toBe(29)
    expect(r.pairs[0].r).toBeNull()
    expect(r.pairs[0].reason).toBe('insufficient')
  })

  it('区间不越估值日', () => {
    const s = mk(path(Array.from({ length: 40 }, (_, i) => (i % 2 ? 0.02 : -0.01))))
    const series = new Map([['USD:A', s], ['USD:B', s]])
    const r = correlate(pf([H('A', 1n), H('B', 1n)], 0n, '2020-01-31'), series, '2020-01-01', '2020-02-10')
    expect(r.pairs[0].to).toBe('2020-01-31')
    expect(r.pairs[0].n).toBe(30)
    const after = correlate(pf([H('A', 1n), H('B', 1n)], 0n, '2019-12-01'), series, '2020-01-01', '2020-02-10')
    expect(after.pairs[0].r).toBeNull()
    expect(after.covered).toBe(0)
  })

  it('合并同键、前 20 截断、omitted、现金不入选', () => {
    const s = mk(path(base))
    const hs = [H('A', 5n), H('A', 5n), ...Array.from({ length: 21 }, (_, i) => H(`S${String(i).padStart(2, '0')}`, BigInt(9 - (i % 9))))]
    const series = new Map<string, Series>([['USD:A', s]])
    const r = correlate(pf(hs, 7n), series, '2020-01-01', '2020-02-01')
    expect(r.omitted).toBe(22 - 20)
    expect(r.pairs).toHaveLength(190)
    expect(r.pairs[0].left).toBe('USD:A')
    expect(r.covered).toBeCloseTo(10 / (10 + hs.slice(2).reduce((t, h) => t + Number(h.value), 0) + 7), 12)
  })

  it('非法输入抛错', () => {
    expect(() => correlate(pf([H('A', 1n)]), new Map(), '2020-02-01', '2020-01-01')).toThrow()
    expect(() => correlate({ ...pf([H('A', 1n)]), total: 5n }, new Map(), '2020-01-01', '2020-02-01')).toThrow()
  })
})
