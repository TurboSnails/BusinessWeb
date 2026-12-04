import { describe, expect, it } from 'vitest'
import { authorMultiple, byokShare, leaderRuns, originOf, originShares } from './openrouter'
import type { OPENROUTER } from './series'

const file = {
  meta: { retrievedAt: '2026-12-01', sourceUrl: 'https://openrouter.ai/rankings', api: [], archives: [] },
  totals: [
    { week: '2026-01-05', tokens: 100, vintage: 'api:x' },
    { week: '2026-01-12', tokens: 200, vintage: 'api:x', organic: 150 },
  ],
  authors: [
    { week: '2026-01-05', vintage: 'api:x', tokens: { anthropic: 50, deepseek: 20, 'meta-llama': 10, others: 20 } },
    { week: '2026-01-12', vintage: 'api:x', tokens: { anthropic: 40, deepseek: 120, others: 40 } },
    { week: '2026-01-19', vintage: 'api:x', tokens: { anthropic: 30, deepseek: 150, others: 20 } },
  ],
} as unknown as typeof OPENROUTER

describe('OpenRouter 换算', () => {
  it('按来源分组，没进前 9 的归「其他」', () => {
    expect(originOf('deepseek')).toBe('china')
    expect(originOf('anthropic')).toBe('usClosed')
    expect(originOf('unknown-lab')).toBe('other')
    const [w1] = originShares(file)
    expect(w1).toMatchObject({ usClosed: 50, china: 20, openWest: 10, other: 20 })
  })

  it('第一名连成段，不算「其他」', () => {
    expect(leaderRuns(file).map(r => [r.key, r.weeks])).toEqual([['anthropic', 1], ['deepseek', 2]])
    expect(leaderRuns(file)[1].peakShare).toBeCloseTo(75)
  })

  it('绝对量倍数与 BYOK 比例', () => {
    expect(authorMultiple('deepseek', '2026-01-05', '2026-01-19', file)).toBeCloseTo(7.5)
    expect(authorMultiple('meta-llama', '2026-01-05', '2026-01-19', file)).toBeUndefined()
    expect(byokShare(file)).toEqual({ week: '2026-01-12', share: 0.25 })
  })
})
