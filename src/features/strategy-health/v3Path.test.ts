import { describe, expect, it } from 'vitest'
import { simulatePath } from '../../../scripts/lib/stress-policies.mjs'
import { measure } from './metrics'
import { v3Path } from './v3Path'

const TODAY = '2026-12-18'
const empty = { rule: 'v3-20261218', since: TODAY, rows: [], paths: null }
const hand = { v3: {
  ...empty,
  rows: [
    { date: TODAY, close: 100, gap: false, weights: { half: 1 } },
    { date: '2026-12-21', close: 110, gap: false, weights: { half: 0.5 } },
    { date: '2026-12-22', close: 99, gap: false, weights: { half: 0.5 } },
  ],
  paths: {
    hold: { total: -0.01, maxDD: -0.1 },
    half: { total: -0.010495, maxDD: -0.10045 },
  },
} }
const near = (a: number, b: number, digits = 12) => expect(a).toBeCloseTo(b, digits)


describe('v3Path 身份与尚未开始', () => {
  it('坏 today / 非对象 / 缺账本', () => {
    expect(v3Path({}, '2026-13-01').error).toMatch(/today 非法/)
    expect(v3Path(null, TODAY).error).toMatch(/不是对象/)
    expect(v3Path({}, TODAY).error).toMatch(/缺 v3/)
  })

  it('规则或 since 错期', () => {
    expect(v3Path({ v3: { rule: 'v2', since: '2026-12-18', rows: [] } }, TODAY).error).toMatch(/规则不符/)
    expect(
      v3Path({ v3: { rule: 'v3-20261218', since: '2026-01-01', rows: [] } }, TODAY).error,
    ).toMatch(/错期/)
  })

  it('空 rows：尚未开始，不用回测补', () => {
    const raw = { v3: empty }
    expect(raw.v3.rows).toEqual([])
    expect(raw.v3.paths).toBeNull()
    const r = v3Path(raw, TODAY)
    expect(r.points).toEqual([])
    expect(r.error).toMatch(/尚未开始/)
    expect(r.benchmark).toBe('持有 ACWI（hold）')
    expect(r.note).toMatch(/历史回测不计入/)
    expect(r.note).toMatch(/10bp/)
  })

  it('单日样本不足', () => {
    const r = v3Path(
      {
        v3: {
          rule: 'v3-20261218',
          since: '2026-12-18',
          rows: [{ date: '2026-12-18', close: 100, gap: false, weights: { half: 1 } }],
          paths: null,
        },
      },
      TODAY,
    )
    expect(r.points).toEqual([])
    expect(r.error).toMatch(/样本不足/)
  })
})

describe('v3Path 手造半仓 vs hold，对照官方 simulatePath', () => {
  it('三日夹具：点列、total/maxDD 与官方一致，并核对 paths 汇总', () => {
    const raw = hand
    const rows = raw.v3.rows
    const officialHalf = simulatePath(rows, 'half')
    const officialHold = simulatePath(rows, 'hold', 10, 1)
    expect(officialHalf).not.toBeNull()
    expect(officialHold).not.toBeNull()

    // 手算：D0=1；D1 全仓 +10% → 1.1；D2 全仓赚 -10% 后换至 0.5，扣 5bp → 1.1*0.9*0.9995
    const r = v3Path(raw, '2026-12-22')
    expect(r.error).toBeUndefined()
    expect(r.points).toHaveLength(3)
    expect(r.points[0]).toEqual({ date: '2026-12-18', nav: 1, benchmark: 1 })
    near(r.points[1].nav, 1.1)
    near(r.points[1].benchmark, 1.1)
    near(r.points[2].nav, 1.1 * 0.9 * 0.9995)
    near(r.points[2].benchmark, 0.99)

    near(r.points.at(-1)!.nav - 1, officialHalf!.total)
    near(r.points.at(-1)!.benchmark - 1, officialHold!.total)
    near(r.points.at(-1)!.nav - 1, raw.v3.paths.half.total)
    near(r.points.at(-1)!.benchmark - 1, raw.v3.paths.hold.total)

    const m = measure(r.points)!
    near(m.strategy, officialHalf!.total)
    near(m.benchmark, officialHold!.total)
    near(m.drawdown.worst, officialHalf!.maxDD)
    near(officialHalf!.maxDD, raw.v3.paths.half.maxDD)
    near(officialHold!.maxDD, raw.v3.paths.hold.maxDD)
  })

  it('paths 被篡改 → 空路径', () => {
    const raw = hand
    const broken = structuredClone(raw)
    broken.v3.paths.half.total += 0.01
    expect(v3Path(broken, '2026-12-22').error).toMatch(/paths\.half/)
  })

  it('缺 paths 汇总 → 空路径', () => {
    expect(v3Path({ v3: { ...hand.v3, paths: null } }, '2026-12-22').error).toMatch(/缺 paths/)
  })
  it('真断档 → 空路径', () => {
    const raw = structuredClone(hand)
    raw.v3.rows.splice(1, 1)
    raw.v3.rows[1].gap = true
    expect(v3Path(raw, '2026-12-22')).toMatchObject({ points: [], error: expect.stringMatching(/断档/) })
  })
  it('前一行就是上一交易日的断档标记是误报：照常核算，并在说明里写明', () => {
    const raw = structuredClone(hand)
    raw.v3.rows[2].gap = true
    // 断档标记当天不换仓，与账本汇总同一口径
    const sim = (id: string, fixed: number | null) => simulatePath(raw.v3.rows, id, 10, fixed)!
    raw.v3.paths = { half: sim('half', null), hold: sim('hold', 1) }
    const r = v3Path(raw, '2026-12-22')
    expect(r.error).toBeUndefined()
    expect(r.points).toHaveLength(3)
    expect(r.note).toContain('2026-12-22 因行情来源漏了前一天收盘被误标断档')
  })
  it('未来日期和非正收盘都不能参与计算', () => {
    expect(v3Path(hand, TODAY).error).toMatch(/未来日期/)
    const raw = structuredClone(hand)
    raw.v3.rows[1].close = 0
    expect(v3Path(raw, '2026-12-22').error).toMatch(/收盘非法/)
  })
  it('固定半仓不能串用动态仓位', () => {
    const raw = structuredClone(hand)
    raw.v3.rows[1].weights.half = 0.75
    expect(v3Path(raw, '2026-12-22').error).toMatch(/仓位非法/)
  })
})
