import { describe, expect, it } from 'vitest'
import { twr, type TwrFlow } from './twr'

const f = (
  id: string,
  date: string,
  amount: bigint,
  before: bigint | null,
): TwrFlow => ({ id, date, amount, before })

describe('twr：基础几何链接', () => {
  it('单笔入金持有：10% → rate=0.1', () => {
    const r = twr([f('a', '2026-01-01', 1_000_00n, 0n)], '2026-06-30', 1_100_00n)
    expect(r.reason).toBe('')
    expect(r.rate).toBeCloseTo(0.1, 12)
    expect(r.segments).toEqual([
      { from: '2026-01-01', to: '2026-06-30', start: 1_000_00n, end: 1_100_00n, rate: 0.1 },
    ])
  })

  it('两段几何链接：(1+0.1)*(1+0.2)-1', () => {
    // 入 100 → 到下笔前 110；再入 90（后 200）→ 期末 240
    const r = twr(
      [
        f('a', '2026-01-01', 100_00n, 0n),
        f('b', '2026-03-01', 90_00n, 110_00n),
      ],
      '2026-06-30',
      240_00n,
    )
    expect(r.reason).toBe('')
    expect(r.segments).toHaveLength(2)
    expect(r.segments[0]).toMatchObject({ start: 100_00n, end: 110_00n, rate: 0.1 })
    expect(r.segments[1]).toMatchObject({ start: 200_00n, end: 240_00n, rate: 0.2 })
    expect(r.rate).toBeCloseTo(1.1 * 1.2 - 1, 12)
  })

  it('首笔 before=null 视为 0', () => {
    const r = twr([f('a', '2026-01-01', 50_00n, null)], '2026-02-01', 50_00n)
    expect(r.rate).toBe(0)
    expect(r.segments[0].start).toBe(50_00n)
  })
})

describe('twr：同日顺序与日内收益', () => {
  it('同日两笔：保留日内涨幅后再入金', () => {
    // 早盘入 100；午盘前已 110；再入 40 → 150；期末 165（+10%）
    const r = twr(
      [
        f('a', '2026-01-10', 100_00n, 0n),
        f('b', '2026-01-10', 40_00n, 110_00n),
      ],
      '2026-01-10',
      165_00n,
    )
    expect(r.segments[0]).toMatchObject({
      from: '2026-01-10', to: '2026-01-10', start: 100_00n, end: 110_00n, rate: 0.1,
    })
    expect(r.segments[1]).toMatchObject({
      from: '2026-01-10', to: '2026-01-10', start: 150_00n, end: 165_00n, rate: 0.1,
    })
    expect(r.rate).toBeCloseTo(0.21, 12)
  })
})

describe('twr：取空再投与无来源余额', () => {
  it('取空后再投入可衔接', () => {
    // 100→200 后全取；再入 50→60
    const r = twr(
      [
        f('a', '2026-01-01', 100_00n, 0n),
        f('b', '2026-02-01', -200_00n, 200_00n),
        f('c', '2026-03-01', 50_00n, 0n),
      ],
      '2026-04-01',
      60_00n,
    )
    expect(r.reason).toBe('')
    expect(r.segments).toHaveLength(2)
    expect(r.segments[0].rate).toBe(1)
    expect(r.segments[1].rate).toBeCloseTo(0.2, 12)
    expect(r.rate).toBeCloseTo(1.4, 12)
  })

  it('取空后再投 before=null 可衔接', () => {
    const r = twr(
      [
        f('a', '2026-01-01', 10_00n, null),
        f('b', '2026-02-01', -10_00n, 10_00n),
        f('c', '2026-03-01', 20_00n, null),
      ],
      '2026-03-31',
      22_00n,
    )
    expect(r.rate).toBeCloseTo(0.1, 12)
  })

  it('零本金期间出现无来源余额拒绝', () => {
    const r = twr(
      [
        f('a', '2026-01-01', 100_00n, 0n),
        f('b', '2026-02-01', -100_00n, 100_00n),
        f('c', '2026-03-01', 50_00n, 30_00n), // 取空后 before>0
      ],
      '2026-04-01',
      80_00n,
    )
    expect(r.rate).toBeNull()
    expect(r.reason).toMatch(/无来源/)
    expect(r.segments).toEqual([])
  })

  it('已取空但期末仍有余额拒绝', () => {
    const r = twr(
      [
        f('a', '2026-01-01', 100_00n, 0n),
        f('b', '2026-02-01', -100_00n, 100_00n),
      ],
      '2026-03-01',
      1n,
    )
    expect(r.rate).toBeNull()
    expect(r.reason).toMatch(/无来源/)
  })
})

describe('twr：真正亏光 −100%', () => {
  it('期末亏光 rate=-1', () => {
    const r = twr([f('a', '2026-01-01', 100_00n, 0n)], '2026-06-30', 0n)
    expect(r.rate).toBe(-1)
    expect(r.segments[0].rate).toBe(-1)
  })

  it('中途市值归零再入金：几何积含 0 → 整体 −100%', () => {
    const r = twr(
      [
        f('a', '2026-01-01', 100_00n, 0n),
        f('b', '2026-02-01', 50_00n, 0n), // 亏光后追加
      ],
      '2026-03-01',
      80_00n,
    )
    expect(r.segments[0].rate).toBe(-1)
    expect(r.rate).toBe(-1)
  })
})

describe('twr：拒绝伪造与缺估值', () => {
  it('缺期末估值', () => {
    const r = twr([f('a', '2026-01-01', 1n, 0n)], '2026-01-02', null)
    expect(r.rate).toBeNull()
    expect(r.reason).toMatch(/缺期末估值/)
  })

  it('未知现金流前估值拒绝伪造', () => {
    const r = twr(
      [
        f('a', '2026-01-01', 100_00n, 0n),
        f('b', '2026-02-01', 10_00n, null),
      ],
      '2026-03-01',
      120_00n,
    )
    expect(r.rate).toBeNull()
    expect(r.reason).toMatch(/未知现金流前估值/)
  })

  it('无现金流', () => {
    expect(twr([], '2026-01-01', 0n).reason).toMatch(/无现金流/)
  })

  it('无流水却有期末余额', () => {
    expect(twr([], '2026-01-01', 1n).reason).toMatch(/无来源/)
  })
})

describe('twr：越界与非数值安全', () => {
  it('估值日／日期无效', () => {
    expect(twr([f('a', '2026-01-01', 1n, 0n)], '2026-13-01', 1n).reason).toMatch(/估值日/)
    expect(twr([f('a', '2026-02-30', 1n, 0n)], '2026-03-01', 1n).reason).toMatch(/日期无效/)
  })

  it('流水晚于估值日', () => {
    expect(twr([f('a', '2026-02-01', 1n, 0n)], '2026-01-01', 1n).reason).toMatch(/晚于/)
  })

  it('日期非升序', () => {
    const r = twr(
      [f('a', '2026-02-01', 10n, 0n), f('b', '2026-01-01', 10n, 10n)],
      '2026-03-01',
      20n,
    )
    expect(r.reason).toMatch(/升序/)
  })

  it('出金超过资产', () => {
    const r = twr(
      [f('a', '2026-01-01', 100n, 0n), f('b', '2026-01-02', -200n, 100n)],
      '2026-01-03',
      0n,
    )
    expect(r.reason).toMatch(/出金超过/)
  })

  it('零本金出金', () => {
    expect(twr([f('a', '2026-01-01', -1n, 0n)], '2026-01-02', 0n).reason).toMatch(/零本金不能出金/)
  })

  it('金额／估值越界', () => {
    const huge = BigInt(Number.MAX_SAFE_INTEGER) + 1n
    expect(twr([f('a', '2026-01-01', 1n, 0n)], '2026-01-02', huge).reason).toMatch(/越界/)
    expect(twr([f('a', '2026-01-01', huge, 0n)], '2026-01-02', 1n).reason).toMatch(/越界/)
    expect(
      twr([f('a', '2026-01-01', 1n, 0n), f('b', '2026-01-02', 1n, huge)], '2026-01-03', 2n).reason,
    ).toMatch(/越界/)
  })

  it('负期末／负 before／零金额／重复 id', () => {
    expect(twr([f('a', '2026-01-01', 1n, 0n)], '2026-01-02', -1n).reason).toMatch(/期末估值无效/)
    expect(
      twr([f('a', '2026-01-01', 1n, 0n), f('b', '2026-01-02', 1n, -1n)], '2026-01-03', 2n).reason,
    ).toMatch(/前估值无效/)
    expect(twr([f('a', '2026-01-01', 0n, 0n)], '2026-01-02', 0n).reason).toMatch(/金额无效/)
    expect(
      twr([f('a', '2026-01-01', 1n, 0n), f('a', '2026-01-02', 1n, 1n)], '2026-01-03', 2n).reason,
    ).toMatch(/重复/)
  })

  it('成功时 reason 为空且 rate 有限', () => {
    const r = twr([f('a', '2026-01-01', 100n, 0n)], '2026-01-02', 100n)
    expect(r.reason).toBe('')
    expect(Number.isFinite(r.rate!)).toBe(true)
  })
})

describe('twr：出金不扭曲策略收益', () => {
  it('大额中途入金后下跌：TWR 反映策略而非资金规模', () => {
    // 100→110（+10%）；再入 890 → 1000；期末 900（−10%）⇒ (1.1)*(0.9)-1 = −0.01
    const r = twr(
      [
        f('a', '2026-01-01', 100_00n, 0n),
        f('b', '2026-02-01', 890_00n, 110_00n),
      ],
      '2026-03-01',
      900_00n,
    )
    expect(r.rate).toBeCloseTo(-0.01, 12)
  })
})
