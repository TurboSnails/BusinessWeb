import { describe, expect, it } from 'vitest'
import { CRISIS_DRAWDOWN_GRID, classifyAllocation, equityShareLine, estimateCrisisDrawdown, selectEquityShare } from './equityShare'
import sizing from '../../../docs/research/portfolio-sizing-2026-11-30/results.json'
import { createEmptyPlan, type Allocation, type Mark, type ResearchPosition } from './types'

const NOW = '2026-11-30T12:00:00.000Z'
const mark = (amount: string | null, asOf: string | null = '2026-11-28'): Mark => ({
  value: amount == null ? null : { currency: 'CNY', amount },
  asOf: amount == null ? null : asOf,
  source: 'manual',
  verifiedAt: amount == null || !asOf ? null : NOW,
})
const core = (label: string, amount: string | null, riskTags: string[] = []): Allocation => ({
  id: label, label, targetBps: null, relativeBandBps: null, mark: mark(amount), riskTags, exposure: { currency: null, market: null, sector: null }, holding: null,
})
const research = (label: string, amount: string | null): ResearchPosition => ({
  id: label, label, mark: mark(amount), instrument: null, candidateRef: null, riskTags: [], exposure: { currency: null, market: null, sector: null }, holding: null,
})

describe('classifyAllocation', () => {
  it('按类别名识别股票、债券与现金，判断不了算其他', () => {
    expect(classifyAllocation('股票类')).toBe('equity')
    expect(classifyAllocation('标普500 QDII')).toBe('equity')
    expect(classifyAllocation('港股红利 ETF')).toBe('equity')
    expect(classifyAllocation('债券类')).toBe('defensive')
    expect(classifyAllocation('可转债基金')).toBe('defensive')
    expect(classifyAllocation('货币基金')).toBe('defensive')
    expect(classifyAllocation('黄金')).toBe('other')
    expect(classifyAllocation('黄金', ['股票'])).toBe('equity')
  })
})

describe('selectEquityShare', () => {
  it('配置类别 + 研究持仓合计，应急备用金不算', () => {
    const doc = createEmptyPlan(NOW, 'p')
    doc.core = [core('股票类', '30000.00'), core('债券类', '60000.00')]
    doc.research = [research('腾讯', '10000.00')]
    doc.funding.reserveActual = mark('500000.00')
    const v = selectEquityShare(doc)
    expect(v).toMatchObject({ state: 'known', shareBps: 4000, unclassified: [], asOf: '2026-11-28', undated: false })
    expect(equityShareLine(v)).toContain('约占投资资产的 40%')
    // 40% 正好是 L-113 的一档：−26.3% → 「约 −26%」；只报告，不再有检查线
    expect(equityShareLine(v)).toContain('2008 级别的三地同时暴跌，最大回撤约 −26%')
    expect(equityShareLine(v)).not.toContain('检查线')
  })

  it('认不出的类别按非股票并列出', () => {
    const doc = createEmptyPlan(NOW, 'p')
    doc.core = [core('股票类', '35.00'), core('债券类', '55.00'), core('黄金', '10.00')]
    const v = selectEquityShare(doc)
    expect(v).toMatchObject({ state: 'known', shareBps: 3500, unclassified: ['黄金'] })
    expect(equityShareLine(v)).toContain('「黄金」认不出是不是股票')
  })

  it('缺金额、只记合计、没有持仓时不下结论', () => {
    const doc = createEmptyPlan(NOW, 'p')
    expect(selectEquityShare(doc)).toMatchObject({ state: 'unknown' })
    doc.core = [core('股票类', null)]
    expect(selectEquityShare(doc)).toEqual({ state: 'unknown', reason: '「股票类」还没填金额' })
    doc.core = []
    doc.coreTotalOnly = mark('100.00')
    expect(selectEquityShare(doc)).toMatchObject({ state: 'unknown', reason: '配置类别只记了合计，分不出股票和债券' })
  })

  it('研究持仓只记合计也计入股票；没有日期标为未核对', () => {
    const doc = createEmptyPlan(NOW, 'p')
    doc.core = [core('债券类', '80.00')]
    doc.researchTotalOnly = mark('20.00', null)
    const v = selectEquityShare(doc)
    expect(v).toMatchObject({ state: 'known', shareBps: 2000, undated: true })
    expect(equityShareLine(v)).toContain('部分金额没有核对日期')
    // 低于 30% 没测过：只说比 30% 时浅
    expect(equityShareLine(v)).toContain('比 −19% 浅（最低只测到股票 30%）')
  })
})

describe('estimateCrisisDrawdown（L-113 插值）', () => {
  it('网格逐档等于研究结果：30%–100% 每 5% 一档，回撤随股票占比单调加深', () => {
    expect(CRISIS_DRAWDOWN_GRID.map(p => p.shareBps)).toEqual(Array.from({ length: 15 }, (_, i) => 3000 + i * 500))
    for (const p of CRISIS_DRAWDOWN_GRID) {
      const row = Object.entries(sizing.grid.bond).find(([k]) => Math.round(Number(k) * 10000) === p.shareBps)?.[1]
      expect(p.mdd).toBe(row?.full.mdd)
    }
    for (let i = 1; i < CRISIS_DRAWDOWN_GRID.length; i++) expect(CRISIS_DRAWDOWN_GRID[i].mdd).toBeLessThan(CRISIS_DRAWDOWN_GRID[i - 1].mdd)
  })

  it('正好一档取原值，两档之间线性插值，低于 30% 只给下界，100% 取最后一档', () => {
    expect(estimateCrisisDrawdown(3500)).toMatchObject({ kind: 'exact', mdd: sizing.grid.bond['0.35'].full.mdd })
    const mid = estimateCrisisDrawdown(3750)
    expect(mid.kind).toBe('interpolated')
    expect(mid.mdd).toBeCloseTo((sizing.grid.bond['0.35'].full.mdd + sizing.grid.bond['0.4'].full.mdd) / 2, 12)
    expect(estimateCrisisDrawdown(1000)).toMatchObject({ kind: 'below', mdd: sizing.grid.bond['0.3'].full.mdd })
    expect(estimateCrisisDrawdown(10000)).toMatchObject({ kind: 'exact', mdd: sizing.grid.bond['1.0'].full.mdd })
  })
})
