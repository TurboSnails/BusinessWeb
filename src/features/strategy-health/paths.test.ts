import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { measure } from './metrics'
import { readPath } from './paths'

const root = resolve(__dirname, '../../../public/data')
const load = (rel: string): Record<string, unknown> =>
  JSON.parse(readFileSync(resolve(root, rel), 'utf8')) as Record<string, unknown>

const near = (a: number, b: number, digits = 10) => expect(a).toBeCloseTo(b, digits)

/** 实样 today：用原件 asOf，避免写死日历日导致日后 CI 因「未来日期」失败。 */
function asOfToday(raw: Record<string, unknown>): string {
  const asOf = raw.asOf
  if (typeof asOf !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(asOf)) {
    throw new Error('实样缺合法 asOf，无法作 today')
  }
  return asOf
}

const cbondMini = {
  ledger: 'L-093',
  since: '2026-11-30',
  asOf: '2026-12-02',
  params: { index: '000832', cost: 0.0015 },
  rankings: [{ rankDate: '2026-11-30', recordedAt: '2026-11-30T08:00:00Z', picks: [] }],
  periods: [{ rankDate: '2026-11-30', execDate: '2026-12-01', turnover: 1 }],
  index: [
    ['2026-11-30', 439.77],
    ['2026-12-01', 436.74],
    ['2026-12-02', 436.74 * 1.02],
  ],
  summary: { from: '2026-12-01', through: '2026-12-02' },
  daily: [
    ['2026-12-01', 0.9985, 1],
    ['2026-12-02', 1.008485, 1.02],
  ],
}

describe('readPath 身份与坏数据（合成夹具）', () => {
  it('未知 key / 坏 today / 非对象', () => {
    expect(readPath('macro', {}, '2026-12-02').error).toMatch(/未知数据源/)
    expect(readPath('cbond', {}, '2026-13-01').error).toMatch(/today 非法/)
    expect(readPath('cbond', null, '2026-12-02').error).toMatch(/不是对象/)
  })

  it('身份或前推起点错期 → 空路径', () => {
    expect(readPath('cbond', { ...cbondMini, ledger: 'L-999' }, '2026-12-02').error).toMatch(/身份不符/)
    expect(readPath('cbond', { ...cbondMini, since: '2026-01-01' }, '2026-12-02').error).toMatch(/错期/)
    expect(readPath('cbond', { ...cbondMini, daily: [] }, '2026-12-02').error).toMatch(/无前推样本/)
  })

  it('含未来日期不默丢、整串失败', () => {
    // today 钉在成交日，夹具里故意放更晚的一行
    const r = readPath(
      'cbond',
      {
        ...cbondMini,
        asOf: '2026-12-02',
        summary: { through: '2026-12-02' },
        daily: [
          ['2026-12-01', 0.9985, 1],
          ['2026-12-02', 1.01, 1.02],
        ],
      },
      '2026-12-01',
    )
    expect(r.points).toEqual([])
    expect(r.error).toMatch(/未来日期/)
  })

  it('asOf / through 与末日不一致视为截断', () => {
    const r = readPath('cbond', { ...cbondMini, asOf: '2026-12-03' }, '2026-12-03')
    expect(r.points).toEqual([])
    expect(r.error).toMatch(/截断/)
  })

  it('首期费用缺证或后续指数错位须拒绝', () => {
    expect(readPath('cbond',{...cbondMini,periods:[]},cbondMini.asOf).points).toEqual([])
    const raw = structuredClone(cbondMini)
    raw.index[2][1] = 438.88
    expect(readPath('cbond',raw,raw.asOf).error).toMatch(/指数逐日/)
  })

  it('params.index 必须是 000832', () => {
    const r = readPath('cbond', { ...cbondMini, params: { index: '000300', cost: 0.0015 } }, '2026-12-02')
    expect(r.error).toMatch(/000832/)
  })
})

describe('L093 入场费：since 双 1 基点 + measure 仍见 −0.15%', () => {
  it('手算夹具：since 基点后成交日扣费，measure 首日成本还在', () => {
    const r = readPath('cbond', cbondMini, '2026-12-02')
    expect(r.error).toBeUndefined()
    expect(r.points[0]).toEqual({ date: '2026-11-30', nav: 1, benchmark: 1 })
    expect(r.points[1]).toEqual({ date: '2026-12-01', nav: 0.9985, benchmark: 1 })
    near(r.points[2].nav, 1.008485)
    expect(r.note).toMatch(/入场前资金/)
    expect(r.note).not.toMatch(/;|；/)
    expect(r.note).not.toMatch(/\blate\b/i)

    const m = measure(r.points)!
    near(m.trail[1].strategy, -0.0015)
    near(m.trail[1].benchmark, 0)
    near(m.strategy, 1.008485 / 1 - 1)
    const wiped = measure([
      { date: '2026-12-01', nav: 0.9985, benchmark: 1 },
      { date: '2026-12-02', nav: 1.008485, benchmark: 1.02 },
    ])!
    near(wiped.trail[0].strategy, 0)
    expect(Math.abs(wiped.trail[0].strategy + 0.0015)).toBeGreaterThan(1e-6)
  })

  it('实样：稳定不变量（不锁条数与累计收益）', () => {
    const raw = load('cbond-forward/l093.json')
    const today = asOfToday(raw)
    const daily = raw.daily as [string, number, number][]
    const summary = raw.summary as { through: string }
    const params = raw.params as { index: string; cost: number }
    const periods = raw.periods as { rankDate: string; execDate: string; turnover: number }[]
    expect(daily.length).toBeGreaterThanOrEqual(1)
    expect(periods.length).toBeGreaterThanOrEqual(1)

    const r = readPath('cbond', raw, today)
    expect(r.error).toBeUndefined()
    expect(params.index).toBe('000832')
    expect(r.points[0]).toEqual({ date: raw.since, nav: 1, benchmark: 1 })
    expect(r.points[1].date).toBe(periods[0].execDate)
    near(r.points[1].nav, 1 - params.cost * periods[0].turnover, 6)
    expect(r.points[1].benchmark).toBe(1)
    expect(r.points.at(-1)!.date).toBe(today)
    expect(r.points.at(-1)!.date).toBe(summary.through)
    expect(r.points.at(-1)!.nav).toBe(daily.at(-1)![1])
    expect(r.points.at(-1)!.benchmark).toBe(daily.at(-1)![2])
    // since 基点 + 全日净值
    expect(r.points.length).toBe(daily.length + 1)

    const m = measure(r.points)!
    near(m.trail[1].strategy, -(params.cost * periods[0].turnover), 6)
    near(m.strategy, daily.at(-1)![1] - 1, 5)
    near(m.benchmark, daily.at(-1)![2] - 1, 5)
  })
})

describe('L087 日收益复利', () => {
  it('手算夹具：基点 1，三日复利', () => {
    const r1 = -0.0015122099
    const r2 = -0.003864418
    const r3 = -0.0133351643
    const r = readPath(
      'limitdown',
      {
        ledger: 'L-087',
        since: '2026-12-01',
        asOf: '2026-12-04',
        missing: ['2026-12-01'],
        closes: [
          ['2026-12-01', 6149.94],
          ['2026-12-02', 6140.64],
          ['2026-12-03', 6116.91],
          ['2026-12-04', 6035.33],
        ],
        daily: [
          ['2026-12-02', 1, r1, r1],
          ['2026-12-03', 1, r2, r2],
          ['2026-12-04', 1, r3, r3],
        ],
        summary: { from: '2026-12-01', through: '2026-12-04' },
      },
      '2026-12-04',
    )
    expect(r.error).toBeUndefined()
    expect(r.points[0]).toEqual({ date: '2026-12-01', nav: 1, benchmark: 1 })
    near(r.points[3].nav, 1 * (1 + r1) * (1 + r2) * (1 + r3))
    expect(r.note).toMatch(/复利/)
    expect(r.note).not.toMatch(/;|；/)
  })

  it('实样：复利末日由 daily 自洽推出，对齐 summary/asOf', () => {
    const raw = load('limitdown-forward/l087.json')
    const today = asOfToday(raw)
    const daily = raw.daily as [string, number, number, number][]
    const summary = raw.summary as {
      strategyTotal: number
      holdTotal: number
      from: string
      through: string
    }
    expect(daily.length).toBeGreaterThanOrEqual(1)

    let nav = 1
    let bench = 1
    for (const row of daily) {
      nav *= 1 + row[2]
      bench *= 1 + row[3]
    }

    const r = readPath('limitdown', raw, today)
    expect(r.error).toBeUndefined()
    expect(r.points[0].date).toBe(summary.from)
    expect(r.points.at(-1)!.date).toBe(summary.through)
    expect(r.points.at(-1)!.date).toBe(today)
    near(r.points.at(-1)!.nav, nav, 8)
    near(r.points.at(-1)!.benchmark, bench, 8)
    near(r.points.at(-1)!.nav - 1, summary.strategyTotal, 5)
    near(r.points.at(-1)!.benchmark - 1, summary.holdTotal, 5)
    expect(r.points.length).toBe(daily.length + 1)
    expect(measure(r.points)).not.toBeNull()
  })
})

describe('L110 / L140 实样：对齐原件序列，不锁收益常数', () => {
  it('L110：LVF2 对 HOLD300，起止与 summary 自洽', () => {
    const raw = load('lv-timing-forward/l110.json')
    const today = asOfToday(raw)
    const nav = raw.nav as { dates: string[]; LVF2: number[]; HOLD300: number[] }
    const summary = raw.summary as {
      through: string
      strategies: { LVF2: { total: number }; HOLD300: { total: number } }
    }
    expect(nav.dates.length).toBeGreaterThanOrEqual(2)

    const r = readPath('lvTiming', raw, today)
    expect(r.error).toBeUndefined()
    expect(r.points[0].date).toBe(raw.basePoint)
    expect(r.points.map(p => p.date)).toEqual(nav.dates)
    expect(r.points.map(p => p.nav)).toEqual(nav.LVF2)
    expect(r.points.map(p => p.benchmark)).toEqual(nav.HOLD300)
    expect(r.points.at(-1)!.date).toBe(today)
    expect(r.points.at(-1)!.date).toBe(summary.through)
    const m = measure(r.points)!
    near(m.strategy, nav.LVF2.at(-1)! / nav.LVF2[0]! - 1, 8)
    near(m.benchmark, nav.HOLD300.at(-1)! / nav.HOLD300[0]! - 1, 8)
    near(m.strategy, summary.strategies.LVF2.total, 8)
    near(m.benchmark, summary.strategies.HOLD300.total, 8)
    expect(r.note).not.toMatch(/;|；/)
    expect(r.note).not.toMatch(/\blate\b/i)
  })

  it('L140：E9 对 HOLD，起止与 summary 自洽', () => {
    const raw = load('erp-rsrs-forward/l140.json')
    const today = asOfToday(raw)
    const nav = raw.nav as { dates: string[]; E9: number[]; HOLD: number[] }
    const summary = raw.summary as {
      through: string
      strategies: { E9: { total: number }; HOLD: { total: number } }
    }
    expect(nav.dates.length).toBeGreaterThanOrEqual(2)

    const r = readPath('erpRsrs', raw, today)
    expect(r.error).toBeUndefined()
    expect(r.points[0].date).toBe(raw.basePoint)
    expect(r.points.map(p => p.nav)).toEqual(nav.E9)
    expect(r.points.map(p => p.benchmark)).toEqual(nav.HOLD)
    expect(r.points.at(-1)!.date).toBe(today)
    expect(r.points.at(-1)!.date).toBe(summary.through)
    const m = measure(r.points)!
    near(m.strategy, summary.strategies.E9.total, 8)
    near(m.benchmark, summary.strategies.HOLD.total, 8)
    expect(r.note).not.toMatch(/\blate\b/i)
    expect(r.note).not.toMatch(/;|；/)
  })

  it('L110 基点错期 / 序列缺口（在实样上改坏字段）', () => {
    const raw = load('lv-timing-forward/l110.json')
    const today = asOfToday(raw)
    expect(readPath('lvTiming', { ...raw, basePoint: '2026-12-01' }, today).error).toMatch(/基点错期/)
    const src = raw.nav as { dates: string[]; LVF2: number[]; HOLD300: number[] }
    const broken = [...src.LVF2]
    broken[1] = null as unknown as number
    expect(readPath('lvTiming', { ...raw, nav: { ...src, LVF2: broken } }, today).error).toMatch(/缺失/)
  })
})

describe('L139：空或有样本都按原件分支，不假设永远为空', () => {
  it('按 daily 是否为空分支验收', () => {
    const raw = load('cbond-bsdl-forward/l139.json')
    const today = asOfToday(raw)
    const daily = Array.isArray(raw.daily) ? raw.daily : []
    const r = readPath('cbondBsdl', raw, today)
    expect(r.note).toMatch(/入场前资金/)
    expect(r.note).not.toMatch(/;|；/)
    if (daily.length === 0) {
      expect(r.points).toEqual([])
      expect(r.error).toMatch(/无前推样本/)
      return
    }
    // 一旦前推开始记账：与 L093 相同的稳定不变量
    const periods = raw.periods as { execDate: string; turnover: number }[]
    const params = raw.params as { cost: number; index: string }
    const summary = raw.summary as { through: string }
    expect(r.error).toBeUndefined()
    expect(params.index).toBe('000832')
    expect(r.points[0]).toEqual({ date: raw.since, nav: 1, benchmark: 1 })
    expect(r.points[1].date).toBe(periods[0].execDate)
    near(r.points[1].nav, 1 - params.cost * periods[0].turnover, 6)
    expect(r.points.at(-1)!.date).toBe(today)
    expect(r.points.at(-1)!.date).toBe(summary.through)
    expect(measure(r.points)).not.toBeNull()
  })
})

describe('有样本实样均可读（条数随日更浮动）', () => {
  it('各源：有 daily/nav 则 ≥2 点且可 measure，空则明确无样本', () => {
    const cases = [
      ['cbond', 'cbond-forward/l093.json', (d: Record<string, unknown>) => (d.daily as unknown[])?.length ?? 0],
      ['limitdown', 'limitdown-forward/l087.json', (d: Record<string, unknown>) => (d.daily as unknown[])?.length ?? 0],
      ['lvTiming', 'lv-timing-forward/l110.json', (d: Record<string, unknown>) => (d.nav as { dates?: unknown[] })?.dates?.length ?? 0],
      ['erpRsrs', 'erp-rsrs-forward/l140.json', (d: Record<string, unknown>) => (d.nav as { dates?: unknown[] })?.dates?.length ?? 0],
      ['cbondBsdl', 'cbond-bsdl-forward/l139.json', (d: Record<string, unknown>) => (d.daily as unknown[])?.length ?? 0],
    ] as const

    for (const [key, rel, count] of cases) {
      const raw = load(rel)
      const today = asOfToday(raw)
      const r = readPath(key, raw, today)
      if (count(raw) === 0) {
        expect(r.points, key).toEqual([])
        expect(r.error, key).toMatch(/无前推样本|样本不足/)
        continue
      }
      expect(r.error, key).toBeUndefined()
      expect(r.points.length, key).toBeGreaterThanOrEqual(2)
      expect(r.points.at(-1)!.date, key).toBe(today)
      expect(measure(r.points), key).not.toBeNull()
    }
  })
})
