import { describe, expect, it } from 'vitest'
import { compositeFixture } from '../macro-posture/composite/fixture'
import { combinedStrategyFixture } from '../combined-strategy/fixture'
import { tacticalWatch } from '../combined-strategy/watch'
import type { CompositeFile, TierId } from '../macro-posture/composite/types'
import { monthEndHeadline, monthEndOutlook, officialTier, type LoadedStrategy } from './decisionMonthEnd'

const NOW = new Date('2026-12-22T04:00:00Z')
const MTD = { month: '2026-12', days: 15, remaining: 7, average: 7204, prior9: 7383, sma10: 7365, threshold: 7767.5, below: true,
  lastClose: { date: '2026-12-21', value: 7349.2 }, source: '', display: '' }

function file(edit: (f: CompositeFile) => void = () => {}, asOf = '2026-12-21') {
  const f = Object.assign(compositeFixture(), {
    schemaVersion: 1, source: [{ id: 'x', url: null, fetchedAt: null }], asOf, generatedAt: '2026-12-22T03:00:00Z',
    frequency: 'daily', expectedLagDays: 5, calendar: 'us', units: {}, currency: null, status: 'complete',
  })
  f.current.final = { ...f.current.final, tier: 'lean-offense', equityShare: 0.85 }
  f.current.driver = 'macro'
  f.current.tactical = { ...f.current.tactical, below: false, mtd: structuredClone(MTD) }
  edit(f)
  return f
}

describe('月底换档提示', () => {
  it('有降档风险：写出从多少到多少、触发点位、剩余交易日，档位与 tacticalWatch 一致', () => {
    const f = file()
    const out = monthEndOutlook(f, 'lean-offense', NOW)
    expect(out).toMatchObject({ status: 'change', direction: 'down', to: 'neutral', remaining: 7, asOf: '2026-12-21' })
    if (out.status !== 'change') return
    expect(monthEndHeadline(out)).toBe('月底可能从 85% 调到 70%')
    expect(monthEndHeadline(out, 60)).toBe('月底可能从 51% 调到 42%')
    expect(out.condition).toContain('剩余 7 个交易日标普均价低于 7,768 点')
    expect(tacticalWatch(f)!.text).toContain('中性（股票 70%）')
  })

  it('无风险：门槛离最新收盘还远，不提示换档', () => {
    const f = file(x => { x.current.tactical.mtd = { ...MTD, below: false, threshold: 6000 } })
    expect(monthEndOutlook(f, 'lean-offense', NOW)).toMatchObject({ status: 'steady', remaining: 7 })
  })

  it('月中预估档高于正式档、或均线条件解除时提示升档', () => {
    const calm = { ...MTD, below: false, threshold: 6000 }
    const higher = file(x => { x.current.final.tier = 'offense'; x.current.tactical.mtd = calm })
    expect(monthEndOutlook(higher, 'lean-offense', NOW)).toMatchObject({ status: 'change', direction: 'up', to: 'offense' })
    const recovering = file(x => {
      x.current.final.tier = 'neutral'; x.current.driver = 'tactical'; x.current.tactical.below = true; x.current.tactical.mtd = calm
    })
    expect(monthEndOutlook(recovering, 'neutral', NOW)).toMatchObject({ direction: 'up', to: 'lean-offense' })
  })

  it('过期、缺失、跨月或没有正式档位都不下结论', () => {
    const cases: [CompositeFile | null, TierId | null, Date][] = [
      [null, 'lean-offense', NOW], [file(), null, NOW],
      [file(undefined, '2026-12-01'), 'lean-offense', NOW],
      [file(x => { delete x.current.tactical.mtd }), 'lean-offense', NOW],
      [file(x => { x.current.tactical.mtd!.lastClose.date = '2026-12-14' }), 'lean-offense', NOW],
      [file(), 'lean-offense', new Date('2027-01-02T15:00:00Z')],
      [compositeFixture(), 'lean-offense', NOW],
    ]
    for (const [f, tier, now] of cases) expect(monthEndOutlook(f, tier, now).status).toBe('unknown')
    expect(monthEndOutlook(file(x => { x.current.tactical.mtd!.remaining = 0 }), 'lean-offense', NOW).status).toBe('closed')
  })

  it('正式档位只认上月底定的、未过期的', () => {
    const data = combinedStrategyFixture()
    data.current.official = { month: '2026-11', tier: 'lean-offense', previousTier: 'lean-offense' }
    const freshness = { stale: false, partial: false } as LoadedStrategy['freshness']
    expect(officialTier({ data, freshness }, '2026-12-22')).toBe('lean-offense')
    expect(officialTier({ data, freshness }, '2027-01-06')).toBeNull()
    expect(officialTier({ data, freshness: { ...freshness!, stale: true } }, '2026-12-22')).toBeNull()
    expect(officialTier(null, '2026-12-22')).toBeNull()
  })
})
