// 作者持仓的估值：单只市盈率、综合市盈率（亏损计入 / 只算盈利）、相对标普 500，以及真实数据文件覆盖全部持仓。
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { OWNER_LINES } from './ownerPortfolio'
import { buildValuationRows, compositePe, daysUntil, parseOwnerValuation, peOf, premiumVs, type OwnerValuationFile } from './ownerValuation'

const file = (items: OwnerValuationFile['items']): OwnerValuationFile => ({
  schemaVersion: 1,
  generatedAt: '2026-12-14T08:00:00Z',
  asOf: '2026-12-14',
  items,
  spx: { trailing: 25, forward: 20, trailingAsOf: '2026-12-13', forwardAsOf: '2026-12-13', updated: '2026-12-13' },
})

describe('ownerValuation', () => {
  it('peOf：盈利为正给倍数，≤0 记亏损，缺数据为 null', () => {
    expect(peOf(100, 4)).toEqual({ kind: 'pe', value: 25 })
    expect(peOf(100, -1)).toEqual({ kind: 'loss' })
    expect(peOf(100, 0)).toEqual({ kind: 'loss' })
    expect(peOf(null, 4)).toBeNull()
    expect(peOf(100, null)).toBeNull()
  })

  it('综合市盈率 = Σ市值 ÷ Σ盈利；亏损计入会抬高，只算盈利口径排除亏损股', () => {
    const lines = [
      { code: 'A', shares: '10' }, // 市值 1000，盈利 50 → 20×
      { code: 'B', shares: '10' }, // 市值 1000，盈利 100 → 10×
      { code: 'C', shares: '10' }, // 市值 1000，盈利 −50
    ]
    const f = file({
      A: { status: 'ok', price: 100, trailingEps: 5, forwardEps: 10 },
      B: { status: 'ok', price: 100, trailingEps: 10, forwardEps: 10 },
      C: { status: 'ok', price: 100, trailingEps: -5, forwardEps: null },
    })
    const t = compositePe(lines, f, 'trailingEps')
    expect(t.all).toBeCloseTo(3000 / 100, 6)
    expect(t.profitable).toBeCloseTo(2000 / 150, 6)
    expect(t.coverage).toBe(1)
    expect(t.profitableShare).toBeCloseTo(2 / 3, 6)
    const fw = compositePe(lines, f, 'forwardEps')
    expect(fw.all).toBeCloseTo(2000 / 200, 6)
    expect(fw.coverage).toBeCloseTo(2 / 3, 6)
    expect(premiumVs(t.all, 25)).toBeCloseTo(0.2, 6)
    expect(premiumVs(null, 25)).toBeNull()
  })

  it('盈利合计为负时综合市盈率为 null', () => {
    const f = file({ A: { status: 'ok', price: 10, trailingEps: -1 } })
    expect(compositePe([{ code: 'A', shares: '1' }], f, 'trailingEps').all).toBeNull()
  })

  it('buildValuationRows：权重按现价市值，缺价的行权重为 null', () => {
    const rows = buildValuationRows(
      [{ code: 'A', name: 'a', shares: '1' }, { code: 'B', name: 'b', shares: '3' }, { code: 'X', name: 'x', shares: '5' }],
      file({ A: { status: 'ok', price: 100, trailingEps: 5 }, B: { status: 'ok', price: 100, trailingEps: -1, nextEarnings: '2027-01-28', nextEarningsEstimate: true } }),
    )
    expect(rows.map(r => r.weight)).toEqual([0.25, 0.75, null])
    expect(rows[1]).toMatchObject({ trailing: { kind: 'loss' }, nextEarnings: '2027-01-28', nextEarningsEstimate: true })
    expect(rows[2].status).toBe('missing')
    expect(daysUntil('2027-01-28', '2026-12-14')).toBe(45)
  })

  it('parse：形状不对返回 null，坏字段清成 null', () => {
    expect(parseOwnerValuation(null)).toBeNull()
    expect(parseOwnerValuation({ schemaVersion: 2 })).toBeNull()
    const p = parseOwnerValuation({ schemaVersion: 1, generatedAt: 'x', asOf: '2026-12-14', items: { A: { status: 'ok', price: -1, trailingEps: 'x', nextEarnings: '1/2' } }, spx: { trailing: 'x' } })
    expect(p?.items.A).toMatchObject({ status: 'ok', price: null, trailingEps: null, nextEarnings: null })
    expect(p?.spx).toBeNull()
  })

  it('真实数据文件覆盖全部持仓，标普 500 两个读数都在', () => {
    const real = parseOwnerValuation(JSON.parse(readFileSync('public/data/owner-valuation.json', 'utf8')))
    expect(real).not.toBeNull()
    for (const l of OWNER_LINES.filter(l => !l.kind)) expect(real!.items[l.code], l.code).toBeDefined()
    expect(real!.spx?.trailing).toBeGreaterThan(5)
    expect(real!.spx?.forward).toBeGreaterThan(5)
  })
})
