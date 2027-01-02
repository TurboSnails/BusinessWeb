import { expect, it } from 'vitest'
import { comparisonGroup, comparisonText, comparisons, evaluation } from './evaluation'
import { BASKET_ENTRIES } from './library-baskets'
import { findCandidate, OBJECTIVE, OBJECTIVE_RAW } from './objective-rescore'
import { hasMinus } from './grade'

it('第二对照与持有使用同一收益、回撤和护栏规则，缺数据单列', () => {
  expect(comparisons).toEqual({ both: 22, holdOnly: 18, unknown: 16 })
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
  for (const dsr of [NaN, Infinity, -0.01, 1.01]) {
    expect(hasMinus({ ...hk, evidence: { ...hk.evidence!, dsr, confirmed: '   ' } })).toBe(true)
  }
  const rank = entry('sellmay').rank
  expect(hasMinus({ ...rank, evidence: { ...rank.evidence!, dsr: 0.9, confirmed: '早期复核' } })).toBe(true)
  expect(entry('l117').rank.status).toContain('已登记，待判定')
  expect(evaluation(entry('l004')).decision).toBe('补充回测，原评级不变')
  expect(evaluation(entry('l092')).decision).toBe('未通过筛选')
})


it('换池只比较同币种、同一窗口的被动基准和本池等权，原登记和原审计保留', () => {
  expect(findCandidate('L-099', 'C1')).toMatchObject({
    hold: { label: '持有 SPY', cagr: 10.72 }, status: 'guard',
    comparison: { label: '美元池五只等权', cagr: 9.27, dR: -1.57, pass: false },
  })
  const cn = findCandidate('L-099', 'C2')
  expect(cn).toMatchObject({
    hold: { label: '持有沪深 300 全收益', cagr: 9.03 }, verdict: '不通过',
    comparison: { kind: 'equalWeight', cagr: 6.81, mdd: -41.99, dR: 2.9, dD: -2.43, pass: true },
  })
  expect(comparisonText(cn)).toContain('人民币池四只等权')
  expect(OBJECTIVE_RAW.candidates.find(c => c.study === 'L-099' && c.key === 'C2')?.comparison?.cagr).toBe(9.03)
  for (const c of OBJECTIVE.candidates) {
    if (c.comparison) expect([c.comparison.cagr, c.comparison.mdd], c.study + c.key).not.toEqual([c.hold.cagr, c.hold.mdd])
  }
})

it('港股降仓的满仓盈富和同平均仓位各自归位，留出否决不变', () => {
  const hk = findCandidate('L-058', 'C1')
  expect(hk).toMatchObject({ hold: { label: '满仓持有盈富 B100' }, dR: 0.34, dD: -13.34,
    comparison: { kind: 'exposure', dR: -0.21, dD: -6.37 } })
  expect(hk.controlNote).toContain('留出否决')
  expect(hk.controlNote).toContain('−0.89 / −3.12')
  expect(hk.controlNote).toContain('+1.40 / +2.28')
})

it('L-157 V5 只覆盖审计列出的三个候选，保留同权重主基准', () => {
  for (const [id, key, dR, dD] of [
    ['L-102', 'C1', -1.91, 0.26], ['L-106', 'C1', -3.17, 1.15], ['L-106', 'C2', -3.51, -3.38],
  ] as const) {
    const c = findCandidate(id, key)
    expect(c.comparison).toMatchObject({ kind: 'market', label: '标普 500（人民币）', pass: false, dR, dD })
    expect(c.hold).toEqual(OBJECTIVE_RAW.candidates.find(o => o.study === id && o.key === key)?.hold)
    expect(comparisonGroup(c)).toBe('holdOnly')
  }
  expect(findCandidate('L-102', 'C2').comparison).toBeUndefined()
  expect(comparisonGroup(findCandidate('L-117', 'C2'))).toBeNull()
  expect(comparisonGroup(findCandidate('L-092', 'C1'))).toBe('both')
  expect(comparisonGroup(findCandidate('L-092', 'C2'))).toBe('holdOnly')
  expect(comparisonGroup(findCandidate('L-098', 'C2'))).toBe('unknown')
})
