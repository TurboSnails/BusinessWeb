import { describe, expect, it } from 'vitest'
import {
  breakEvenWinRate,
  excessOverSuggested,
  kellyFraction,
  lynchClassRows,
  lynchCompare,
  oddsFromScenarios,
  sizePositions,
  weightsByClass,
  type SizingInput,
} from './positionSizing'

const row = (over: Partial<SizingInput> & Pick<SizingInput, 'code'>): SizingInput => ({
  theme: over.code,
  tierCap: 0.05,
  weight: null,
  b: null,
  p: 0.5,
  ...over,
})

describe('oddsFromScenarios', () => {
  it('b = (基准 − 现价) ÷ (现价 − 悲观)', () => {
    const o = oddsFromScenarios(80, 60, 120)
    expect(o).toEqual({ ok: true, b: 2 })
  })
  it('现价不在 悲观 … 基准 之间、缺价或情景倒挂时算不出', () => {
    expect(oddsFromScenarios(130, 60, 120)).toMatchObject({ ok: false, reason: '现价已不低于基准情景价' })
    expect(oddsFromScenarios(120, 60, 120).ok).toBe(false)
    expect(oddsFromScenarios(50, 60, 120)).toMatchObject({ ok: false, reason: '现价已不高于悲观情景价' })
    expect(oddsFromScenarios(null, 60, 120)).toMatchObject({ ok: false, reason: '没有现价' })
    expect(oddsFromScenarios(80, null, 120)).toMatchObject({ ok: false, reason: '研究页没有悲观或基准情景价' })
    expect(oddsFromScenarios(80, 120, 60)).toMatchObject({ ok: false, reason: '悲观情景价不低于基准情景价' })
    expect(oddsFromScenarios(Number.NaN, 60, 120).ok).toBe(false)
  })
})

describe('现价不低于基准价', () => {
  it('只有这一种算不出带 aboveBase；现价不高于悲观价、缺价、倒挂都不带', () => {
    expect(oddsFromScenarios(150, 100, 150)).toMatchObject({ ok: false, aboveBase: true })
    expect(oddsFromScenarios(180, 100, 150)).toMatchObject({ ok: false, aboveBase: true })
    for (const o of [oddsFromScenarios(90, 100, 150), oddsFromScenarios(null, 100, 150), oddsFromScenarios(120, 150, 100)]) {
      expect(o.ok).toBe(false)
      expect(o).not.toHaveProperty('aboveBase')
    }
  })
  it('建议上限为 0、单独一种状态，手填赔率不算；别的算不出仍按硬上限', () => {
    const { rows } = sizePositions([
      row({ code: 'A', weight: 0.04, b: 9, p: 0.9, aboveBase: true }),
      row({ code: 'B', weight: 0.04 }),
    ], { themeCap: 1, portfolioCap: 1 })
    expect(rows[0]).toMatchObject({ suggested: 0, halfKelly: null, status: 'above-base' })
    expect(rows[1]).toMatchObject({ suggested: 0.05, status: 'within' })
  })
})

describe('kellyFraction', () => {
  it('f* = p − (1−p)/b', () => {
    expect(kellyFraction(0.6, 1)).toBeCloseTo(0.2, 12)
    expect(kellyFraction(0.5, 2)).toBeCloseTo(0.25, 12)
    expect(kellyFraction(0.5, 8)).toBeCloseTo(0.4375, 12)
  })
  it('优势为负时取 0，不允许做空', () => {
    expect(kellyFraction(0.5, 0.5)).toBe(0)
    expect(kellyFraction(0.5, 1)).toBe(0)
  })
  it('b ≤ 0、p 越界或非数返回 null', () => {
    expect(kellyFraction(0.5, 0)).toBeNull()
    expect(kellyFraction(0.5, -1)).toBeNull()
    expect(kellyFraction(1.2, 2)).toBeNull()
    expect(kellyFraction(Number.NaN, 2)).toBeNull()
  })
  it('凯利为正的最低胜率 1/(1+b)', () => {
    expect(breakEvenWinRate(1)).toBe(0.5)
    expect(breakEvenWinRate(3)).toBe(0.25)
    expect(breakEvenWinRate(0)).toBeNull()
    const b = 0.6
    expect(kellyFraction(breakEvenWinRate(b)!, b)).toBeCloseTo(0, 12)
  })
})

describe('sizePositions', () => {
  it('半凯利 = 全凯利 ÷ 2；建议上限取半凯利与硬上限的较小者', () => {
    const { rows, scale } = sizePositions(
      [row({ code: 'A', b: 2, p: 0.5, tierCap: 0.14 }), row({ code: 'B', b: 2, p: 0.5, tierCap: 0.05 })],
      { themeCap: 0.2, portfolioCap: null },
    )
    expect(scale).toBe(1)
    expect(rows[0].fullKelly).toBeCloseTo(0.25)
    expect(rows[0].halfKelly).toBeCloseTo(0.125)
    expect(rows[0].hardCap).toBeCloseTo(0.14)
    expect(rows[0].suggested).toBeCloseTo(0.125) // 半凯利更紧
    expect(rows[1].suggested).toBeCloseTo(0.05) // 档位更紧
  })

  it('凯利为 0 时建议上限为 0；没有赔率时只按硬上限', () => {
    const { rows } = sizePositions(
      [row({ code: 'A', b: 0.5, weight: 0.14, tierCap: 0.14 }), row({ code: 'B', b: null, weight: 0.12, tierCap: 0.12 })],
      { themeCap: 0.2, portfolioCap: null },
    )
    expect(rows[0].fullKelly).toBe(0)
    expect(rows[0].suggested).toBe(0)
    expect(rows[0].status).toBe('over')
    expect(rows[1].halfKelly).toBeNull()
    expect(rows[1].suggested).toBeCloseTo(0.12)
    expect(rows[1].status).toBe('within')
  })

  it('同主题共享主题上限：合计不超时给剩余空间，超过时按档位同比例分', () => {
    const fits = sizePositions(
      [row({ code: 'A', theme: 'T', tierCap: 0.06 }), row({ code: 'B', theme: 'T', tierCap: 0.05 }), row({ code: 'C', theme: 'U', tierCap: 0.14 })],
      { themeCap: 0.2, portfolioCap: null },
    )
    expect(fits.rows[0].themeCap).toBeCloseTo(0.15)
    expect(fits.rows[1].themeCap).toBeCloseTo(0.14)
    expect(fits.rows[2].themeCap).toBeCloseTo(0.2)
    expect(fits.rows.map(r => r.hardCap)).toEqual([0.06, 0.05, 0.14].map(v => expect.closeTo(v, 12)))

    const over = sizePositions(
      [row({ code: 'A', theme: 'T', tierCap: 0.14 }), row({ code: 'B', theme: 'T', tierCap: 0.14 })],
      { themeCap: 0.2, portfolioCap: null },
    )
    expect(over.rows[0].themeCap).toBeCloseTo(0.1)
    expect(over.rows[0].hardCap).toBeCloseTo(0.1)
    expect(over.rows[0].hardCap + over.rows[1].hardCap).toBeCloseTo(0.2)
  })

  it('各只硬上限合计超过组合上限时同比例缩小；不超过不缩', () => {
    const inputs = [row({ code: 'A', tierCap: 0.4 }), row({ code: 'B', tierCap: 0.2 }), row({ code: 'C', tierCap: 0.2 })]
    const r = sizePositions(inputs, { themeCap: 1, portfolioCap: 0.6 })
    expect(r.capSum).toBeCloseTo(0.8)
    expect(r.scale).toBeCloseTo(0.75)
    expect(r.rows.map(x => x.hardCap)).toEqual([0.3, 0.15, 0.15].map(v => expect.closeTo(v, 12)))
    expect(r.rows.reduce((s, x) => s + x.suggested, 0)).toBeCloseTo(0.6)
    expect(sizePositions(inputs, { themeCap: 1, portfolioCap: 0.9 }).scale).toBe(1)
  })

  it('状态比较留 0.05 个百分点的误差；不知道当前占比时为 null', () => {
    const { rows } = sizePositions(
      [row({ code: 'A', weight: 0.0504 }), row({ code: 'B', weight: 0.052 }), row({ code: 'C' })],
      { themeCap: 0.2, portfolioCap: null },
    )
    expect(rows.map(r => r.status)).toEqual(['within', 'over', null])
  })
})

describe('weightsByClass', () => {
  it('按林奇类别汇总，未分类放最后', () => {
    const out = weightsByClass([
      { code: 'X', cls: null, weight: 0.1 },
      { code: 'A', cls: '稳健型', weight: 0.06 },
      { code: 'B', cls: '快速增长型', weight: 0.14 },
      { code: 'C', cls: '稳健型', weight: 0.05 },
      { code: 'D', cls: '周期型', weight: null },
    ])
    expect(out.map(c => c.cls)).toEqual(['快速增长型', '稳健型', '周期型', '未分类'])
    expect(out[1].weight).toBeCloseTo(0.11)
    expect(out[1].codes).toEqual(['A', 'C'])
    expect(out[2].weight).toBe(0)
  })
})

describe('lynchCompare / lynchClassRows / excessOverSuggested', () => {
  it('快速增长按不超过 40% 判；稳健/周期按 10–20%；困境反转与无比例不判', () => {
    expect(lynchCompare('快速增长型', 0.41)).toBe('高于')
    expect(lynchCompare('快速增长型', 0.35)).toBe('在范围内')
    expect(lynchCompare('快速增长型', 0)).toBe('在范围内')
    expect(lynchCompare('稳健型', 0.25)).toBe('高于')
    expect(lynchCompare('稳健型', 0.15)).toBe('在范围内')
    expect(lynchCompare('稳健型', 0.05)).toBe('低于')
    expect(lynchCompare('周期型', 0.1)).toBe('在范围内')
    expect(lynchCompare('困境反转型', 0.5)).toBe('—')
    expect(lynchCompare('缓慢增长型', 0.2)).toBe('—')
    expect(lynchCompare('未分类', 0.1)).toBe('—')
  })

  it('对照表固定列出六类 + 未分类，带用途与括注名', () => {
    const rows = lynchClassRows([
      { code: 'A', cls: '稳健型', weight: 0.15 },
      { code: 'B', cls: '快速增长型', weight: 0.45 },
      { code: 'C', cls: null, weight: 0.1 },
    ])
    expect(rows.map(r => r.cls)).toEqual(['快速增长型', '稳健型', '周期型', '困境反转型', '缓慢增长型', '资产型', '未分类'])
    expect(rows[0]).toMatchObject({ label: '快速增长型（快速成长股）', mix: '通常不超过 30–40%', purpose: '获取高额收益', compare: '高于', codes: ['B'] })
    expect(rows[1]).toMatchObject({ label: '稳健型（稳健成长股）', purpose: '降低组合波动', compare: '在范围内', codes: ['A'] })
    expect(rows[2]).toMatchObject({ compare: '低于', codes: [], weight: 0 })
    expect(rows[3]).toMatchObject({ compare: '—', purpose: '寻找低估及反转机会' })
    expect(rows[5].label).toBe('资产型（隐蔽资产型）')
    expect(rows[5].mix).toBe('—')
    expect(rows[6]).toMatchObject({ codes: ['C'], weight: 0.1, compare: '—' })
  })

  it('超出量 = 当前占比 − 建议上限；没有当前占比排到最后', () => {
    expect(excessOverSuggested(0.2, 0.1)).toBeCloseTo(0.1)
    expect(excessOverSuggested(0.05, 0.1)).toBeCloseTo(-0.05)
    expect(excessOverSuggested(null, 0.1)).toBe(Number.NEGATIVE_INFINITY)
  })
})
