// 作者的真实持仓（写死、公开）：行数、本金合计、现金行与行形状。
import { describe, expect, it } from 'vitest'
import { OWNER_CAPITAL_USD, OWNER_LINES, ownerPlanDocument, ownerResearchRows, ownerThemeCaps, ownerTiers } from './ownerPortfolio'
import { isCashRow, trackInputs } from './tracking'
import { parsePlanDocument } from './validation'
import { priceSymbolOf } from './volatility'

describe('ownerPortfolio', () => {
  const rows = ownerResearchRows()

  it('13 条持仓 + 1 条现金，成本加现金等于本金 104,827.66 美元', () => {
    expect(rows).toHaveLength(14)
    const cash = rows.filter(isCashRow)
    expect(cash).toHaveLength(1)
    expect(cash[0].holding).toMatchObject({ currency: 'USD', amount: '1370.87', shares: null })
    const stockCents = rows.filter(r => !isCashRow(r)).reduce((a, r) => a + Math.round(Number(r.holding!.amount) * 100), 0)
    expect(stockCents).toBe(10345679)
    for (const gone of ['owner-slv', 'owner-orcl', 'owner-pdd', 'owner-googl']) expect(rows.find(r => r.id === gone)).toBeUndefined()
    const totalCents = rows.reduce((a, r) => a + Math.round(Number(r.holding!.amount) * 100), 0)
    expect(Math.abs(totalCents / 100 - OWNER_CAPITAL_USD)).toBeLessThanOrEqual(0.01)
  })

  it('股数 × 成交价 ≈ 成本；人民币市值按 6.7069 折算到分', () => {
    for (const l of OWNER_LINES) expect(Math.abs(Number(l.shares) * Number(l.price) - Number(l.costUsd))).toBeLessThan(0.01)
    const cb = rows.find(r => r.id === 'owner-cb')!
    expect(cb.mark.value).toEqual({ currency: 'CNY', amount: '40098.68' }) // 5978.72 × 6.7069 = 40098.677…
    expect(cb.mark.asOf).toBe('2026-12-01')
  })

  it('形状和批量导入一致：美股带 instrument，比特币走 BTC-USD，全部可跟踪', () => {
    const btc = rows.find(r => r.id === 'owner-btc')!
    expect(btc.instrument).toBeNull()
    expect(btc.exposure).toEqual({ currency: 'OTHER', market: 'other', sector: '加密资产' })
    expect(priceSymbolOf(btc)).toBe('BTC-USD')
    expect(rows.find(r => r.id === 'owner-meta')!.instrument).toEqual({ market: 'us', code: 'META' })
    const t = trackInputs(rows)
    expect(t.positions).toHaveLength(13)
    expect(t.noShares).toEqual([])
    expect(t.cashUsd).toBeCloseTo(1370.87, 2)
  })

  it('文档通过计划校验；每个主题上限 20%，现金不设', () => {
    expect(parsePlanDocument(ownerPlanDocument()).ok).toBe(true)
    const caps = ownerThemeCaps()
    expect(caps['降息周期']).toBe(2000)
    expect(caps['现金']).toBeUndefined()
    expect(Object.keys(caps)).toHaveLength(10)
    expect(rows.find(r => r.id === 'owner-cbrs')!.riskTags).toEqual(['AI趋势·算力'])
  })

  it('档位：五档目标加 LEN 3%，目标合计 ≤ 100%，12-01 重新起算后实际占比随股价偏离目标，但不超过 2 个百分点', () => {
    const tiers = ownerTiers()
    expect(Object.keys(tiers)).toHaveLength(13)
    expect(tiers['owner-avgo']).toEqual({ tier: 1, label: '第一档', target: 14 })
    expect(tiers['owner-cbrs'].tier).toBe(1)
    expect(tiers['owner-meta']).toEqual({ tier: 4, label: '第四档', target: 6 })
    expect(tiers['owner-len']).toEqual({ tier: 5, label: '第五档', target: 3 })
    expect(tiers['owner-cash']).toBeUndefined()
    expect(OWNER_LINES.reduce((a, l) => a + l.target, 0)).toBeLessThanOrEqual(100)
    for (const l of OWNER_LINES) expect(Math.abs((Number(l.costUsd) / OWNER_CAPITAL_USD) * 100 - l.target)).toBeLessThanOrEqual(2)
  })
})
