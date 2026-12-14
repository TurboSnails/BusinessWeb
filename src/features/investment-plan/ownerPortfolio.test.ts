// 作者的真实持仓（写死、公开）：行数、本金合计、现金行与行形状。
import { describe, expect, it } from 'vitest'
import { OWNER_CAPITAL_USD, OWNER_LINES, ownerPlanDocument, ownerResearchRows, ownerThemeCaps, ownerTiers } from './ownerPortfolio'
import { isCashRow, trackInputs } from './tracking'
import { parsePlanDocument } from './validation'
import { priceSymbolOf } from './volatility'

describe('ownerPortfolio', () => {
  const rows = ownerResearchRows()

  it('13 条持仓 + 1 条现金，成本加现金等于本金 160,000 美元', () => {
    expect(rows).toHaveLength(14)
    const cash = rows.filter(isCashRow)
    expect(cash).toHaveLength(1)
    expect(cash[0].holding).toMatchObject({ currency: 'USD', amount: '30672.48', shares: null })
    const stockCents = rows.filter(r => !isCashRow(r)).reduce((a, r) => a + Math.round(Number(r.holding!.amount) * 100), 0)
    expect(stockCents).toBe(12932752)
    for (const gone of ['owner-btc', 'owner-meta', 'owner-googl', 'owner-panw', 'owner-pltr', 'owner-jbht', 'owner-pdd']) expect(rows.find(r => r.id === gone)).toBeUndefined()
    const totalCents = rows.reduce((a, r) => a + Math.round(Number(r.holding!.amount) * 100), 0)
    expect(totalCents).toBe(OWNER_CAPITAL_USD * 100)
  })

  it('股数 × 成交价 ≈ 成本；人民币市值按 6.7053 折算到分', () => {
    for (const l of OWNER_LINES) expect(Math.abs(Number(l.shares) * Number(l.price) - Number(l.costUsd))).toBeLessThan(0.01)
    const cb = rows.find(r => r.id === 'owner-cb')!
    expect(cb.mark.value).toEqual({ currency: 'CNY', amount: '63873.88' }) // 9525.88 × 6.7053 = 63873.883…
    expect(cb.mark.asOf).toBe('2026-12-10')
  })

  it('形状和批量导入一致：美股都带 instrument，全部可跟踪', () => {
    expect(rows.find(r => r.id === 'owner-goog')!.instrument).toEqual({ market: 'us', code: 'GOOG' })
    // 港股用美国场外 ADR 记账，按美元价格跟踪；公司页指向公司库里的港股条目
    expect(rows.find(r => r.id === 'owner-tcehy')!.instrument).toEqual({ market: 'us', code: 'TCEHY' })
    expect(OWNER_LINES.find(l => l.code === 'SOTGY')!.research).toEqual({ market: 'hk', code: '02382' })
    expect(priceSymbolOf(rows.find(r => r.id === 'owner-cai')!)).toBe('CAI')
    const t = trackInputs(rows)
    expect(t.positions).toHaveLength(13)
    expect(t.noShares).toEqual([])
    expect(t.cashUsd).toBeCloseTo(30672.48, 2)
  })

  it('文档通过计划校验；每个主题上限 20%，现金不设', () => {
    expect(parsePlanDocument(ownerPlanDocument()).ok).toBe(true)
    const caps = ownerThemeCaps()
    expect(caps['精准医疗']).toBe(2000)
    expect(caps['现金']).toBeUndefined()
    expect(Object.keys(caps)).toHaveLength(9)
    expect(rows.find(r => r.id === 'owner-cbrs')!.riskTags).toEqual(['AI趋势·芯片'])
  })

  it('12-14 调整后：股票合计 81%，单只最高 13%，AI 细分合计 37%；实际占比和目标差不到 0.5 个百分点', () => {
    expect(OWNER_LINES.reduce((a, l) => a + l.target, 0)).toBe(81)
    expect(Math.max(...OWNER_LINES.map(l => l.target))).toBe(13)
    expect(OWNER_LINES.filter(l => l.theme.startsWith('AI趋势')).reduce((a, l) => a + l.target, 0)).toBe(37)
    for (const l of OWNER_LINES) expect(Math.abs((Number(l.costUsd) / OWNER_CAPITAL_USD) * 100 - l.target)).toBeLessThan(0.5)
  })

  it('档位按目标大小分组：12–13% / 8% / 5–6% / 4% / 2–3%', () => {
    const tiers = ownerTiers()
    expect(Object.keys(tiers)).toHaveLength(13)
    expect(tiers['owner-avgo']).toEqual({ tier: 1, label: '第一档', target: 13 })
    expect(tiers['owner-goog']).toEqual({ tier: 1, label: '第一档', target: 12 })
    expect(tiers['owner-ntra'].tier).toBe(2)
    expect(tiers['owner-cai']).toEqual({ tier: 3, label: '第三档', target: 5 })
    expect(tiers['owner-cbrs']).toEqual({ tier: 1, label: '第一档', target: 12 })
    expect(tiers['owner-tcehy']).toEqual({ tier: 3, label: '第三档', target: 6 })
    expect(tiers['owner-sotgy']).toEqual({ tier: 5, label: '第五档', target: 3 })
    expect(tiers['owner-rklb']).toEqual({ tier: 5, label: '第五档', target: 2 })
    expect(tiers['owner-cash']).toBeUndefined()
    for (const l of OWNER_LINES) {
      const band = l.target >= 12 ? 1 : l.target >= 8 ? 2 : l.target >= 5 ? 3 : l.target >= 4 ? 4 : 5
      expect(l.tier).toBe(band)
    }
  })
})
