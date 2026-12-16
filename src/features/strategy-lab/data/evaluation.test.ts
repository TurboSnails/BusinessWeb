import { expect, it } from 'vitest'
import { comparisons, evaluation } from './evaluation'
import { BASKET_ENTRIES } from './library-baskets'
import { OBJECTIVE } from './objective-rescore'
import { hasMinus } from './grade'

it('第二对照与持有使用同一收益、回撤和护栏规则，缺数据单列', () => {
  expect(comparisons).toEqual({ both: 19, holdOnly: 12, unknown: 28 })
  for (const c of OBJECTIVE.candidates) {
    const b = c.comparison
    if (!b) continue
    expect(b.dR).toBeCloseTo(c.cagr - b.cagr, 1)
    expect(b.dD).toBeCloseTo(Math.abs(c.mdd) - Math.abs(b.mdd), 1)
    expect(b.pass).toBe(b.dR > b.dD && b.dR >= -OBJECTIVE.guardrailPp)
  }
})

it('反证优先于高 DSR 或此前确认，前推登记与判定分开', () => {
  const entry = (id: string) => BASKET_ENTRIES.find(e => e.rank.id === id)!
  const hk = entry('l098').rank
  expect(hasMinus(hk)).toBe(false)
  expect(hasMinus({ ...hk, objRef: { study: 'L-098', key: 'C1' } })).toBe(true)
  const rank = entry('sellmay').rank
  expect(hasMinus({ ...rank, evidence: { ...rank.evidence!, dsr: 0.9, confirmed: '早期复核' } })).toBe(true)
  expect(entry('l117').rank.status).toContain('已登记，待判定')
  expect(evaluation(entry('l004')).decision).toBe('补充回测，原评级不变')
  expect(evaluation(entry('l092')).decision).toBe('未通过筛选')
})
