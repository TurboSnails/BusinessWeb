// 两本账：每只持仓都定了账本和理由，按账本汇总。
import { describe, expect, it } from 'vitest'
import { OWNER_LINES } from './ownerPortfolio'
import { OWNER_THESES, bookTotals } from './ownerTheses'

describe('ownerTheses', () => {
  it('每只持仓都有账本、理由和检查条件，没有多余的代码', () => {
    for (const l of OWNER_LINES) {
      const t = OWNER_THESES[l.code]
      expect(t, l.code).toBeDefined()
      expect(t.thesis.length, l.code).toBeGreaterThan(10)
      expect(t.check.length, l.code).toBeGreaterThan(10)
    }
    const codes = new Set(OWNER_LINES.map(l => l.code))
    for (const code of Object.keys(OWNER_THESES)) expect(codes.has(code), code).toBe(true)
  })

  it('两本账加起来等于已配置目标', () => {
    const t = bookTotals(OWNER_LINES)
    expect(t.swing).toBe(7)
    expect(t.long + t.swing).toBeCloseTo(OWNER_LINES.reduce((a, l) => a + l.target, 0))
  })

  it('两本账独立汇总', () => {
    expect(bookTotals([{ code: 'X', target: 5 }], { X: { book: 'swing', thesis: '', check: '' } })).toEqual({ long: 0, swing: 5 })
  })
})
