import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
// @ts-expect-error 生成脚本是 mjs，没有类型声明
import * as defensiveLib from '../../../scripts/lib/defensive-tilt-shadow.mjs'
// @ts-expect-error 同上
import * as sectorLib from '../../../scripts/lib/sector-rotation-shadow.mjs'
// @ts-expect-error 同上
import * as styleLib from '../../../scripts/lib/style-rotation-shadow.mjs'
import { rotations } from './rotations'

type Obj = Record<string, any>

const near = (a: number, b: number, digits = 9) => expect(a).toBeCloseTo(b, digits)
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T

// ---------- 自造夹具：数值全部手算，与生成脚本无关 ----------

const SECTORS = ['XLB', 'XLE', 'XLF', 'XLI', 'XLK', 'XLP', 'XLU', 'XLV', 'XLY']
const LEGS = ['V+', 'V-', 'M+', 'P+', 'S+', 'MKT']

function defensiveFile(): Obj {
  return {
    rule: '股票部分 70% SPY + 30% 防守腿。S2：防守腿 = USMV',
    since: '2026-12',
    summary: { through: '2027-01' },
    rows: [
      { month: '2026-12', etf: { SPY: 0.02, USMV: 0.01 }, S2: 0.017, frozenAt: '2027-01-05' },
      { month: '2027-01', etf: { SPY: -0.01, USMV: 0 }, S2: -0.007, frozenAt: '2027-02-04' },
    ],
  }
}

// 板块：12 月入选 XLB、XLE、XLK，1 月入选 XLB、XLK、XLY
const SECTOR_DEC = { XLB: 0.03, XLE: -0.03, XLF: 0.01, XLI: 0.02, XLK: 0.06, XLP: 0, XLU: -0.01, XLV: 0.01, XLY: 0.02 }
const SECTOR_JAN = { XLB: 0.01, XLE: 0.02, XLF: -0.02, XLI: 0, XLK: -0.03, XLP: 0.01, XLU: 0.04, XLV: 0, XLY: 0.02 }

function sectorFile(): Obj {
  return {
    rule: '每月初在 9 只板块 SPDR（XLB、XLE）里等权持有动量最强的 3 只',
    since: '2026-12',
    summary: { through: '2027-01' },
    rows: [
      {
        month: '2026-12',
        picks: { S1: ['XLB', 'XLE', 'XLK'], S2: ['XLB', 'XLE', 'XLK'] },
        ret: { S1: 0.02, S2: 0.02, EW9: 0.01222222, SPY: 0.015 },
        etf: { ...SECTOR_DEC, SPY: 0.015 },
        frozenAt: '2027-01-05',
      },
      {
        month: '2027-01',
        picks: { S1: ['XLB', 'XLK', 'XLY'], S2: ['XLB', 'XLK', 'XLY'] },
        ret: { S1: 0, S2: 0, EW9: 0.00555556, SPY: 0.01 },
        etf: { ...SECTOR_JAN, SPY: 0.01 },
        frozenAt: '2027-02-04',
      },
    ],
  }
}

// 风格：美国组。12 月权重 V+ 0.4、M+ 0.2、MKT 0.4，其余 0
const STYLE_DEC = { 'V+': 0.05, 'V-': 0.01, 'M+': 0.03, 'P+': 0.02, 'S+': 0.04, MKT: 0 }
const STYLE_JAN = { 'V+': -0.02, 'V-': 0.01, 'M+': 0.02, 'P+': 0, 'S+': -0.04, MKT: 0.01 }

function styleFile(): Obj {
  const group = (etf: Obj, w: Obj, r2: number, ew: number) => ({
    us: { reading: { r2: w }, etf, ret: { R2: r2, EW6: ew } },
    intl: { reading: { r2: w }, etf, ret: { R2: 9, EW6: 9 } },
  })
  return {
    since: '2026-12',
    groups: { us: { legs: { 'V+': 'IVE', MKT: 'IVV' } }, intl: { legs: { 'V+': 'EFV', MKT: 'EFA' } } },
    summary: { through: '2027-01' },
    rows: [
      {
        month: '2026-12',
        groups: group(STYLE_DEC, { 'V+': 0.4, 'V-': 0, 'M+': 0.2, 'P+': 0, 'S+': 0, MKT: 0.4 }, 0.026, 0.025),
        frozenAt: '2027-01-05',
      },
      {
        month: '2027-01',
        groups: group(STYLE_JAN, { 'V+': 0.2, 'V-': 0, 'M+': 0.2, 'P+': 0.2, 'S+': 0.2, MKT: 0.2 }, -0.006, -0.02 / 6),
        frozenAt: '2027-02-04',
      },
    ],
  }
}

const TODAY = '2027-02-10'

describe('rotations 防守倾斜手算', () => {
  it('两个冻结月：复利、换手成本、月末标签与基点', () => {
    const f = rotations('defensive', defensiveFile(), TODAY)
    expect(f.mode).toBe('ready')
    expect(f.error).toBeUndefined()
    expect(f.cadence).toBe('monthly')
    expect(f.points.map(p => p.date)).toEqual(['2026-11-30', '2026-12-31', '2027-01-31'])
    expect(f.points[0]).toEqual({ date: '2026-11-30', nav: 1, benchmark: 1 })
    // 12 月：首月建仓免成本。策略 1.017，对照 SPY 1.02
    near(f.points[1].nav, 1.017)
    near(f.points[1].benchmark, 1.02)
    // 12 月末漂移后 SPY 权重 0.7 × 1.02 / 1.017 = 0.7020649，换手 2 × 0.0020649 = 0.0041298，成本 0.0005 × 0.0041298 = 2.0649e-6
    // 1 月：1.017 × (1 − 0.007) × (1 − 2.0649e-6) = 1.009881 × (1 − 2.0649e-6) = 1.0098789
    near(f.points[2].nav, 1.0098789, 6)
    // 对照 1.02 × 0.99，持有单只不产生换手
    near(f.points[2].benchmark, 1.0098, 9)
    expect(f.basis).not.toMatch(/[；;]/)
    expect(f.benchmark).toBe('持有 SPY')
    expect(f.note).not.toMatch(/[；;]/)
  })

  it('不读 current、upcoming 与研究回测字段', () => {
    const file = defensiveFile()
    file.current = { month: '2027-02', S2: 9, etf: { SPY: 9, USMV: 9 } }
    file.upcoming = { month: '2027-03' }
    file.research = { S2: 9 }
    const f = rotations('defensive', file, TODAY)
    expect(f.mode).toBe('ready')
    near(f.points[2].benchmark, 1.0098, 9)
  })
})

describe('rotations 板块手算', () => {
  it('入选组合收益、等权对照与换手成本', () => {
    const f = rotations('sector', sectorFile(), TODAY)
    expect(f.error).toBeUndefined()
    expect(f.mode).toBe('ready')
    // 12 月 S1 = (0.03 − 0.03 + 0.06) / 3 = 0.02，EW9 = 0.11 / 9 = 0.0122222
    near(f.points[1].nav, 1.02)
    near(f.points[1].benchmark, 1 + 0.11 / 9, 7)
    // 1 月组合收益 (0.01 − 0.03 + 0.02) / 3 = 0
    // 12 月末漂移：XLB 1.03/3、XLE 0.97/3、XLK 1.06/3，合计 3.06/3 = 1.02
    // 权重 XLB 0.3366013、XLE 0.3169935、XLK 0.3464052；新名单 XLB、XLK、XLY 各 1/3
    // 换手 |1/3−0.3366013| + |1/3−0.3464052| + |1/3−0| + |0−0.3169935| = 0.0032680 + 0.0130719 + 0.3333333 + 0.3169935 = 0.6666667
    // 成本 0.0005 × 0.6666667 = 0.00033333，净值 1.02 × 1 × (1 − 0.00033333) = 1.0196600
    near(f.points[2].nav, 1.02 * (1 - 0.0005 * (2 / 3)), 6)
    // 等权对照：漂移后权重 (1+r)/(1.0122222) / 9，换手逐只求和约 0.0178
    const ewDriftGross = 1 + 0.11 / 9
    let turn = 0
    for (const s of SECTORS) turn += Math.abs(1 / 9 - ((1 + SECTOR_DEC[s as keyof typeof SECTOR_DEC]) / ewDriftGross) / 9)
    near(turn, 0.0178, 3) // 手算量级校验：0.162222 / 1.012222 / 9
    near(f.points[2].benchmark, ewDriftGross * (1 + 0.05 / 9) * (1 - 0.0005 * turn), 7)
  })

  it('入选名单与逐只收益对不上就判坏', () => {
    const file = sectorFile()
    file.rows[0].picks.S1 = ['XLB', 'XLE', 'XLY']
    const f = rotations('sector', file, TODAY)
    expect(f.mode).toBe('invalid')
    expect(f.error).toContain('S1 与逐腿收益不符')
    expect(f.points).toEqual([])
  })
})

describe('rotations 风格手算', () => {
  it('R2 权重、首月建仓成本、第二月换手与对照等权', () => {
    const f = rotations('style', styleFile(), TODAY)
    expect(f.error).toBeUndefined()
    expect(f.mode).toBe('ready')
    // 12 月 R2 = 0.4×0.05 + 0.2×0.03 + 0.4×0 = 0.026，EW6 = 0.15 / 6 = 0.025，首月从现金建仓换手 1，成本 0.001
    near(f.points[1].nav, 1.026 * 0.999)
    near(f.points[1].benchmark, 1.025 * 0.999)
    // 12 月末漂移：g = 0.026，V+ 0.4×1.05/1.026 = 0.4093567，M+ 0.2×1.03/1.026 = 0.2007797，MKT 0.4/1.026 = 0.3898635
    // 1 月目标各 0.2（V- 为 0）：V+ 0.2093567，M+ 0.0007797，P+ 0.2，S+ 0.2，MKT 0.1898635，换手合计 0.8000
    near(0.2093567 + 0.0007797 + 0.2 + 0.2 + 0.1898635, 0.8000, 3)
    const turn = 0.2093567 + 0.0007797 + 0.2 + 0.2 + 0.1898635
    // 1 月 R2 = 0.2 × (−0.02 + 0.02 + 0 − 0.04 + 0.01) = −0.006
    near(f.points[2].nav, 1.026 * 0.999 * (1 - 0.006) * (1 - 0.001 * turn), 6)
    // 对照 EW6：漂移后 (1+r)/1.025/6，逐腿 |1/6 − …| 求和，1 月 EW6 = −0.02/6
    let tb = 0
    for (const l of LEGS) tb += Math.abs(1 / 6 - (1 + STYLE_DEC[l as keyof typeof STYLE_DEC]) / 1.025 / 6)
    near(f.points[2].benchmark, 1.025 * 0.999 * (1 - 0.02 / 6) * (1 - 0.001 * tb), 8)
  })

  it('记录收益与权重重算不符就判坏', () => {
    const file = styleFile()
    file.rows[1].groups.us.ret.R2 = -0.002
    const f = rotations('style', file, TODAY)
    expect(f.mode).toBe('invalid')
    expect(f.error).toContain('R2 与逐腿收益不符')
  })
})

// ---------- 次要对照（L-107）：板块对 SPY，风格另三条 ----------

/** 风格满字段夹具：美国组补 STATIC，国际组给可核对的 R2、EW6、STATIC。 */
const INTL_DEC = { 'V+': 0.02, 'V-': 0.01, 'M+': 0.04, 'P+': 0, 'S+': 0.03, MKT: 0.01 }
const INTL_JAN = { 'V+': 0.01, 'V-': 0, 'M+': 0.02, 'P+': 0.01, 'S+': -0.01, MKT: 0.02 }
const INTL_W_DEC = { 'V+': 0.5, 'V-': 0, 'M+': 0.5, 'P+': 0, 'S+': 0, MKT: 0 }
const INTL_W_JAN = { 'V+': 0.2, 'V-': 0, 'M+': 0.2, 'P+': 0.2, 'S+': 0.2, MKT: 0.2 }

function styleFull(): Obj {
  const f = styleFile()
  f.rows[0].groups.us.ret.STATIC = 0.035 // (0.05 + 0.03 + 0.02 + 0.04) / 4
  f.rows[1].groups.us.ret.STATIC = -0.01 // (−0.02 + 0.02 + 0 − 0.04) / 4
  f.rows[0].groups.intl = {
    reading: { r2: INTL_W_DEC },
    etf: INTL_DEC,
    ret: { R2: 0.03, EW6: 0.11 / 6, STATIC: 0.0225 },
  }
  f.rows[1].groups.intl = {
    reading: { r2: INTL_W_JAN },
    etf: INTL_JAN,
    ret: { R2: 0.01, EW6: 0.05 / 6, STATIC: 0.0075 },
  }
  return f
}

const choice = (f: ReturnType<typeof rotations>, label: string) => f.choices?.find(c => c.label === label)

describe('rotations 次要对照', () => {
  it('板块对 SPY：策略腿同主路径，对照取 SPY 月收益、无换手', () => {
    const f = rotations('sector', sectorFile(), TODAY)
    expect(f.mode).toBe('ready')
    const c = choice(f, '板块写法一对 SPY')!
    expect(c).toBeTruthy()
    expect(c.benchmark).toBe('持有 SPY')
    expect(c.points.map(p => p.date)).toEqual(f.points.map(p => p.date))
    expect(c.points[0]).toEqual({ date: '2026-11-30', nav: 1, benchmark: 1 })
    // 策略与主路径逐点相同
    c.points.forEach((p, i) => near(p.nav, f.points[i].nav, 12))
    // SPY 12 月 1.5%，1 月 1.0%，单只持有不产生换手
    near(c.points[1].benchmark, 1.015)
    near(c.points[2].benchmark, 1.015 * 1.01)
    // 主路径对照不被次要对照改动
    near(f.points[1].benchmark, 1 + 0.11 / 9, 7)
  })

  it('风格三条：美国对 STATIC、国际对 EW6、国际对 STATIC 手算', () => {
    const f = rotations('style', styleFull(), TODAY)
    expect(f.mode).toBe('ready')
    expect(f.choices?.map(c => c.label)).toEqual(['美国组 R2 对 STATIC', '国际组 R2 对 EW6', '国际组 R2 对 STATIC'])
    expect(f.note).not.toMatch(/[；;]/)
    // 美国 R2 策略与主路径相同
    const us = choice(f, '美国组 R2 对 STATIC')!
    us.points.forEach((p, i) => near(p.nav, f.points[i].nav, 12))
    // 美国 STATIC：12 月 0.035，首月建仓换手 1，成本 0.001。漂移 0.25 × (1 + r) / 1.035
    near(us.points[1].benchmark, 1.035 * 0.999)
    const dUs = [0.05, 0.03, 0.02, 0.04].map(r => (0.25 * (1 + r)) / 1.035)
    const tUs = dUs.reduce((t, w) => t + Math.abs(0.25 - w), 0)
    near(tUs, 0.0096618, 6)
    near(us.points[2].benchmark, 1.035 * 0.999 * (1 - 0.01) * (1 - 0.001 * tUs), 8)
    // 国际 R2 对 EW6：策略 12 月 0.03，1 月换手 |0.2 − 0.5×1.02/1.03| + |0.2 − 0.5×1.04/1.03| + 0.6 = 1.2
    const ew = choice(f, '国际组 R2 对 EW6')!
    near(ew.points[1].nav, 1.03 * 0.999)
    near(ew.points[1].benchmark, (1 + 0.11 / 6) * 0.999)
    const tS = Math.abs(0.2 - (0.5 * 1.02) / 1.03) + Math.abs(0.2 - (0.5 * 1.04) / 1.03) + 0.6
    near(tS, 1.2, 9)
    near(ew.points[2].nav, 1.03 * 0.999 * 1.01 * (1 - 0.001 * tS), 8)
    const dEw = Object.values(INTL_DEC).map(r => (1 + r) / (1 + 0.11 / 6) / 6)
    const tEw = dEw.reduce((t, w) => t + Math.abs(1 / 6 - w), 0)
    near(ew.points[2].benchmark, (1 + 0.11 / 6) * 0.999 * (1 + 0.05 / 6) * (1 - 0.001 * tEw), 8)
    // 国际 R2 对 STATIC：12 月 0.0225，1 月 0.0075
    const st = choice(f, '国际组 R2 对 STATIC')!
    near(st.points[1].benchmark, 1.0225 * 0.999)
    const dSt = [0.02, 0.04, 0, 0.03].map(r => (0.25 * (1 + r)) / 1.0225)
    const tSt = dSt.reduce((t, w) => t + Math.abs(0.25 - w), 0)
    near(tSt, 0.012225, 6)
    near(st.points[2].benchmark, 1.0225 * 0.999 * 1.0075 * (1 - 0.001 * tSt), 8)
    st.points.forEach((p, i) => near(p.nav, ew.points[i].nav, 12))
  })

  it('缺项：缺 SPY、缺 STATIC、缺国际组时只丢对应选项，主对照仍有效并写进说明', () => {
    const sec = sectorFile()
    delete sec.rows[1].etf.SPY
    const a = rotations('sector', sec, TODAY)
    expect(a.mode).toBe('ready')
    expect(a.points).toHaveLength(3)
    expect(a.choices).toBeUndefined()
    expect(a.note).toContain('板块写法一对 SPY')
    expect(a.note).toContain('主对照不受影响')
    expect(a.note).not.toMatch(/[；;]/)

    const st = styleFull()
    delete st.rows[1].groups.us.ret.STATIC
    delete st.rows[1].groups.intl
    const b = rotations('style', st, TODAY)
    expect(b.mode).toBe('ready')
    expect(b.points).toHaveLength(3)
    expect(b.choices).toBeUndefined()
    expect(b.note).toContain('美国组 R2 对 STATIC')
    expect(b.note).toContain('国际组 R2 对 EW6')
    // 原夹具没有 STATIC 与可核对的国际组：同样只剩主路径
    const c = rotations('style', styleFile(), TODAY)
    expect(c.mode).toBe('ready')
    expect(c.choices).toBeUndefined()
  })

  it('错配：记录值与逐腿重算不符、SPY 与 ret.SPY 不一致都只丢该选项', () => {
    const st = styleFull()
    st.rows[0].groups.intl.ret.STATIC = 0.03
    const a = rotations('style', st, TODAY)
    expect(a.mode).toBe('ready')
    expect(a.choices?.map(c => c.label)).toEqual(['美国组 R2 对 STATIC', '国际组 R2 对 EW6'])
    expect(a.note).toContain('国际组 R2 对 STATIC')
    expect(a.note).toContain('STATIC 与逐腿收益不符')

    const sec = sectorFile()
    sec.rows[0].ret.SPY = 0.02
    const b = rotations('sector', sec, TODAY)
    expect(b.mode).toBe('ready')
    expect(b.choices).toBeUndefined()
    expect(b.note).toContain('SPY 与逐腿收益不符')

    // 国际组权重合计不是 1：丢国际两条，美国 STATIC 保留
    const w = styleFull()
    w.rows[1].groups.intl.reading.r2['V+'] = 0.5
    const c = rotations('style', w, TODAY)
    expect(c.choices?.map(x => x.label)).toEqual(['美国组 R2 对 STATIC'])
  })

  it('未来与未冻结：主路径坏则整体 invalid 且没有选项，不读 current 入账', () => {
    const fut = styleFull()
    fut.rows[1].frozenAt = '2027-03-01'
    const a = rotations('style', fut, TODAY)
    expect(a.mode).toBe('invalid')
    expect(a.points).toEqual([])
    expect(a.choices).toBeUndefined()

    const cur = styleFull()
    cur.current = { month: '2027-02', groups: { intl: { ret: { R2: 9, EW6: 0, STATIC: 0 }, etf: INTL_DEC, reading: { r2: INTL_W_DEC } } } }
    cur.radar = { month: '2027-02' }
    const ref = rotations('style', styleFull(), TODAY)
    const b = rotations('style', cur, TODAY)
    expect(b.mode).toBe('ready')
    expect(b.points).toEqual(ref.points)
    expect(b.choices).toEqual(ref.choices)
    expect(b.points).toHaveLength(3)

    // 国际组某月缺失冻结行字段时不会用后面月份补：选项整条丢弃，而不是错位
    const gap = styleFull()
    delete gap.rows[0].groups.intl.etf
    const c = rotations('style', gap, TODAY)
    expect(c.choices?.map(x => x.label)).toEqual(['美国组 R2 对 STATIC'])
  })

  it('等待与防守：没有冻结月或防守来源没有选项', () => {
    const empty = sectorFile()
    empty.rows = []
    empty.summary = { through: null }
    const a = rotations('sector', empty, TODAY)
    expect(a.mode).not.toBe('ready')
    expect(a.choices).toBeUndefined()
    expect(rotations('defensive', defensiveFile(), TODAY).choices).toBeUndefined()
  })
})

// ---------- 状态与坏数据 ----------

describe('rotations 状态', () => {
  it('没有冻结行：waiting 且 points 为空，不填零', () => {
    for (const [key, file] of [
      ['defensive', defensiveFile()],
      ['sector', sectorFile()],
      ['style', styleFile()],
    ] as const) {
      const f = clone(file)
      f.rows = []
      f.summary = { through: null }
      const out = rotations(key, f, '2026-12-17')
      expect(out.mode).toBe('waiting')
      expect(out.waiting).toBe(true)
      expect(out.points).toEqual([])
      expect(out.error).toMatch(/[一-龥]/)
      expect(out.error).not.toMatch(/[；;]/)
    }
  })

  it('首月刚结束但还没冻结：仍是 waiting', () => {
    const f = defensiveFile()
    f.rows = []
    f.summary = { through: null }
    expect(rotations('defensive', f, '2027-01-03').mode).toBe('waiting')
  })

  it('已冻结的最后月之后再有未冻结月：路径停在最后冻结月，不报错', () => {
    const f = defensiveFile()
    f.rows = [f.rows[0]]
    f.summary = { through: '2026-12' }
    const out = rotations('defensive', f, '2027-02-10')
    expect(out.mode).toBe('ready')
    expect(out.points).toHaveLength(2)
  })

  it('一个冻结月就有 2 个点', () => {
    const f = sectorFile()
    f.rows = [f.rows[0]]
    f.summary = { through: '2026-12' }
    const out = rotations('sector', f, '2027-01-20')
    expect(out.mode).toBe('ready')
    expect(out.points.map(p => p.date)).toEqual(['2026-11-30', '2026-12-31'])
  })

  it('不支持的来源：restricted', () => {
    const f = rotations('cbond', {}, TODAY)
    expect(f.mode).toBe('restricted')
    expect(f.points).toEqual([])
    expect(f.error).toContain('cbond')
    expect(rotations('toString', {}, TODAY).mode).toBe('restricted')
  })
})

describe('rotations 坏数据与防未来', () => {
  const bad = (key: string, file: unknown, today = TODAY) => rotations(key, file, today)
  const expectInvalid = (f: ReturnType<typeof rotations>, text: string) => {
    expect(f.mode).toBe('invalid')
    expect(f.points).toEqual([])
    expect(f.error).toContain(text)
    expect(f.error).not.toMatch(/[；;]/)
  }

  it('today 非法、数据不是对象、身份不符、起点错期', () => {
    expectInvalid(bad('defensive', defensiveFile(), '2027-02-30'), 'today 非法')
    expectInvalid(bad('defensive', null), '不是对象')
    expectInvalid(bad('defensive', [1, 2]), '不是对象')
    expectInvalid(bad('defensive', sectorFile()), '身份不符')
    expectInvalid(bad('sector', defensiveFile()), '身份不符')
    expectInvalid(bad('style', sectorFile()), '身份不符')
    const f = defensiveFile()
    f.since = '2027-01'
    expectInvalid(bad('defensive', f), '起点错期')
  })

  it('缺 rows、行不是对象、缺行、乱序、重复月份', () => {
    const f = defensiveFile()
    delete f.rows
    expectInvalid(bad('defensive', f), '缺 rows')
    const g = defensiveFile()
    g.rows[1] = 3
    expectInvalid(bad('defensive', g), '不是对象')
    const h = defensiveFile()
    h.rows.shift()
    expectInvalid(bad('defensive', h), '缺行或乱序')
    const i = defensiveFile()
    i.rows[1].month = '2026-12'
    expectInvalid(bad('defensive', i), '缺行或乱序')
    const j = defensiveFile()
    j.rows[1].month = '2027-13'
    expectInvalid(bad('defensive', j), '月份非法')
  })

  it('防未来：当月、未来月、冻结日在未来、asOf 在未来', () => {
    const cur = defensiveFile()
    cur.rows[1].month = '2027-01'
    expectInvalid(bad('defensive', cur, '2027-01-31'), '尚未结束')
    expectInvalid(bad('defensive', defensiveFile(), '2026-12-31'), '尚未结束')
    const fz = defensiveFile()
    fz.rows[1].frozenAt = '2027-02-11'
    expectInvalid(bad('defensive', fz), '晚于今天')
    const asOf = defensiveFile()
    asOf.asOf = '2027-03-01'
    expectInvalid(bad('defensive', asOf), 'asOf')
  })

  it('冻结日缺失、不晚于月末、是预估行', () => {
    const a = defensiveFile()
    delete a.rows[0].frozenAt
    expectInvalid(bad('defensive', a), 'frozenAt')
    const b = defensiveFile()
    b.rows[0].frozenAt = '2026-12-31'
    expectInvalid(bad('defensive', b), '不晚于月末')
    const c = defensiveFile()
    c.rows[0].estimate = true
    expectInvalid(bad('defensive', c), '预估')
  })

  it('收益缺数、非数、跌破 -100%、与重算不符', () => {
    const a = defensiveFile()
    a.rows[0].etf.USMV = null
    expectInvalid(bad('defensive', a), '缺 USMV')
    const b = defensiveFile()
    b.rows[0].etf.SPY = '0.02'
    expectInvalid(bad('defensive', b), '缺 SPY')
    const c = defensiveFile()
    c.rows[0].etf.SPY = -1.2
    expectInvalid(bad('defensive', c), '不合理')
    const d = defensiveFile()
    d.rows[0].S2 = 0.5
    expectInvalid(bad('defensive', d), '与逐腿收益不符')
    const e = defensiveFile()
    e.rows[0].S2 = null
    expectInvalid(bad('defensive', e), '缺 S2')
  })

  it('板块名单重复或不在 9 只内、风格权重合计不是 1', () => {
    const a = sectorFile()
    a.rows[0].picks.S1 = ['XLB', 'XLB', 'XLK']
    expectInvalid(bad('sector', a), '3 只不同的板块')
    const b = sectorFile()
    b.rows[0].picks.S1 = ['XLB', 'XLE', 'SPY']
    expectInvalid(bad('sector', b), '3 只不同的板块')
    const c = styleFile()
    c.rows[0].groups.us.reading.r2.MKT = 0.5
    expectInvalid(bad('style', c), '合计')
    const d = styleFile()
    delete d.rows[0].groups.us
    expectInvalid(bad('style', d), '缺美国组')
  })

  it('summary.through 与最后冻结月不一致：疑似截断', () => {
    const f = defensiveFile()
    f.summary.through = '2027-02'
    expectInvalid(bad('defensive', f), '疑似截断')
    const g = defensiveFile()
    g.summary.through = null
    expect(bad('defensive', g).mode).toBe('ready')
  })

  it('已结束超过 3 个月仍没冻结：漏写，不静默', () => {
    const f = defensiveFile()
    f.rows = []
    f.summary = { through: null }
    // 2026-12 在 2027-03 起算超过 3 个月
    expect(bad('defensive', f, '2027-02-28').mode).toBe('waiting')
    expectInvalid(bad('defensive', f, '2027-03-01'), '疑似漏写')
    const g = defensiveFile()
    expectInvalid(bad('defensive', g, '2027-05-10'), '2027-02')
  })
})

// ---------- 对照实际生成代码：用 scripts/lib 的 buildShadow 在自造行情上生成，再读回 ----------

function syntheticPrices(symbols: string[]): Record<string, [string, number][]> {
  const out: Record<string, [string, number][]> = {}
  symbols.forEach((s, si) => {
    const rows: [string, number][] = []
    let px = 100
    for (let k = 0; k <= 19; k++) {
      const m = monthOf(k)
      const r = (((si * 7 + k * 3) % 11) - 5) / 200
      px *= 1 + r
      rows.push([`${m}-15`, px * 0.99])
      rows.push([`${m}-${lastDay(m)}`, px])
    }
    out[s] = rows
  })
  return out
}
function monthOf(k: number): string {
  // k = 0 对应 2025-10
  const i = 2025 * 12 + 9 + k
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`
}
function lastDay(m: string): string {
  const [y, mo] = m.split('-').map(Number)
  return String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, '0')
}

describe('rotations 对照实际生成代码', () => {
  const today = '2027-04-10'
  const gen = '2027-04-10T00:00:00Z'

  it('防守：生成脚本冻结的行读回后与逐腿收益一致', () => {
    const prices = syntheticPrices(defensiveLib.SYMBOLS)
    const shadow = defensiveLib.buildShadow({ previous: null, prices, industry: new Map(), today, generatedAt: gen })
    // 研究口径篮子缺失，只有逾期月份带缺项冻结，其余等待
    const f = rotations('defensive', shadow, today)
    expect(f.mode).toBe('ready')
    expect(f.points).toHaveLength(shadow.rows.length + 1)
    expect(shadow.rows.length).toBeGreaterThanOrEqual(1)
    shadow.rows.forEach((row: Obj, i: number) => {
      const bench = f.points[i + 1].benchmark / f.points[i].benchmark
      near(bench, 1 + row.etf.SPY, 9)
      const strat = f.points[i + 1].nav / f.points[i].nav
      expect(strat).toBeLessThanOrEqual(1 + row.S2 + 1e-12)
      expect(strat).toBeGreaterThanOrEqual((1 + row.S2) * (1 - 0.0005 * 0.05))
    })
  })

  it('板块：生成脚本冻结的行读回', () => {
    const prices = syntheticPrices(sectorLib.SYMBOLS)
    const shadow = sectorLib.buildShadow({ previous: null, prices, today, generatedAt: gen })
    expect(shadow.rows.length).toBeGreaterThanOrEqual(2)
    const f = rotations('sector', shadow, today)
    expect(f.error).toBeUndefined()
    expect(f.mode).toBe('ready')
    expect(f.points).toHaveLength(shadow.rows.length + 1)
    shadow.rows.forEach((row: Obj, i: number) => {
      const strat = f.points[i + 1].nav / f.points[i].nav
      expect(strat).toBeLessThanOrEqual(1 + row.ret.S1 + 1e-12)
      expect(strat).toBeGreaterThanOrEqual((1 + row.ret.S1) * (1 - 0.0005 * 2) - 1e-12)
    })
  })

  it('风格：生成脚本冻结的行读回，首月计建仓成本', () => {
    const prices = syntheticPrices(styleLib.SYMBOLS)
    const shadow = styleLib.buildShadow({ previous: null, prices, today, generatedAt: gen })
    expect(shadow.rows.length).toBeGreaterThanOrEqual(2)
    const f = rotations('style', shadow, today)
    expect(f.error).toBeUndefined()
    expect(f.mode).toBe('ready')
    near(f.points[1].nav, (1 + shadow.rows[0].groups.us.ret.R2) * 0.999, 9)
    near(f.points[1].benchmark, (1 + shadow.rows[0].groups.us.ret.EW6) * 0.999, 9)
  })

  it('生成脚本的预估行与 upcoming 即使存在也不进路径', () => {
    const prices = syntheticPrices(sectorLib.SYMBOLS)
    const shadow = sectorLib.buildShadow({ previous: null, prices, today, generatedAt: gen })
    expect(shadow.current).toBeTruthy()
    const f = rotations('sector', shadow, today)
    expect(f.points.at(-1)!.date < today.slice(0, 7)).toBe(true)
  })
})

// ---------- 真实文件：只断言结构不变式，不断言随时间变化的结果 ----------

describe('rotations 真实影子文件', () => {
  const root = resolve(__dirname, '../../../public/data')
  const files: [string, string][] = [
    ['defensive', 'defensive-tilt-shadow.json'],
    ['sector', 'sector-rotation-shadow.json'],
    ['style', 'style-rotation-shadow.json'],
  ]
  for (const [key, name] of files) {
    it(`${key}：任何时点都给出自洽的结果`, () => {
      const raw = JSON.parse(readFileSync(resolve(root, name), 'utf8')) as Obj
      const today = String(raw.generatedAt).slice(0, 10)
      const f = rotations(key, raw, today)
      expect(f.cadence).toBe('monthly')
      expect(f.basis.length).toBeGreaterThan(0)
      expect(f.benchmark.length).toBeGreaterThan(0)
      expect(f.note).not.toMatch(/[；;]/)
      if (f.mode === 'ready') {
        expect(f.points.length).toBeGreaterThanOrEqual(2)
        expect(f.points.length).toBe(raw.rows.length + 1)
        expect(f.error).toBeUndefined()
        expect(f.points[0]).toMatchObject({ nav: 1, benchmark: 1, date: '2026-11-30' })
      } else {
        expect(f.points).toEqual([])
        expect(f.error).toBeTruthy()
        expect(f.error).not.toMatch(/[；;]/)
        if (raw.rows.length === 0) expect(f.mode).toBe('waiting')
      }
    })
  }
})
