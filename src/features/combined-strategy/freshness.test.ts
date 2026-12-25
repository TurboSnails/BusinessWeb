import { expect, it } from 'vitest'
import { awaitingOfficial, tierReadyText } from './freshness'

it('月底结果哪天能看到：1 日是工作日看 2 日，周六看当天晚上，周日看 3 日', () => {
  expect(tierReadyText('2026-12')).toBe('1 月 2 日中午') // 2027-01-01 周五
  expect(tierReadyText('2026-07')).toBe('8 月 1 日晚上') // 2026-08-01 周六
  expect(tierReadyText('2027-07')).toBe('8 月 3 日中午') // 2027-08-01 周日
})

it('只在月底收盘日到该出来那天之间算「在等」，过了日子还没有就不算', () => {
  const nov = { month: '2026-11', tier: 'lean-offense' }
  const at = (iso: string, official: Parameters<typeof awaitingOfficial>[0] = nov) => awaitingOfficial(official, new Date(iso))
  expect(at('2026-12-31T15:59:00-05:00')).toBeNull()
  const pending = { month: '2026-12', ready: '1 月 2 日中午' }
  expect(at('2026-12-31T16:00:00-05:00')).toEqual(pending)
  expect(at('2027-01-02T12:00:00+08:00')).toEqual(pending)
  expect(at('2027-01-03T00:00:00+08:00')).toBeNull()
  expect(at('2027-01-01T12:00:00-05:00', { month: '2026-12', tier: null })).toEqual(pending)
  expect(at('2026-12-31T23:45:00-05:00', { month: '2026-12', tier: 'neutral' })).toBeNull()
})
