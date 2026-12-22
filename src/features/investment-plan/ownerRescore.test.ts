// 现组合重算数据：与研究目录的输出逐项一致，判定规则与 2026-12-06 目标一致。
import { describe, expect, it } from 'vitest'
import source from '../../../docs/research/owner-portfolio-rescore-2026-12-22/outputs/rescore.json'
import { OWNER_RESCORE } from './ownerRescore'

describe('ownerRescore', () => {
  it('页面数据来自研究输出', () => {
    const { crises, ...rest } = OWNER_RESCORE
    expect(source).toMatchObject(rest)
    expect(source.crises).toMatchObject(crises)
  })
  it('判定：Δ年化 > Δ回撤且年化最多少 1 个百分点才算过线', () => {
    for (const v of [OWNER_RESCORE.real, OWNER_RESCORE.pureBeta]) {
      expect(v.dR).toBeCloseTo(v.portfolio.cagr - v.spy.cagr, 6)
      expect(v.dD).toBeCloseTo(Math.abs(v.portfolio.mdd) - Math.abs(v.spy.mdd), 6)
      expect(v.status).toBe(v.dR <= v.dD ? 'fail' : v.dR >= -1 ? 'pass' : 'guard')
    }
  })
  it('权重加现金合计为 1；共同真实价格窗口只标「不足以判断」', () => {
    const sum = Object.values(OWNER_RESCORE.weights).reduce((a, b) => a + b, OWNER_RESCORE.cashWeight)
    expect(sum).toBeCloseTo(1, 3)
    expect(OWNER_RESCORE.common.status).toBe('insufficient')
  })
})
