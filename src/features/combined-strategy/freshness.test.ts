import { expect, it, vi } from 'vitest'
import * as calendar from '../../../scripts/lib/macro-posture/calendar.mjs'
import { awaitingOfficial, confirmedOfficialMonth, tierReadyText } from './freshness'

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

it('13 点提前收盘的交易日不等于当月最后一个交易日', () => {
  const nov = { month: '2026-11', tier: 'lean-offense' }
  const dec = { month: '2026-12', tier: 'neutral' }
  const afterEarlyClose = new Date('2026-12-24T13:05:00-05:00')
  expect(confirmedOfficialMonth(nov, afterEarlyClose, afterEarlyClose.toISOString())).toBe('2026-11')
  expect(confirmedOfficialMonth(dec, afterEarlyClose, afterEarlyClose.toISOString())).toBeNull()
  expect(awaitingOfficial(nov, afterEarlyClose)).toBeNull()
})

it('如果已知半日市是当月最后一场，正式档在纽约 13 点后才能发布', () => {
  const lastUsSession = calendar.lastUsSession
  const monthEnd = vi.spyOn(calendar, 'lastUsSession').mockImplementation(month =>
    month === '2026-12' ? '2026-12-24' : lastUsSession(month))
  try {
    const dec = { month: '2026-12', tier: 'neutral' }
    const at = new Date('2026-12-24T13:05:00-05:00')
    expect(confirmedOfficialMonth(dec, at, '2026-12-24T12:59:00-05:00')).toBeNull()
    expect(confirmedOfficialMonth(dec, at, '2026-12-24T13:00:00-05:00')).toBe('2026-12')
  } finally {
    monthEnd.mockRestore()
  }
})

it('月末之后的纽约周末可沿用已发布的档位', () => {
  const jul = { month: '2026-07', tier: 'lean-offense' }
  const generatedAt = '2026-08-01T05:00:00+08:00'
  expect(confirmedOfficialMonth(jul, new Date('2026-08-01T05:05:00+08:00'), generatedAt)).toBe('2026-07')
  expect(confirmedOfficialMonth(jul, new Date('2026-08-01T09:00:00-04:00'), generatedAt)).toBe('2026-07')
})

it('正式档拒绝无时区、日期自动进位和未来生成的时间戳', () => {
  const official = { month: '2026-02', tier: 'neutral' }
  const now = new Date('2026-03-05T16:00:00-05:00')
  for (const stamp of ['2026-03-01T22:10:00', '2026-02-30T00:00:00Z', '2026-03-05T16:00:01-05:00']) {
    expect(confirmedOfficialMonth(official, now, stamp)).toBeNull()
  }
  expect(confirmedOfficialMonth(official, now, '2026-02-27T16:00:00-05:00')).toBe('2026-02')
})
