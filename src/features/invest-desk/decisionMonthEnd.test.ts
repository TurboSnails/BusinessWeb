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
    expect(monthEndHeadline(out)).toBe('按月调整的那 40%，股票月底很可能从 85% 降到 70%')
    expect(monthEndHeadline(out, 60)).toBe('按月调整的那 40%，股票月底很可能从 51% 降到 42%')
    expect(out.condition).toContain('平均要再涨约 5.7% 才能避免')
    expect(out.condition).toContain('剩余 7 个交易日标普均价低于 7,768 点')
    expect(out.line).toEqual({ close: 7349.2, threshold: 7767.5, remaining: 7 })
    expect(tacticalWatch(f)!.text).toContain('中性（按月调整的钱里股票放 70%）')
  })

  it('措辞：离触发线不到 5%、剩余天数多、或还牵涉宏观改档时，只说「可能」', () => {
    const headline = (edit: (f: CompositeFile) => void) => {
      const out = monthEndOutlook(file(edit), 'lean-offense', NOW)
      return out.status === 'change' ? monthEndHeadline(out) : out.status
    }
    expect(headline(x => { x.current.tactical.mtd!.threshold = 7500 })).toBe('按月调整的那 40%，股票月底可能从 85% 降到 70%')
    expect(headline(x => { x.current.tactical.mtd!.remaining = 15 })).toBe('按月调整的那 40%，股票月底可能从 85% 降到 70%')
    expect(headline(x => { x.current.final.tier = 'neutral' })).toMatch(/^按月调整的那 40%，股票月底可能从 85% 降到/)
  })

  it('无风险：门槛离最新收盘还远，不提示换档', () => {
    const f = file(x => { x.current.tactical.mtd = { ...MTD, below: false, threshold: 6000 } })
    expect(monthEndOutlook(f, 'lean-offense', NOW)).toMatchObject({ status: 'steady', remaining: 7 })
  })

  it('月中预估档高于正式档、或均线条件解除时提示升档', () => {
    const calm = { ...MTD, below: false, threshold: 6000 }
    const higher = file(x => { x.current.final.tier = 'offense'; x.current.tactical.mtd = calm })
    expect(monthEndOutlook(higher, 'lean-offense', NOW)).toMatchObject({ status: 'change', direction: 'up', to: 'offense', line: null })
    const recovering = file(x => {
      x.current.final.tier = 'neutral'; x.current.driver = 'tactical'; x.current.tactical.below = true; x.current.tactical.mtd = calm
    })
    expect(monthEndOutlook(recovering, 'neutral', NOW)).toMatchObject({ direction: 'up', to: 'lean-offense' })
  })

  it('当日读数不完整或尚未生成时，不能给出月末降档预估', () => {
    for (const patch of [{ status: 'partial' }, { generatedAt: '2026-12-22T04:01:00Z' }]) {
      expect(monthEndOutlook({ ...file(), ...patch }, 'lean-offense', NOW).status).toBe('unknown')
    }
  })

  it('过期、缺失、跨月或没有正式档位都不下结论', () => {
    const cases: [CompositeFile | null, TierId | null, Date][] = [
      [null, 'lean-offense', NOW], [file(), null, NOW],
      [file(undefined, '2026-12-01'), 'lean-offense', NOW],
      [file(x => { delete x.current.tactical.mtd }), 'lean-offense', NOW],
      [file(x => { x.current.tactical.mtd!.lastClose.date = '2026-12-14' }), 'lean-offense', NOW],
      [compositeFixture(), 'lean-offense', NOW],
    ]
    for (const [f, tier, now] of cases) expect(monthEndOutlook(f, tier, now).status).toBe('unknown')
    expect(monthEndOutlook(file(x => { x.current.tactical.mtd!.remaining = 0 }), 'lean-offense', NOW).status).toBe('closed')
  })

  it.each(['27', '28', '29'])('数据停在 12-21、今天 12-%s：不判断，写明停在哪天，不影响正式档位', d => {
    const now = new Date(`2026-12-${d}T15:00:00Z`)
    expect(monthEndOutlook(file(), 'lean-offense', now)).toEqual({ status: 'unknown', reason: '标普的收盘价停在 2026-12-21' })
  })

  it('宏观预估已降到中性、均线又触发：两档分别写明来源，守住均线也按宏观降一档', () => {
    const out = monthEndOutlook(file(x => { x.current.final.tier = 'neutral' }), 'lean-offense', NOW)
    expect(out).toMatchObject({ status: 'change', direction: 'down', to: 'lean-defense' })
    if (out.status !== 'change') return
    expect(out.condition).toMatch(/^宏观预估已从偏进攻降到中性，这部分不取决于均线。均线条件若触发，再降一档到偏防守。/)
    expect(out.condition).toContain('低于 7,768 点')
    expect(out.condition).toContain('若月底均价回到均线上方，则按宏观预估定为中性')
  })

  it('宏观预估升到进攻、均线触发：互相抵消，写明回到均线上方会升到进攻', () => {
    const out = monthEndOutlook(file(x => { x.current.final.tier = 'offense' }), 'lean-offense', NOW)
    expect(out.status).toBe('steady')
    if (out.status !== 'steady') return
    expect(out.offset).toMatch(/^宏观预估已从偏进攻升到进攻.*均线条件若触发，会降一档到偏进攻/)
    expect(out.offset).toContain('回到均线上方，则按宏观预估定为进攻')
    expect(out.offset).toContain('月底仍为偏进攻')
  })

  it('月初没有首个收盘算正常；首个收盘应到而未到才算停更', () => {
    const old = file(undefined, '2026-12-31')
    old.current.tactical.mtd!.lastClose.date = '2026-12-31'
    const none = file(x => { delete x.current.tactical.mtd }, '2026-12-31')
    for (const f of [old, none]) expect(monthEndOutlook(f, 'lean-offense', new Date('2027-01-03T15:00:00Z'))).toEqual({ status: 'pending' })
    expect(monthEndOutlook(old, 'lean-offense', new Date('2027-01-05T15:00:00Z')).status).toBe('unknown')
  })

  it('正式档位只认上月底定的、未过期的', () => {
    const data = combinedStrategyFixture({ generatedAt: '2026-12-01T06:00:00Z' })
    data.current.official = { month: '2026-11', tier: 'lean-offense', previousTier: 'lean-offense' }
    const freshness = { stale: false, partial: false } as LoadedStrategy['freshness']
    expect(officialTier({ data, freshness }, '2026-12-22')).toBe('lean-offense')
    expect(officialTier({ data, freshness }, '2027-01-06')).toBeNull()
    expect(officialTier({ data, freshness: { ...freshness!, stale: true } }, '2026-12-22')).toBeNull()
    expect(officialTier(null, '2026-12-22')).toBeNull()
  })
})

it('均线与信用修复可同时变动，优先采用计算器的两种结果', () => {
  const f = file(x => {
    x.current.final.tier = 'neutral'
    x.current.tactical.mtd!.tiers = { above: 'neutral', below: 'defense' }
  })
  expect(tacticalWatch(f)?.text).toContain('30%')
  expect(monthEndOutlook(f, 'neutral', NOW)).toMatchObject({ to: 'defense' })
  f.current.final.tier = 'defense'
  f.current.tactical.below = true
  f.current.tactical.mtd!.below = false
  expect(monthEndOutlook(f, 'defense', NOW)).toMatchObject({ to: 'neutral' })
})

it('月底收盘已过且数据迟到，说等该日收盘；盘前仍按已有读数', () => {
  const f = file(x => {
    Object.assign(x.current.tactical.mtd!, { remaining: 1, lastClose: { date: '2026-12-30', value: 7318 } })
  }, '2026-12-30')
  expect(monthEndOutlook(f, 'lean-offense', new Date('2026-12-31T20:30Z')).status).toBe('change')
  expect(monthEndOutlook(f, 'lean-offense', new Date('2026-12-31T21:05Z'))).toMatchObject({
    status: 'unknown', reason: expect.stringContaining('等待 2026-12-31 收盘数据'),
  })
})

it('1 月首个交易日收盘已到，即使还在采集宽限时间也显示读数', () => {
  const f = file(x => { Object.assign(x.current.tactical.mtd!, { month: '2027-01', remaining: 18, lastClose: { date: '2027-01-04', value: 7318 } }) }, '2027-01-04')
  expect(monthEndOutlook(f, 'lean-offense', new Date('2027-01-04T21:30Z')).status).toBe('change')
})
