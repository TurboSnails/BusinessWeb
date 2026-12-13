import { describe, expect, it } from 'vitest'
import { blendConsensusGrowth, buildConsensusPresets, parseConsensus } from './consensus'

describe('bogle consensus defaults', () => {
  it('近端共识 + 远端长期 → 年化介于两者之间', () => {
    const g = blendConsensusGrowth(16.2, 5.5, 10, 2)
    expect(g).toBeGreaterThan(5.5)
    expect(g).toBeLessThan(16.2)
    expect(g).toBeCloseTo(7.56, 1)
  })

  it('从站内读数拼出标普 / 沪深300 / 恒生默认值', () => {
    const snap = parseConsensus({
      usMarket: {
        series: {
          spxDividendYield: { history: [['2026-11-20', 1.17]] },
          shillerCape: { history: [['2020-01-01', 30], ['2026-11-20', 36.44]] },
          spxPe: { history: [['2020-01-01', 18], ['2026-11-20', 23.55]] },
          spxEarningsThisYear: { history: [['2026-11-13', 33.3]] },
          spxEarningsNextYear: { history: [['2026-11-13', 16.2]] },
        },
      },
      indexHistory: {
        indexes: {
          spx: { fpe: [['2025-01-01', 18], ['2026-12-01', 16.2]] },
        },
      },
      jixingTable: {
        rows: [{ code: '000300', name: '沪深300', date: '2026-12-11', pe: 13.02, dp: 0.0302, roe: 0.0975, peRefs: [12.42, 14.26] }],
      },
      jixingGlobal: {
        hk: {
          rows: [{
            key: 'hsi', name: '恒生指数', date: '2026-12-11', pe: 12.5, dy: 3.24,
            refs: { low: 11.08, high: 12.82 },
            history: [['2025-01-31', 11], ['2026-12-11', 12.5]],
          }],
        },
      },
    })

    const presets = buildConsensusPresets(snap)
    const cape = presets.find(p => p.id === 'spx-cape')!
    expect(cape.input.dividendYield).toBe(1.17)
    expect(cape.input.peStart).toBe(36.44)
    expect(cape.input.peEnd).toBe(33.22) // median of 30 and 36.44
    expect(cape.input.earningsGrowth).toBeCloseTo(7.56, 1)
    expect(cape.note).toMatch(/FactSet 明年共识/)

    const fwd = presets.find(p => p.id === 'spx-fwd')!
    expect(fwd.input.peStart).toBe(16.2)
    expect(fwd.input.peEnd).toBe(17.1)

    const csi = presets.find(p => p.id === 'csi300')!
    expect(csi.input.dividendYield).toBe(3.02)
    expect(csi.input.peStart).toBe(13.02)
    expect(csi.input.peEnd).toBeCloseTo(13.34, 1)

    const hsi = presets.find(p => p.id === 'hsi')!
    expect(hsi.input.dividendYield).toBe(3.24)
    expect(hsi.input.peStart).toBe(12.5)
    expect(hsi.input.peEnd).toBeCloseTo(11.95, 1)
  })
})
