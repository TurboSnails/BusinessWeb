import { expect, it } from 'vitest'
import { awaitingOfficial, tierReadyText } from './freshness'

it('月底结果哪天能看到：1 日是工作日看 2 日，周六看当天晚上，周日看 3 日', () => {
  expect(tierReadyText('2026-12')).toBe('1 月 2 日中午') // 2027-01-01 周五
  expect(tierReadyText('2026-07')).toBe('8 月 1 日晚上') // 2026-08-01 周六
  expect(tierReadyText('2027-07')).toBe('8 月 3 日中午') // 2027-08-01 周日
})

it('只在月底收盘日到该出来那天之间算「在等」，过了日子还没有就不算', () => {
  const nov = { month: '2026-11', tier: 'lean-offense' }
  const at = (today: string, beijing: string, official: Parameters<typeof awaitingOfficial>[0] = nov) => awaitingOfficial(official, today, beijing)
  expect(at('2026-12-30', '2026-12-31')).toBeNull()
  expect(at('2026-12-31', '2027-01-01')).toEqual({ month: '2026-12', ready: '1 月 2 日中午' })
  expect(at('2027-01-01', '2027-01-02')).toEqual({ month: '2026-12', ready: '1 月 2 日中午' })
  expect(at('2027-01-02', '2027-01-03')).toBeNull()
  expect(at('2027-01-01', '2027-01-01', { month: '2026-12', tier: null })?.month).toBe('2026-12')
  expect(at('2027-01-01', '2027-01-02', { month: '2026-12', tier: 'neutral' })).toBeNull()
  expect(at('2026-12-31', '2027-01-01', { month: '2026-12', tier: 'neutral' })).toBeNull()
})
