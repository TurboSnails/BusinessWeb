// 两本账：每只持仓都定了账本和理由，波段不超上限；主题超限的汇总。
import { describe, expect, it } from 'vitest'
import { OWNER_LINES } from './ownerPortfolio'
import { OWNER_SWING_CAP_PCT, OWNER_THESES, bookTotals, themesOverCap } from './ownerTheses'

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

  it('波段合计不超过上限；两本账加起来等于股票目标', () => {
    const t = bookTotals(OWNER_LINES)
    expect(t.swing).toBeLessThanOrEqual(OWNER_SWING_CAP_PCT)
    expect(t.long + t.swing).toBe(OWNER_LINES.reduce((a, l) => a + l.target, 0))
  })

  it('themesOverCap 只列超上限的主题，按合计从大到小', () => {
    const lines = [{ theme: 'a', target: 13 }, { theme: 'a', target: 12 }, { theme: 'b', target: 21 }, { theme: 'c', target: 20 }]
    expect(themesOverCap(lines, 20)).toEqual([{ theme: 'a', total: 25 }, { theme: 'b', total: 21 }])
    expect(bookTotals([{ code: 'X', target: 5 }], { X: { book: 'swing', thesis: '', check: '' } })).toEqual({ long: 0, swing: 5 })
  })
})
