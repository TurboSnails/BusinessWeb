// 作者的模拟持仓：行数、本金合计、现金行与行形状。
import { describe, expect, it } from 'vitest'
import { CHINA_RESERVE, CHINA_OPTIONS, OBSERVATION_ROOM, OWNER_SLOTS, OWNER_CAPITAL_USD, OWNER_LINES, ownerPlanDocument, ownerResearchRows, ownerTiers } from './ownerPortfolio'
import { stressInputs } from './exposure'
import { isCashRow, trackInputs } from './tracking'
import { parsePlanDocument } from './validation'
import { priceSymbolOf } from './volatility'

describe('ownerPortfolio', () => {
  const rows = ownerResearchRows()

  it('10 只证券 + 1 条现金，成本加现金等于本金 160,000 美元', () => {
    expect(rows).toHaveLength(11)
    const cash = rows.filter(isCashRow)
    expect(cash).toHaveLength(1)
    expect(cash[0].holding).toMatchObject({ currency: 'USD', amount: '31872.73', shares: null })
    const stockCents = rows.filter(r => !isCashRow(r)).reduce((a, r) => a + Math.round(Number(r.holding!.amount) * 100), 0)
    expect(stockCents).toBe(12812727)
    for (const gone of ['owner-btc', 'owner-meta', 'owner-googl', 'owner-panw', 'owner-pltr', 'owner-jbht', 'owner-pdd']) expect(rows.find(r => r.id === gone)).toBeUndefined()
    const totalCents = rows.reduce((a, r) => a + Math.round(Number(r.holding!.amount) * 100), 0)
    expect(totalCents).toBe(OWNER_CAPITAL_USD * 100)
  })

  it('股数 × 成交价 ≈ 成本；人民币市值按 6.7061 折算到分', () => {
    for (const l of OWNER_LINES) expect(Math.abs(Number(l.shares) * Number(l.price) - Number(l.costUsd))).toBeLessThan(0.01)
    const cb = rows.find(r => r.id === 'owner-cbrs')!
    expect(cb.mark.value).toEqual({ currency: 'CNY', amount: '160165.27' })
    expect(cb.mark.asOf).toBe('2026-12-16')
  })

  it('形状和批量导入一致：美股都带 instrument，全部可跟踪', () => {
    expect(rows.find(r => r.id === 'owner-goog')!.instrument).toEqual({ market: 'us', code: 'GOOG' })
    expect(priceSymbolOf(rows.find(r => r.id === 'owner-slv')!)).toBe('SLV')
    const t = trackInputs(rows)
    expect(t.positions).toHaveLength(10)
    expect(t.noShares).toEqual([])
    expect(Object.fromEntries(t.positions.map(p => [p.symbol, p.shares]))).toEqual({
      AVGO: 26, MRVL: 39, CBRS: 188, TSM: 47, NTRA: 74, AXP: 38, GOOG: 23, MSFT: 11, RKLB: 293, SLV: 294,
    })
    expect(t.cashUsd).toBeCloseTo(31872.73, 2)
    const freeCash = t.cashUsd - CHINA_RESERVE.budgetUsd
    expect(freeCash).toBeCloseTo(15872.73, 2)
    expect(freeCash / OWNER_CAPITAL_USD).toBeLessThan(.10)
  })

  it('白银有行情时用 SLV，上市前不拿美股宽基代替', () => {
    const slv = rows.find(r => r.id === 'owner-slv')!
    expect(slv.exposure).toMatchObject({ market: 'other', sector: '贵金属' })
    expect(stressInputs(ownerPlanDocument()).find(r => r.name === slv.label)?.proxy).toBeNull()
  })

  it('文档通过计划校验；风险分组保留', () => {
    expect(parsePlanDocument(ownerPlanDocument()).ok).toBe(true)
    expect(rows.find(r => r.id === 'owner-cbrs')!.riskTags).toEqual(['AI趋势·芯片'])
  })

  it('八个已配置仓位合计十只证券，另一个中概股仓位待选，观察室不进入收益', () => {
    expect(OWNER_SLOTS.map(s => s.label)).toEqual(['定制芯片', '加速芯片', '半导体制造', 'AI 医疗应用', '金融', 'AI 云', '航天', '白银'])
    expect(OWNER_LINES.map(l => l.code)).toEqual(['AVGO', 'MRVL', 'CBRS', 'TSM', 'NTRA', 'AXP', 'GOOG', 'MSFT', 'RKLB', 'SLV'])
    expect(CHINA_RESERVE).toMatchObject({ tier: 2, target: 10, budgetUsd: 16000 })
    expect(OWNER_SLOTS.reduce<number>((sum, s) => sum + s.target, CHINA_RESERVE.target)).toBeCloseTo(91)
    expect(CHINA_OPTIONS.map(l => l.code)).toEqual(['00700', '00981', '02382', 'PDD'])
    expect(OBSERVATION_ROOM.map(l => l.code)).toEqual(['CB', 'CAI', 'INTC', 'LEN', 'SOFI'])
    expect(OWNER_LINES.reduce((a, l) => a + l.target, 0)).toBeCloseTo(81)
    expect(OWNER_LINES.filter(l => l.theme === 'AI趋势·芯片').reduce((a, l) => a + l.target, 0)).toBeCloseTo(35)
    for (const l of OWNER_LINES) {
      const remainder = OWNER_CAPITAL_USD * l.target / 100 - Number(l.costUsd)
      expect(remainder).toBeGreaterThanOrEqual(0)
      expect(remainder).toBeLessThan(Number(l.price))
    }
  })

  it('同档整仓等权，中概股按第二档预留，第三档每仓 11,200 美元', () => {
    const slots = [...OWNER_SLOTS, CHINA_RESERVE]
    for (const [tier, count, target] of [[1, 2, 15], [2, 4, 10], [3, 3, 7]]) {
      const peers = slots.filter(s => s.tier === tier)
      expect(peers).toHaveLength(count)
      expect(peers.map(s => s.target)).toEqual(Array(count).fill(target))
    }
    expect(slots.filter(s => s.tier === 3).map(s => OWNER_CAPITAL_USD * s.target / 100)).toEqual([11200, 11200, 11200])
  })

  it('先对整仓定档，再拆分定制芯片与 AI 云的预算，CBRS 只按手动目标入账', () => {
    const tiers = ownerTiers()
    expect(Object.keys(tiers)).toHaveLength(10)
    expect(tiers['owner-cbrs']).toEqual({ tier: 1, label: '第一档', target: 15, slot: '加速芯片' })
    expect(OWNER_SLOTS.find(s => s.label === '加速芯片')).toMatchObject({ halfKelly: 0, manualTier: 1 })
    expect(OWNER_SLOTS[0]).toMatchObject({ tier: 2, target: 10, manualTier: 2 })
    expect(tiers['owner-tsm']).toMatchObject({ tier: 2, target: 10 })
    expect(tiers['owner-avgo']).toMatchObject({ tier: 2, target: 6 })
    expect(tiers['owner-mrvl']).toMatchObject({ tier: 2, target: 4 })
    expect(tiers['owner-goog']).toMatchObject({ tier: 3, target: 3.85 })
    expect(tiers['owner-msft']).toMatchObject({ tier: 3, target: 3.15 })
    expect(tiers['owner-ntra'].tier).toBe(1)
    expect(tiers['owner-rklb'].tier).toBe(2)
    expect(tiers['owner-cash']).toBeUndefined()
    for (const s of OWNER_SLOTS) {
      expect(s.members.reduce((a, m) => a + m.portion, 0)).toBe(100)
      expect(s.lines.reduce((a, l) => a + l.target, 0)).toBeCloseTo(s.target)
    }
  })
})
