import { describe, expect, it } from 'vitest'
import { three } from './three'

const NOW = '2027-03-05'
const W = { us: 0.43, a: 0.18, h: 0.105, cash: 0.285 }
// 手算（独立 python 实现）：2027-01、2027-02 资产月收益；候选两月权重不变，固定组合 43/36/21
const R1 = { us: 0.01916666666666667, a: 0.009833333333333333, h: 0.0395, cash: 0.002 }
const R2 = { us: -0.0008333333333333334, a: -0.00016666666666666666, h: -0.0005, cash: 0.002 }
const IN1 = { sp: [100, 102], usd: [7, 7], hkd: [7.8, 7.8], h300: [1000, 1010], hsi: [20000, 20400], c2800: 25, div: 0.5, ir: 2.4 }
const IN2 = { sp: [102, 102], usd: [7, 7], hkd: [7.8, 7.8], h300: [1010, 1010], hsi: [20400, 20400], c2800: 25.5, div: 0, ir: 2.4 }

function file() {
  return {
    ledger: 'L-117', since: '2026-12', firstReturn: '2027-01', base: '2026-12', fixed: [43, 36, 21], kappa: 0.0015,
    fees: { us: 0.01, a: 0.002, h: 0.006 },
    months: [
      { t: '2027-01', w: W, r: R1, in: IN1, net: { s: 0.014729166666666672, b: 0.020076666666666673 } },
      { t: '2027-02', w: W, r: R2, in: IN2, net: { s: 0.00012119856146618199, b: -0.0005353291963893783 } },
    ],
  }
}
const clone = () => JSON.parse(JSON.stringify(file()))

describe('three 正常与手算', () => {
  it('两个月：起点双 1，净值逐月复利，日期为日历月末', () => {
    const f = three(file(), NOW)
    expect(f.mode).toBe('ready')
    expect(f.cadence).toBe('monthly')
    expect(f.points.map(p => p.date)).toEqual(['2026-12-31', '2027-01-31', '2027-02-28'])
    expect(f.points[0]).toMatchObject({ nav: 1, benchmark: 1 })
    expect(f.points[1].nav).toBeCloseTo(1.014729166666667, 12)
    expect(f.points[1].benchmark).toBeCloseTo(1.020076666666667, 12)
    expect(f.points[2].nav).toBeCloseTo(1.014729166666667 * 1.000121198561466, 12)
    expect(f.points[2].benchmark).toBeCloseTo(1.020076666666667 * (1 - 0.0005353291963893783), 12)
  })
  it('第二月候选转为满仓时调仓成本按非现金权重变动计入', () => {
    const raw = clone()
    raw.months[1].w = { us: 0.43, a: 0.36, h: 0.21, cash: 0 }
    raw.months[1].net.s = -0.0009511118867240164
    const f = three(raw, NOW)
    expect(f.mode).toBe('ready')
    expect(f.points[2].nav / f.points[1].nav - 1).toBeCloseTo(-0.0009511118867240164, 12)
  })
  it('第一个月没有调仓成本', () => {
    const raw = clone()
    raw.months = raw.months.slice(0, 1)
    const f = three(raw, NOW)
    expect(f.points).toHaveLength(2)
    expect(f.points[1].nav - 1).toBeCloseTo(0.014729166666666672, 12)
  })
})

describe('three 缺失与等待', () => {
  it('空文件在前三个月正常 waiting', () => {
    const raw = { ...clone(), months: [] }
    for (const day of ['2026-12-18', '2027-01-15', '2027-04-30']) {
      const f = three(raw, day)
      expect(f.mode).toBe('waiting')
      expect(f.waiting).toBe(true)
      expect(f.points).toEqual([])
    }
  })
  it('首个收益月结束超过三个月仍为空判 invalid', () => {
    expect(three({ ...clone(), months: [] }, '2027-05-01').mode).toBe('invalid')
  })
  it('缺月、错序、缺原始点位均 invalid', () => {
    const skip = clone(); skip.months[1].t = '2027-03'
    expect(three(skip, '2027-05-01').error).toMatch(/缺行或错序/)
    const noIn = clone(); delete noIn.months[0].in.hsi
    expect(three(noIn, NOW).mode).toBe('invalid')
    const noIr = clone(); noIr.months[0].in.ir = null
    expect(three(noIr, NOW).mode).toBe('invalid')
    const noNet = clone(); delete noNet.months[0].net
    expect(three(noNet, NOW).mode).toBe('invalid')
  })
})

describe('three 未来与错配', () => {
  it('含尚未结束的月份 invalid', () => {
    expect(three(file(), '2027-02-28').error).toMatch(/未结束或未来/)
    expect(three(file(), '2027-02-10').mode).toBe('invalid')
  })
  it('日期参数非法 invalid', () => {
    expect(three(file(), '2027-02-30').mode).toBe('invalid')
  })
  it('身份、起点、配比、费率错配', () => {
    for (const mutate of [
      (x: any) => { x.ledger = 'L-106' }, (x: any) => { x.since = '2027-01' }, (x: any) => { x.fixed = [40, 40, 20] },
      (x: any) => { x.kappa = 0.003 }, (x: any) => { x.fees.h = 0 }, (x: any) => { x.firstReturn = '2027-02' },
    ]) {
      const raw = clone(); mutate(raw)
      expect(three(raw, NOW).mode).toBe('invalid')
    }
  })
  it('权重越界、和不为 1、美股不是 43% 判 invalid', () => {
    for (const w of [{ us: 0.43, a: 0.4, h: 0.105, cash: 0.065 }, { ...W, cash: 0.2 }, { us: 0.5, a: 0.18, h: 0.105, cash: 0.215 }]) {
      const raw = clone(); raw.months[0].w = w
      expect(three(raw, NOW).mode).toBe('invalid')
    }
  })
  it('资产收益、净收益与原始点位重算不符，或月间点位不连续 invalid', () => {
    const r = clone(); r.months[0].r.h += 0.001
    expect(three(r, NOW).error).toMatch(/重算不符/)
    const n = clone(); n.months[1].net.s += 0.001
    expect(three(n, NOW).error).toMatch(/不能互相核对/)
    const c = clone(); c.months[1].in.sp = [101, 101]
    expect(three(c, NOW).error).toMatch(/不连续/)
  })
  it('不是对象或缺 months', () => {
    expect(three(null, NOW).mode).toBe('invalid')
    const raw = clone(); delete raw.months
    expect(three(raw, NOW).mode).toBe('invalid')
  })
})

describe('three 真实文件', () => {
  it('当前落盘文件结构合法：空时 waiting，有月份时 ready', async () => {
    const real = (await import('../../../data-raw/strategy-health/three.json')).default
    const f = three(real, '2026-12-18')
    expect(['waiting', 'ready']).toContain(f.mode)
    expect(f.error ?? '').not.toMatch(/身份|错期/)
  })
})
