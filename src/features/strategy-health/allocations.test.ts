import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { allocations } from './allocations'

type Obj = Record<string, unknown>
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T

// 自造夹具：数字按原生成器公式手算，不取自线上账本。
// 净收益 = Σ 权重 × 腿收益 − 0.05% × 换手，前推首月换手为 0。
function ledger(extra: Obj, months: Obj[], through = months.length): Obj {
  return {
    schemaVersion: 1,
    readings: [], months, summary: { months: through }, ...extra,
  }
}

// L-086：12 月 R2 毛 0.85×0.02 + 0.15×0.01 = 0.0185，B 毛 0.85×0.02 + 0.15×0.004 = 0.0176
// 1 月 R2 毛 0.7×(−0.01) + 0.15×0.02 + 0.15×0.003 = −0.00355，换手 0.1 成本 0.00005，净 −0.0036
// 1 月 B 毛 0.7×(−0.01) + 0.3×0.003 = −0.0061，净 −0.00615
const refillMonths = (): Obj[] => [
  {
    t: '2026-12', from: '2026-11', days: ['2026-11-30', '2026-12-31'],
    weights: { R2: { eq: 0.85, mf: 0.15, cash: 0 }, B: { eq: 0.85, mf: 0, cash: 0.15 } },
    sleeve: { eq: 0.02, mf: 0.01, cash: 0.004 }, turnover: { R2: 0, B: 0 },
    net: { R2: 0.0185, B: 0.0176, H: 0.02 },
  },
  {
    t: '2027-01', from: '2026-12', days: ['2026-12-31', '2027-01-29'],
    weights: { R2: { eq: 0.7, mf: 0.15, cash: 0.15 }, B: { eq: 0.7, mf: 0, cash: 0.3 } },
    sleeve: { eq: -0.01, mf: 0.02, cash: 0.003 }, turnover: { R2: 0.1, B: 0.1 },
    net: { R2: -0.0036, B: -0.00615, H: -0.01 },
  },
]
const refill = (months = refillMonths(), through?: number): Obj =>
  ledger({ ledger: 'L-086', since: '2026-12', startReading: '2026-11' }, months, through)

// L-138：X4 毛 0.35×(−0.02) + 0.35×0.01 + 0.3×0.003 = −0.0026，B 毛 0.7×(−0.02) + 0.3×0.003 = −0.0131
const turbMonths = (): Obj[] => [{
  t: '2027-01', from: '2026-12', days: ['2026-12-31', '2027-01-29'],
  weights: { X4: { eq: 0.35, mf: 0.35, cash: 0.3 }, B: { eq: 0.7, mf: 0, cash: 0.3 } },
  sleeve: { eq: -0.02, mf: 0.01, cash: 0.003 }, turnover: { X4: 0, B: 0 },
  net: { X4: -0.0026, B: -0.0131, H: -0.02 },
}]
const turb = (months = turbMonths()): Obj => ledger({ ledger: 'L-138', since: '2027-01', startReading: '2026-12' }, months)

// L-141：K2 毛 0.7×0.03 + 0.15×0.02 + 0.15×0.004 = 0.0246，基准 H 即持有 SPY 月收益 0.01
const k2Months = (): Obj[] => [{
  t: '2027-01', from: '2026-12', days: ['2026-12-31', '2027-01-29'],
  weights: { K2: { sec: 0.7, eq: 0, mf: 0.15, cash: 0.15 }, B: { sec: 0, eq: 0.7, mf: 0, cash: 0.3 } },
  sleeve: { sec: 0.03, eq: 0.01, mf: 0.02, cash: 0.004 }, turnover: { K2: 0, B: 0 },
  net: { K2: 0.0246, B: 0.0073, H: 0.01 },
}]
const k2 = (months = k2Months()): Obj => ledger({ ledger: 'L-141', since: '2027-01', startReading: '2026-12' }, months)

const three = (over: Obj = {}): Obj => ({
  schemaVersion: 1,
  ledger: 'L-117', since: '2026-12', rows: [], returns: [], missing: [], ...over,
})

function expectFailed(f: ReturnType<typeof allocations>, mode: 'invalid' | 'restricted' | 'waiting', hint?: string): void {
  expect(f.mode).toBe(mode)
  expect(f.points).toEqual([])
  expect(f.error).toMatch(/[一-龥]/)
  if (hint) expect(f.error).toContain(hint)
  expect(f.basis).not.toBe('')
}

describe('allocations 有样本', () => {
  it('L-086 按手算逐月复利，起点是前一期月末双 1，日期是日历月末', () => {
    const f = allocations('refill', refill(), '2027-02-10')
    expect(f.mode).toBe('ready')
    expect(f.error).toBeUndefined()
    expect(f.cadence).toBe('monthly')
    expect(f.points.map(p => p.date)).toEqual(['2026-11-30', '2026-12-31', '2027-01-31'])
    expect(f.points[0]).toEqual({ date: '2026-11-30', nav: 1, benchmark: 1 })
    // 1.0185 × 0.9964 = 1.0148334，1.0176 × 0.99385 = 1.01134176
    expect(f.points[1].nav).toBeCloseTo(1.0185, 12)
    expect(f.points[1].benchmark).toBeCloseTo(1.0176, 12)
    expect(f.points[2].nav).toBeCloseTo(1.0148334, 12)
    expect(f.points[2].benchmark).toBeCloseTo(1.01134176, 12)
    expect(f.benchmark).toContain('B')
  })

  it('L-138 用 X4 对现行 B，一个月即有两点', () => {
    const f = allocations('turbMf', turb(), '2027-02-10')
    expect(f.mode).toBe('ready')
    expect(f.points).toHaveLength(2)
    expect(f.points[0]).toEqual({ date: '2026-12-31', nav: 1, benchmark: 1 })
    expect(f.points[1].date).toBe('2027-01-31')
    expect(f.points[1].nav).toBeCloseTo(0.9974, 12)
    expect(f.points[1].benchmark).toBeCloseTo(0.9869, 12)
  })

  it('L-141 用 K2 对持有 SPY 主对照，基准取 sleeve.eq', () => {
    const f = allocations('l077k2', k2(), '2027-02-10')
    expect(f.mode).toBe('ready')
    expect(f.points[1].nav).toBeCloseTo(1.0246, 12)
    expect(f.points[1].benchmark).toBeCloseTo(1.01, 12)
    expect(f.benchmark).toContain('SPY')
  })

  it('空账本之后追加首期，自动出值', () => {
    expect(allocations('turbMf', turb([]), '2027-02-10').mode).toBe('waiting')
    expect(allocations('turbMf', turb(turbMonths()), '2027-02-10').mode).toBe('ready')
  })
})

describe('allocations 等待与限制', () => {
  it.each([
    ['refill', refill([])],
    ['turbMf', turb([])],
    ['l077k2', k2([])],
  ])('%s 结构正确的空账本是 waiting', (key, raw) => {
    const f = allocations(key, raw, '2026-12-18')
    expectFailed(f, 'waiting', '等待')
    expect(f.waiting).toBe(true)
  })

  it('L-117 只冻结权重，结构正确时 restricted，权重不会变成净值', () => {
    const frozenAt = '2027-01-01'
    const tier = { value: 'neutral', status: 'official' }
    const market = { inputs: { tier }, votes: { valuation: false, trend: true, liquidity: false, global: false }, share: 0.75, favorable: 3 }
    const rows = [{ month: '2026-12', frozenAt, markets: { A: market, H: market } }]
    const returns = [{ month: '2027-01', signalMonth: '2026-12', signalStatus: 'frozen', frozenAt, fA: 0.75, fH: 0.75,
      weights: { us: 0.43, a: 0.27, h: 0.1575, cash: 0.1425 } }]
    expectFailed(allocations('threeMarket', three(), '2026-12-18'), 'restricted', '不能从本账本还原')
    expectFailed(allocations('threeMarket', three({ returns }), '2027-01-10'), 'invalid', '没有一一对应')
    const f = allocations('threeMarket', three({ rows, returns }), '2027-02-10')
    expectFailed(f, 'restricted', '已冻结 1 个信号月')
    expect(f.benchmark).toContain('43/36/21')
  })
})

describe('allocations 坏数据与防未来', () => {
  it('未结束的月份与未来月份一律 invalid', () => {
    expectFailed(allocations('turbMf', turb(), '2027-01-31'), 'invalid', '未结束或未来')
    expectFailed(allocations('turbMf', turb(), '2027-01-15'), 'invalid', '未结束或未来')
    expect(allocations('turbMf', turb(), '2027-02-01').mode).toBe('ready')
    expectFailed(allocations('refill', refill(), '2027-01-31'), 'invalid', '2027-01')
  })

  it('asOf、generatedAt 晚于今天', () => {
    expectFailed(allocations('refill', { ...refill(), asOf: '2027-03-01' }, '2027-02-10'), 'invalid', 'asOf')
    expectFailed(allocations('refill', { ...refill(), generatedAt: '2027-03-01T00:00:00Z' }, '2027-02-10'), 'invalid', 'generatedAt')
    expectFailed(allocations('threeMarket', three({ asOf: '2027-03-01' }), '2027-02-10'), 'invalid', 'asOf')
  })

  it('缺行、错序、重复与行数不一致', () => {
    const [dec, jan] = refillMonths()
    expectFailed(allocations('refill', refill([jan], 1), '2027-02-10'), 'invalid', '缺行或错序')
    expectFailed(allocations('refill', refill([jan, dec], 2), '2027-02-10'), 'invalid', '缺行或错序')
    expectFailed(allocations('refill', refill([dec, dec], 2), '2027-02-10'), 'invalid', '缺行或错序')
    expectFailed(allocations('refill', refill([dec, jan], 1), '2027-02-10'), 'invalid', 'summary.months')
    expectFailed(allocations('refill', refill([dec], 2), '2027-02-10'), 'invalid', '疑似缺行')
    expectFailed(allocations('refill', refill([], 1), '2027-02-10'), 'invalid', '疑似缺行')
  })

  it('身份、起点与结构错误', () => {
    expectFailed(allocations('refill', { ...refill(), ledger: 'L-087' }, '2027-02-10'), 'invalid', '身份不符')
    const noId = refill() as Obj
    delete noId.ledger
    expectFailed(allocations('refill', noId, '2027-02-10'), 'invalid', '缺身份')
    expectFailed(allocations('refill', { ...refill(), since: '2027-01' }, '2027-02-10'), 'invalid', '前推起点错期')
    expectFailed(allocations('refill', { ...refill(), startReading: '2026-10' }, '2027-02-10'), 'invalid', '起点读数月错期')
    expectFailed(allocations('turbMf', { ...turb(), ledger: 'L-141' }, '2027-02-10'), 'invalid', '身份不符')
    expectFailed(allocations('refill', { ...refill(), months: {} }, '2027-02-10'), 'invalid', 'months')
    expectFailed(allocations('refill', { ...refill(), readings: null }, '2027-02-10'), 'invalid', 'readings')
    expectFailed(allocations('refill', { ...refill(), summary: null }, '2027-02-10'), 'invalid', 'summary')
    expectFailed(allocations('refill', null, '2027-02-10'), 'invalid', '不是对象')
    expectFailed(allocations('refill', [], '2027-02-10'), 'invalid', '不是对象')
    expectFailed(allocations('refill', 'x', '2027-02-10'), 'invalid')
    expectFailed(allocations('nope', refill(), '2027-02-10'), 'invalid', '未知来源')
    expectFailed(allocations('refill', refill(), '2027-02-30'), 'invalid', '日期非法')
    expectFailed(allocations('threeMarket', three({ ledger: 'L-086' }), '2027-02-10'), 'invalid', '身份不符')
    expectFailed(allocations('threeMarket', three({ rows: undefined }), '2027-02-10'), 'invalid', 'rows')
    expectFailed(allocations('threeMarket', three({ returns: [{ month: '2027-01' }] }), '2027-02-10'), 'invalid', '权重')
    expectFailed(allocations('threeMarket', three({ rows: [{ month: '2027-05' }] }), '2027-02-10'), 'invalid', '未结束或未来')
    expectFailed(allocations('threeMarket', three({ returns: [{ month: '2027-05', weights: {} }] }), '2027-02-10'), 'invalid', '未来月份')
  })

  it('月行内字段损坏不会静默填零', () => {
    const bad = (mutate: (rows: Obj[]) => void, hint: string, key = 'refill'): void => {
      const rows = clone(refillMonths())
      mutate(rows)
      expectFailed(allocations(key, refill(rows), '2027-02-10'), 'invalid', hint)
    }
    bad(r => { r[1].from = '2026-11' }, '读数月应为')
    bad(r => { r[0].days = ['2026-11-30'] }, '成交日区间')
    bad(r => { r[0].days = ['2026-12-01', '2026-12-31'] }, '成交日区间与月份不符')
    bad(r => { r[0].days = ['2026-11-30', '2027-01-04'] }, '成交日区间与月份不符')
    bad(r => { delete r[1].net }, '缺 net')
    bad(r => { delete r[1].sleeve }, '缺 net')
    bad(r => { (r[1].net as Obj).R2 = null }, '缺策略')
    bad(r => { (r[1].net as Obj).B = '0.01' }, '缺策略')
    bad(r => { (r[1].net as Obj).R2 = Number.NaN }, '缺策略')
    bad(r => { (r[1].net as Obj).R2 = -1 }, '不大于 -100%')
    bad(r => { (r[1].net as Obj).R2 = -0.0046 }, '不能互相核对')
    bad(r => { (r[1].net as Obj).B = 0 }, '基准 B')
    bad(r => { (r[0].turnover as Obj).R2 = 0.2 }, '不能互相核对')
    bad(r => { (r[0].turnover as Obj).R2 = 0.01; (r[0].net as Obj).R2 = 0.0185 - 0.000005 }, '换手应为 0')
    bad(r => { delete (r[1].weights as Obj).R2 }, '缺 R2 的权重')
    bad(r => { ((r[1].weights as Obj).R2 as Obj).eq = null }, '缺数')
    bad(r => { (r[1].sleeve as Obj).mf = undefined }, '缺数')
    bad(r => { r[1] = null as unknown as Obj }, '不是对象')
    bad(r => { r[1].t = '2027-13' }, '收益月非法')
  })

  it('L-141 基准与持有 SPY 不符时报错', () => {
    const rows = clone(k2Months())
    ;(rows[0].net as Obj).H = 0.02
    expectFailed(allocations('l077k2', k2(rows), '2027-02-10'), 'invalid', '持有 SPY')
  })

  it('失败结果不含分号，正文都是中文说明', () => {
    const all = [
      allocations('refill', refill(), '2027-02-10'),
      allocations('refill', refill([]), '2027-02-10'),
      allocations('threeMarket', three(), '2027-02-10'),
      allocations('refill', null, '2027-02-10'),
      allocations('nope', null, '2027-02-10'),
      allocations('turbMf', turb(), '2027-01-10'),
      allocations('l077k2', k2(), '2027-02-10'),
    ]
    for (const f of all) {
      for (const s of [f.basis, f.benchmark, f.note, f.error ?? '']) expect(s).not.toMatch(/[;；]/)
      if (f.mode === 'ready') expect(f.points.length).toBeGreaterThanOrEqual(2)
      else expect(f.points).toEqual([])
    }
  })
})

describe('allocations 读真实账本', () => {
  const read = (p: string): unknown => JSON.parse(readFileSync(new URL(`../../../public/data/${p}`, import.meta.url), 'utf8'))
  // 真实账本会随时间增加样本，所以只断言不随时间变化的不变量
  it.each([
    ['refill', 'refill-shadow/l086.json'],
    ['turbMf', 'turbulence-mf-forward/l138.json'],
    ['l077k2', 'l077k2-forward/l141.json'],
    ['threeMarket', 'three-market-votes.json'],
  ])('%s 不抛错、不为 invalid、点列满足契约', (key, path) => {
    // 真实账本的 generatedAt 为 UTC 时间，按运行当日检查，固定日期只用于上面的合成样本。
    const f = allocations(key, read(path), new Date().toISOString().slice(0, 10))
    expect(f.mode).not.toBe('invalid')
    expect(f.cadence).toBe('monthly')
    if (f.mode === 'ready') {
      expect(f.points.length).toBeGreaterThanOrEqual(2)
      expect(f.error).toBeUndefined()
    } else {
      expect(f.points).toEqual([])
      expect(f.error).toBeTruthy()
    }
    if (key === 'threeMarket') expect(f.mode).toBe('restricted')
  })
})
