import { describe, expect, it } from 'vitest'
import { CN_ERP, erpVariantNote, PE_PERCENTILE, RADAR_PERCENTILE, SPX_TREND, STRESS_SIGNAL } from './indicatorRegistry'

describe('indicatorRegistry', () => {
  it('PE 分位窗口：近 10 年、满 24 个月（与指数全景生成的 indicator-registry.js 同源）', () => {
    expect(PE_PERCENTILE).toEqual({ years: 10, minMonths: 24, label: '近 10 年' })
  })

  it('A 股股债利差：规范口径是沪深 300（乐咕乐股），今天几星的中证全指口径登记为变体', () => {
    expect(CN_ERP.canonical.id).toBe('csi300-legulegu')
    expect(CN_ERP.canonical.pages).toContain('指数估值 · 股债息差')
    const ids = CN_ERP.variants.map(v => v.id)
    expect(ids).toEqual(expect.arrayContaining(['csi-all-share', 'csi300-official', 'csi300-median']))
    const note = erpVariantNote('csi-all-share')
    expect(note).toContain('口径变体')
    expect(note).toContain('中证全指')
    expect(note).toContain('股债利差（沪深 300）')
    expect(erpVariantNote('nope')).toBe('')
  })

  it('标普趋势三种定义：只有十个月均线进入仓位，另两种是诊断', () => {
    expect(SPX_TREND['ten-month'].role).toBe('primary')
    expect(SPX_TREND['ten-month'].rule).toContain('下调一档')
    expect(SPX_TREND['ten-month'].rule).not.toContain('最多偏防守')
    expect(SPX_TREND['twenty-week'].role).toBe('diagnostic')
    expect(SPX_TREND['two-hundred-day'].role).toBe('diagnostic')
  })

  it('雷达分位：计分全史、旁注近 20 年；与指数估值近 10 年登记差异', () => {
    expect(RADAR_PERCENTILE.scored.window).toBe('full-history')
    expect(RADAR_PERCENTILE.scored.role).toBe('scored')
    expect(RADAR_PERCENTILE.display20y).toEqual({
      years: 20,
      label: '近 20 年',
      role: 'display',
      note: expect.stringContaining('不计分'),
    })
    expect(RADAR_PERCENTILE.vsIndexValuation.peYears).toBe(PE_PERCENTILE.years)
    expect(RADAR_PERCENTILE.vsIndexValuation.note).toContain('近 10 年')
  })

  it('美银压力信号复刻：只作诊断，门槛 40%，出处 L-119 / L-120，不进综合策略', () => {
    expect(STRESS_SIGNAL.role).toBe('diagnostic')
    expect(STRESS_SIGNAL.threshold).toBe(0.4)
    expect(STRESS_SIGNAL.evidence).toContain('L-119')
    expect(STRESS_SIGNAL.evidence).toContain('L-120')
    expect(STRESS_SIGNAL.usedBy).toContain('不进')
    expect(STRESS_SIGNAL.studyLink).toBe('/invest/strategy-lab?tab=vol#lab-bofa-css')
  })
})
