// 作者的真实持仓（写死、公开）：行数、本金合计、现金行与行形状。
import { describe, expect, it } from 'vitest'
import { OWNER_CAPITAL_USD, OWNER_LINES, ownerPlanDocument, ownerResearchRows, ownerThemeCaps } from './ownerPortfolio'
import { isCashRow, trackInputs } from './tracking'
import { parsePlanDocument } from './validation'
import { priceSymbolOf } from './volatility'

describe('ownerPortfolio', () => {
  const rows = ownerResearchRows()

  it('14 条持仓 + 1 条现金，成本加现金正好 10 万美元', () => {
    expect(rows).toHaveLength(15)
    const cash = rows.filter(isCashRow)
    expect(cash).toHaveLength(1)
    expect(cash[0].holding).toMatchObject({ currency: 'USD', amount: '1357.72', shares: null })
    const stockCents = rows.filter(r => !isCashRow(r)).reduce((a, r) => a + Math.round(Number(r.holding!.amount) * 100), 0)
    expect(stockCents).toBe(9864228)
    expect(rows.find(r => r.id === 'owner-slv')).toBeUndefined()
    const totalCents = rows.reduce((a, r) => a + Math.round(Number(r.holding!.amount) * 100), 0)
    expect(Math.abs(totalCents / 100 - OWNER_CAPITAL_USD)).toBeLessThanOrEqual(0.01)
  })

  it('股数 × 成交价 ≈ 成本；人民币市值按 6.708 折算到分', () => {
    for (const l of OWNER_LINES) expect(Math.abs(Number(l.shares) * Number(l.price) - Number(l.costUsd))).toBeLessThan(0.01)
    const cb = rows.find(r => r.id === 'owner-cb')!
    expect(cb.mark.value).toEqual({ currency: 'CNY', amount: '32896.84' }) // 4904.12 × 6.708 = 32896.836…
    expect(cb.mark.asOf).toBe('2026-11-30')
  })

  it('形状和批量导入一致：美股带 instrument，比特币走 BTC-USD，全部可跟踪', () => {
    const btc = rows.find(r => r.id === 'owner-btc')!
    expect(btc.instrument).toBeNull()
    expect(btc.exposure).toEqual({ currency: 'OTHER', market: 'other', sector: '加密资产' })
    expect(priceSymbolOf(btc)).toBe('BTC-USD')
    expect(rows.find(r => r.id === 'owner-googl')!.instrument).toEqual({ market: 'us', code: 'GOOGL' })
    const t = trackInputs(rows)
    expect(t.positions).toHaveLength(14)
    expect(t.noShares).toEqual([])
    expect(t.cashUsd).toBeCloseTo(1357.72, 2)
  })

  it('文档通过计划校验；每个主题上限 20%，现金不设', () => {
    expect(parsePlanDocument(ownerPlanDocument()).ok).toBe(true)
    const caps = ownerThemeCaps()
    expect(caps['降息周期']).toBe(2000)
    expect(caps['现金']).toBeUndefined()
    expect(Object.keys(caps)).toHaveLength(12)
    expect(rows.find(r => r.id === 'owner-orcl')!.riskTags).toEqual(['AI趋势·云算力'])
  })
})
