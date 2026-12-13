import { describe, expect, it } from 'vitest'
import { bogleReturn, bogleScenarios, clampInput, speculativeReturn } from './model'

describe('bogle formula', () => {
  it('投机收益：PE 腰斩、10 年 → 约 −6.7%/年', () => {
    const s = speculativeReturn(40, 20, 10)
    expect(s).not.toBeNull()
    expect(s!).toBeCloseTo((Math.pow(0.5, 0.1) - 1) * 100, 6)
  })

  it('总预期 = 股息 + 增速 + 投机', () => {
    const r = bogleReturn({
      dividendYield: 2,
      earningsGrowth: 5,
      peStart: 20,
      peEnd: 20,
      years: 10,
    })
    expect(r).toEqual({
      investmentReturn: 7,
      speculativeReturn: 0,
      expectedReturn: 7,
      cumulative: expect.closeTo((Math.pow(1.07, 10) - 1) * 100, 6),
    })
  })

  it('CAPE 从 36.44 → 17、10 年：投资正、投机大负、总预期被压低', () => {
    const r = bogleReturn({
      dividendYield: 1.17,
      earningsGrowth: 5.5,
      peStart: 36.44,
      peEnd: 17,
      years: 10,
    })
    expect(r).not.toBeNull()
    expect(r!.investmentReturn).toBeCloseTo(6.67, 2)
    expect(r!.speculativeReturn).toBeLessThan(-5)
    expect(r!.expectedReturn).toBeLessThan(r!.investmentReturn)
    expect(r!.expectedReturn).toBeCloseTo(r!.investmentReturn + r!.speculativeReturn, 10)
  })

  it('非法输入返回 null', () => {
    expect(bogleReturn({ dividendYield: 1, earningsGrowth: 5, peStart: 0, peEnd: 17, years: 10 })).toBeNull()
    expect(speculativeReturn(20, 20, 0)).toBeNull()
  })

  it('情景表按终点 PE 展开', () => {
    const rows = bogleScenarios(
      { dividendYield: 2, earningsGrowth: 5, peStart: 20, years: 10 },
      [
        { label: '不变', peEnd: 20 },
        { label: '更贵', peEnd: 30 },
      ],
    )
    expect(rows[0].result!.speculativeReturn).toBe(0)
    expect(rows[1].result!.speculativeReturn).toBeGreaterThan(0)
  })

  it('clamp 限制区间', () => {
    expect(clampInput({ years: 99, dividendYield: -1 }, {
      dividendYield: 2, earningsGrowth: 5, peStart: 15, peEnd: 12, years: 10,
    })).toEqual({
      dividendYield: 0,
      earningsGrowth: 5,
      peStart: 15,
      peEnd: 12,
      years: 40,
    })
  })
})
