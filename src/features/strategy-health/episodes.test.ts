import { describe, expect, it } from 'vitest'
import { episodes } from './episodes'
import { measure, type TrailPoint } from './metrics'

// 基准恒为 0 时，累计收益差等于策略收益，相对净值也等于它
const tp = (date: string, excess: number, drawdown = 0): TrailPoint => ({ date, strategy: excess, benchmark: 0, relative: excess, drawdown })

describe('episodes', () => {
  it('空路径返回空', () => expect(episodes([])).toEqual([]))

  it('首次达到 3 个百分点时触发，不插值', () => {
    const r = episodes([tp('2026-01-01', 0), tp('2026-01-02', -0.02), tp('2026-01-05', -0.04), tp('2026-01-06', -0.05)])
    expect(r).toEqual([{ kind: 'behind', anchor: '2026-01-01', triggered: '2026-01-05', triggerValue: -0.04, ended: null, worst: -0.05, worstDate: '2026-01-06', current: -0.05 }])
  })

  it('恰好等于阈值（含浮点误差）触发', () => {
    const r = episodes([tp('2026-01-01', 0), tp('2026-01-02', -(0.1 + 0.2 - 0.3) - 0.03 + 1e-13), tp('2026-02-01', -0.03)])
    expect(r[0].triggered).toBe('2026-01-02')
    const d = episodes([tp('2026-01-01', 0, 0), tp('2026-01-02', 0, -0.05)])
    expect(d[0]).toMatchObject({ kind: 'drawdown', triggered: '2026-01-02', triggerValue: -0.05 })
  })

  it('未达阈值且不足 30 天不触发；满 30 自然日跨月触发', () => {
    expect(episodes([tp('2026-01-01', 0), tp('2026-01-30', -0.001)])).toEqual([])
    const r = episodes([tp('2026-01-01', 0), tp('2026-01-20', -0.001), tp('2026-01-31', -0.002), tp('2026-02-05', -0.001)])
    expect(r[0]).toMatchObject({ triggered: '2026-01-31', triggerValue: -0.002 })
    const m = episodes([tp('2026-01-31', 0), tp('2026-02-10', -0.001), tp('2026-03-02', -0.001), tp('2026-03-03', -0.001)])
    expect(m[0].triggered).toBe('2026-03-02')
  })

  it('幅度缩小不解除，追平才解除并记 0；之后可复发', () => {
    const r = episodes([
      tp('2026-01-01', 0), tp('2026-01-02', -0.04), tp('2026-01-03', -0.01), tp('2026-01-04', 0),
      tp('2026-01-05', -0.05), tp('2026-01-06', -0.035),
    ])
    expect(r).toHaveLength(2)
    expect(r[0]).toMatchObject({ anchor: '2026-01-04', triggered: '2026-01-05', ended: null, worst: -0.05, current: -0.035 })
    expect(r[1]).toMatchObject({ anchor: '2026-01-01', triggered: '2026-01-02', ended: '2026-01-04', worst: -0.04, worstDate: '2026-01-02', current: 0 })
  })

  it('两类独立，同日 behind 优先，按触发日降序', () => {
    const r = episodes([tp('2026-01-01', 0, 0), tp('2026-01-02', -0.03, -0.06), tp('2026-01-03', 0, -0.06)])
    expect(r.map(e => e.kind)).toEqual(['behind', 'drawdown'])
    expect(r[0].ended).toBe('2026-01-03')
    expect(r[1].ended).toBeNull()
  })

  it('无前视：追加后续观测不改变已有触发', () => {
    const base = [tp('2026-01-01', 0), tp('2026-01-02', -0.031), tp('2026-01-03', -0.04)]
    const a = episodes(base)
    const b = episodes([...base, tp('2026-01-04', 0.01)])
    expect(b[0]).toMatchObject({ anchor: a[0].anchor, triggered: a[0].triggered, triggerValue: a[0].triggerValue, worst: a[0].worst })
    expect(b[0].ended).toBe('2026-01-04')
  })

  it('幅度用累计收益差而非相对净值：策略+16%基准+19%触发', () => {
    const m = measure([
      { date: '2026-01-01', nav: 1, benchmark: 1 },
      { date: '2026-01-02', nav: 1.16, benchmark: 1.19 },
    ])!
    const r = episodes(m.trail)
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ kind: 'behind', triggered: '2026-01-02', ended: null })
    expect(r[0].triggerValue).toBeCloseTo(-0.03, 12)
    expect(r[0].worst).toBeCloseTo(-0.03, 12)
    expect(r[0].current).toBeCloseTo(-0.03, 12)
  })

  it('策略-22.5%基准-20%：相对净值-3.1%但收益差仅-2.5%，不触发', () => {
    const m = measure([
      { date: '2026-01-01', nav: 1, benchmark: 1 },
      { date: '2026-01-02', nav: 0.775, benchmark: 0.8 },
    ])!
    expect(m.trail[1].relative).toBeLessThan(-0.03)
    expect(episodes(m.trail).filter(e => e.kind === 'behind')).toEqual([])
  })
})
