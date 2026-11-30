import { describe, expect, it } from 'vitest'
import { classifyAllocation, equityShareLine, selectEquityShare } from './equityShare'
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
    expect(v).toMatchObject({ state: 'breached', shareBps: 4000, unclassified: [], asOf: '2026-11-28', undated: false })
    expect(equityShareLine(v)).toContain('约占投资资产的 40%')
    expect(equityShareLine(v)).toContain('超过 35% 检查线')
  })

  it('35% 整在线内；认不出的类别按非股票并列出', () => {
    const doc = createEmptyPlan(NOW, 'p')
    doc.core = [core('股票类', '35.00'), core('债券类', '55.00'), core('黄金', '10.00')]
    const v = selectEquityShare(doc)
    expect(v).toMatchObject({ state: 'within', shareBps: 3500, unclassified: ['黄金'] })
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
    expect(v).toMatchObject({ state: 'within', shareBps: 2000, undated: true })
    expect(equityShareLine(v)).toContain('部分金额没有核对日期')
  })
})
