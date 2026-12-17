import { describe, expect, it } from 'vitest'
import { replay, type Series } from './replay'
import { replayFx } from './replayFx'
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

describe('drawdownDetail 峰谷贡献', () => {
  it('峰不在起点、谷不在终点：先涨后深跌再反弹', () => {
    // 100→150→90→120；峰 01-03，谷 01-06；回撤 90/150-1
    const series = mapOf([
      'USD:QQQ',
      ser(['2020-01-02', '2020-01-03', '2020-01-06', '2020-01-07'], [100, 150, 90, 120]),
    ])
    const r = replay(
      pf([{ symbol: 'QQQ', currency: 'USD', value: 100n }], 0n),
      series,
      '2020-01-02',
      '2020-01-07',
    )
    near(r.drawdown!, 90 / 150 - 1)
    expect(r.drawdownDetail).toEqual({
      peak: '2020-01-03',
      trough: '2020-01-06',
      parts: [{ key: 'USD:QQQ', contribution: expect.any(Number) }],
    })
    near(r.drawdownDetail!.parts[0]!.contribution, (1 * (90 - 150)) / 100 / 1.5)
    near(r.drawdownDetail!.parts[0]!.contribution, r.drawdown!)
  })

  it('正缓冲：抗跌标的贡献为正，拖累标的为负，加总=回撤', () => {
    // A 暴跌拖累，B 上涨缓冲；权重各 0.5
    // d0: A100 B100 → nav=1
    // d1: A120 B110 → nav=1.15 峰
    // d2: A60  B130 → nav=0.5*0.6+0.5*1.3=0.95；dd=0.95/1.15-1
    const series = mapOf(
      ['USD:A', ser(['2020-01-02', '2020-01-03', '2020-01-06'], [100, 120, 60])],
      ['USD:B', ser(['2020-01-02', '2020-01-03', '2020-01-06'], [100, 110, 130])],
    )
    const r = replay(
      pf(
        [
          { symbol: 'A', currency: 'USD', value: 500n },
          { symbol: 'B', currency: 'USD', value: 500n },
        ],
        0n,
      ),
      series,
      '2020-01-02',
      '2020-01-06',
    )
    const peakNav = 0.5 * 1.2 + 0.5 * 1.1 // 1.15
    near(r.drawdown!, 0.95 / peakNav - 1)
    expect(r.drawdownDetail!.peak).toBe('2020-01-03')
    expect(r.drawdownDetail!.trough).toBe('2020-01-06')
    const by = Object.fromEntries(r.drawdownDetail!.parts.map(p => [p.key, p.contribution]))
    near(by['USD:A']!, (0.5 * (60 - 120)) / 100 / peakNav) // 负拖累
    near(by['USD:B']!, (0.5 * (130 - 110)) / 100 / peakNav) // 正缓冲
    expect(by['USD:A']!).toBeLessThan(0)
    expect(by['USD:B']!).toBeGreaterThan(0)
    near(
      r.drawdownDetail!.parts.reduce((s, p) => s + p.contribution, 0),
      r.drawdown!,
    )
    // 拖累在前
    expect(r.drawdownDetail!.parts.map(p => p.key)).toEqual(['USD:A', 'USD:B'])
  })

  it('未知与现金不进 parts，仅列已覆盖且不按覆盖率放大', () => {
    // 总额 1000：QQQ 400、未知 300、现金 300
    // QQQ 100→80；峰=起点 nav=1，谷=终点；贡献=0.4*(-0.2)/1=-0.08=drawdown
    const series = mapOf(['USD:QQQ', ser(['2020-02-19', '2020-03-05'], [100, 80])])
    const r = replay(
      pf(
        [
          { symbol: 'QQQ', currency: 'USD', value: 400n },
          { symbol: 'XYZ', currency: 'USD', value: 300n },
        ],
        300n,
      ),
      series,
      '2020-02-19',
      '2020-03-05',
    )
    near(r.covered, 0.4)
    near(r.unknown, 0.3)
    near(r.cash, 0.3)
    near(r.drawdown!, -0.08)
    expect(r.drawdownDetail!.parts).toHaveLength(1)
    expect(r.drawdownDetail!.parts[0]!.key).toBe('USD:QQQ')
    near(r.drawdownDetail!.parts[0]!.contribution, -0.08)
    near(r.drawdownDetail!.parts[0]!.contribution, r.drawdown!)
  })

  it('贡献加总等于组合回撤（多标的+现金）', () => {
    const series = mapOf(
      ['USD:QQQ', ser(['2020-02-19', '2020-02-26', '2020-03-05'], [100, 90, 80])],
      ['USD:AAPL', ser(['2020-02-19', '2020-02-26', '2020-03-05'], [100, 85, 70])],
    )
    const r = replay(
      pf(
        [
          { symbol: 'QQQ', currency: 'USD', value: 300n },
          { symbol: 'AAPL', currency: 'USD', value: 500n },
        ],
        200n,
      ),
      series,
      '2020-02-19',
      '2020-03-05',
    )
    // 单调下跌，峰=起点 nav=1
    near(r.drawdown!, -0.21)
    expect(r.drawdownDetail!.peak).toBe('2020-02-19')
    expect(r.drawdownDetail!.trough).toBe('2020-03-05')
    const sum = r.drawdownDetail!.parts.reduce((s, p) => s + p.contribution, 0)
    near(sum, r.drawdown!)
    near(sum, 0.3 * (80 - 100) / 100 / 1 + 0.5 * (70 - 100) / 100 / 1)
  })

  it('含汇率：replayFx 自动带出 drawdownDetail', () => {
    // USD 价跌 + 汇率跌 → CNY 计价更深回撤
    const series = mapOf(['USD:QQQ', ser(['2020-02-19', '2020-02-26', '2020-03-05'], [100, 90, 80])])
    const fx = { USD: ser(['2020-02-19', '2020-02-26', '2020-03-05'], [7, 7, 6.5]) }
    const r = replayFx(
      pf([{ symbol: 'QQQ', currency: 'USD', value: 1000n }], 0n),
      series,
      '2020-02-19',
      '2020-03-05',
      fx,
    )
    // CNY：700 → 630 → 520；峰起点，谷终点；贡献=(520-700)/700
    near(r.drawdown!, 520 / 700 - 1)
    expect(r.drawdownDetail).toBeDefined()
    expect(r.drawdownDetail!.peak).toBe('2020-02-19')
    expect(r.drawdownDetail!.trough).toBe('2020-03-05')
    expect(r.drawdownDetail!.parts).toEqual([{ key: 'USD:QQQ', contribution: expect.any(Number) }])
    near(r.drawdownDetail!.parts[0]!.contribution, (520 - 700) / 700 / 1)
    near(r.drawdownDetail!.parts[0]!.contribution, r.drawdown!)
  })

  it('无回撤不返回 detail', () => {
    const series = mapOf(['USD:QQQ', ser(['2020-01-02', '2020-01-03'], [100, 110])])
    const r = replay(
      pf([{ symbol: 'QQQ', currency: 'USD', value: 100n }], 0n),
      series,
      '2020-01-02',
      '2020-01-03',
    )
    near(r.drawdown!, 0)
    expect(r.drawdownDetail).toBeUndefined()
  })

  it('起止同日不返回 detail', () => {
    const r = replay(
      pf([{ symbol: 'QQQ', currency: 'USD', value: 100n }], 0n),
      mapOf(['USD:QQQ', ser(['2020-01-02'], [42])]),
      '2020-01-02',
      '2020-01-02',
    )
    expect(r.drawdownDetail).toBeUndefined()
  })

  it('无覆盖 / 纯现金不返回 detail', () => {
    const noCov = replay(
      pf([{ symbol: 'XYZ', currency: 'CNY', value: 800n }], 200n),
      new Map(),
      '2020-01-02',
      '2020-01-06',
    )
    expect(noCov.drawdownDetail).toBeUndefined()
    const cashOnly = replay(pf([], 1000n), new Map(), '2020-01-02', '2020-01-06')
    expect(cashOnly.drawdownDetail).toBeUndefined()
  })

  it('交集稀疏（跨市场休市）不返回 detail', () => {
    const r = replay(
      {
        asOf: '2025-04-11',
        total: 100n,
        cash: 0n,
        holdings: [
          { symbol: 'XLK', currency: 'USD', value: 50n },
          { symbol: '510300', currency: 'CNY', value: 50n },
        ],
      },
      new Map([
        ['USD:XLK', { weekly: true, dates: ['2025-03-28', '2025-04-04', '2025-04-11'], values: [100, 80, 90] }],
        ['CNY:510300', { dates: ['2025-03-28', '2025-04-03', '2025-04-07', '2025-04-11'], values: [100, 101, 85, 104] }],
      ]),
      '2025-03-28',
      '2025-04-11',
    )
    expect(r.drawdown).toBeNull()
    expect(r.path).toEqual([])
    expect(r.drawdownDetail).toBeUndefined()
  })

  it('浮点噪声≤1e-12 不输出虚假谷底 detail', () => {
    // 两日净值在双精度下几乎持平；人为构造相对价使 level 差远小于 1e-12
    // 实际：同价序列 → drawdown=0，无 detail
    const flat = replay(
      pf([{ symbol: 'QQQ', currency: 'USD', value: 100n }], 0n),
      mapOf(['USD:QQQ', ser(['2020-01-02', '2020-01-03'], [100, 100])]),
      '2020-01-02',
      '2020-01-03',
    )
    near(flat.drawdown!, 0)
    expect(flat.drawdownDetail).toBeUndefined()

    // 极小回撤：权重 1，价 1 → 1*(1-1e-13)；若标量 dd 落入噪声带则无 detail
    const tiny = 1 - 1e-13
    const noise = replay(
      pf([{ symbol: 'QQQ', currency: 'USD', value: 100n }], 0n),
      mapOf(['USD:QQQ', ser(['2020-01-02', '2020-01-03'], [1, tiny])]),
      '2020-01-02',
      '2020-01-03',
    )
    expect(Math.abs(noise.drawdown!)).toBeLessThanOrEqual(1e-12)
    expect(noise.drawdownDetail).toBeUndefined()
  })
})
