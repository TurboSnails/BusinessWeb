import { describe, expect, it } from 'vitest'
import previous from '../../public/research/adr-2026-10-07/previous.json'
import audit from '../../public/research/adr-2026-10-07/audit.json'
import valuation from '../../public/research/adr-valuation-2026-10-20/valuation.json'
import snapshot from './companyMarketSnapshot.json'
import { adrValuationDetails } from './details/adrValuation'
import { parseDetails } from './detailParser'
import { scenarioPriceText } from './scenarioPrice'

const usd = (text?: string) => {
  if (!text || text.includes('[MISSING]')) return null
  const match = text.match(/US\$([\d,.]+)/)
  return match ? Number(match[1].replace(/,/g, '')) : null
}

describe('ADR 2026-10-20 valuation overlay', () => {
  const actual = parseDetails(adrValuationDetails)
  const codes = (previous as { companies: Array<{ code: string }> }).companies.map(({ code }) => code)
  const auditRow = Object.fromEntries((audit as { companies: Array<{ code: string; rating: string; judgment: string }> }).companies.map(r => [r.code, r]))
  const cyclical = new Set(
    (valuation as { companies: Array<{ code: string; cyclical: boolean }> }).companies.filter(c => c.cyclical).map(c => c.code),
  )

  it('covers the 66 reviewed companies and excludes SOFI', () => {
    expect(codes).toHaveLength(66)
    expect(Object.keys(actual).sort()).toEqual(codes.map(c => `adr:${c}`).sort())
    expect(actual['adr:SOFI']).toBeUndefined()
  })

  it('recomputes ratio and rating from the published scenario prices', () => {
    for (const code of codes) {
      const key = `adr:${code}`
      const item = actual[key]
      const scenarios = item.scenarios!
      expect(scenarios.map(s => s.name), key).toEqual(['悲观', '基准', '乐观'])
      expect(scenarios.every(s => s.prob?.includes('[MISSING]')), key).toBe(true)
      expect(item.headline, key).toContain('（估值初稿，未认证）')
      expect(item.headline, key).toContain('不构成买卖建议')
      // 口径行须讲清时点、非保底与评级对价格的敏感性（页面「口径与陷阱」展示，2026-10-20 差距分析建议 1）
      const notes = (item.pitfalls ?? []).join('\n')
      expect(notes, key).toContain('不是今日 DCF 价值，也不是 12 个月目标价')
      expect(notes, key).toContain('悲观价不是最低价，不代表最大损失')
      expect(notes, key).toContain('评级每个工作日随价格按规则重算')
      expect(item.headline, key).toContain(auditRow[code].judgment)
      expect(item.headline!.startsWith(item.rating!), key).toBe(true)
      expect(item.discipline?.invalid, key).toBeTruthy()

      const P = (snapshot as Record<string, { price: number }>)[key].price
      expect(Number(item.ratioNote!.match(/现价 US\$([\d,.]+)/)?.[1].replace(/,/g, '')), key).toBe(P)
      const [bear, base, bull] = scenarios.map(s => usd(scenarioPriceText(s.price)))
      const numeric = bear !== null && base !== null && bull !== null
      const loss = scenarios[0].assumption.includes('TTM EPS 为负')
      const pitfalls = (item.pitfalls ?? []).join('\n')
      const flagged = pitfalls.includes('数据不稳定标记') || (numeric && bear! >= P)
      if (!numeric) {
        for (const s of scenarios) expect(scenarioPriceText(s.price), key).toContain('[MISSING]')
        expect(item.ratioNote, key).toContain('[MISSING]')
      } else {
        const ratio = bear! < P && P < base! ? (base! - P) / (P - bear!) : null
        const shown = item.ratioNote!.match(/= (-?[\d.]+):1/)
        // 现价与悲观价/基准价相差不到 1 美分时，四舍五入可能把价格翻到边界另一侧（2026-11-12 STNE：
        // 发布值 4899.85:1、复算判为不适用），此时只校验评级，不校验赔率是否显示
        const onEdge = Math.abs(P - bear!) <= 0.01 || Math.abs(base! - P) <= 0.01
        // 发布的 ratio 用未四舍五入价格，复算用已四舍五入价格，允许最后一位小数差
        if (onEdge) { /* 边界：赔率是否显示取决于未四舍五入的价格 */ }
        else if (ratio !== null) {
          const denominator = P - bear!
          const rounding = Math.abs(base! - P) * 0.005 / (denominator * denominator)
            + Math.abs(base! - bear!) * 0.005 / denominator
          expect(Math.abs(Number(shown?.[1]) - ratio), key).toBeLessThanOrEqual(0.005 + rounding)
        } else expect(shown, key).toBeNull()
      }

      let expected: string
      if (loss) expected = auditRow[code].rating === '等待证据' ? '回避' : '观察'
      else if (!numeric || flagged) expected = '观察'
      else {
        const ratio = bear! < P && P < base! ? (base! - P) / (P - bear!) : null
        if (ratio === null || ratio < 1 || ratio > 8) expected = '观察'
        else expected = cyclical.has(code) ? '观察' : '条件关注' // ratio ≥2 也只有一套倍数方法，封顶条件关注
      }
      // 专题笔记给出的评级可以覆盖价格规则，但结论与口径行都必须写明规则结果（目前只有 ONC）
      const noted = item.headline!.match(/专题笔记评级（[\d-]+）：(\S+?)，.*价格规则结果为(\S+?)（/)
      if (noted) {
        expect(noted[2], key).toBe(expected)
        expect(pitfalls, key).toContain(`价格规则结果为${expected}`)
        expected = noted[1]
      }
      expect(item.rating, `${key}: ${item.ratioNote}`).toBe(expected)
    }
    const rated = Object.values(actual).map(c => c.rating)
    expect(rated.every(r => r !== '优先关注')).toBe(true)
  })
})
