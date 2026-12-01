import { describe, expect, it } from 'vitest'
import {
  dayChange, mergePoints, movingAverage, parsePcHistory, parseSpyFile, percentileRank, percentileSentence, pointFromLive,
  ratioTicks, rangeStart, sliceRange, spyMap, timeTicks, toCsv, type PcPoint,
} from './putCallHistory'

const file = {
  asOf: '2026-11-25',
  sourceNote: 'note',
  segments: [
    { source: 'pcratioarchive', from: '1995-09-27', to: '2003-10-16', label: 'a', url: 'https://cdn.cboe.com/x.csv' },
    { source: 'pc-2006', from: '2006-11-01', to: '2019-10-04', label: 'b', url: null },
    { source: 'daily-page', from: '2019-10-07', to: '2026-11-25', label: 'c', url: null },
  ],
  missing: ['2026-11-24', 'bad'],
  rows: [
    ['1995-09-27', 0.79],
    ['2019-10-04', 1.05, 0.65, 1.51, 2289715, 2175006, 598296, 916877, 1180047, 783827],
    ['2019-10-07', 1.05, 0.7, 1.05, 1534921, 1456874, 347481, 499571, 772590, 737331],
    ['2026-11-25', 0.98, 0.64, 1.04, 1, 1, 1, 1, 1, 1],
    'junk',
  ],
}

const pt = (date: string, total: number | null, equity: number | null = total, index: number | null = total): PcPoint => ({ date, total, equity, index, vol: {}, source: 'daily-page' })

describe('看跌看涨比长历史', () => {
  it('解析紧凑行：按段标来源，早期只有总量比，缺列为 null，坏行跳过', () => {
    const h = parsePcHistory(file)
    expect(h.points.map(p => [p.date, p.source])).toEqual([
      ['1995-09-27', 'pcratioarchive'], ['2019-10-04', 'pc-2006'], ['2019-10-07', 'daily-page'], ['2026-11-25', 'daily-page'],
    ])
    expect(h.points[0]).toMatchObject({ total: 0.79, equity: null, index: null, vol: {} })
    expect(h.points[1]!.vol.equity).toEqual({ put: 598296, call: 916877 })
    expect(h.missing).toEqual(['2026-11-24'])
    expect(() => parsePcHistory({ rows: 'x' })).toThrow()
  })

  it('与接口合并：同一天以现取为准并标来源', () => {
    const h = parsePcHistory(file)
    const live = pointFromLive({ date: '2026-11-25', total: { ratio: 0.99, callVolume: 10, putVolume: 9.9 }, equity: { ratio: 0.6, callVolume: 10, putVolume: 6 }, index: { ratio: 1.1, callVolume: 10, putVolume: 11 } })
    const merged = mergePoints(h.points, [live, { ...live, date: '2026-11-27' }])
    expect(merged.map(p => p.date).slice(-2)).toEqual(['2026-11-25', '2026-11-27'])
    expect(merged.at(-2)).toMatchObject({ total: 0.99, source: 'live' })
  })

  it('区间：最后一天往前推 N 个月（不含起点），全部不切', () => {
    const points = [pt('2025-11-27', 1), pt('2025-11-28', 1), pt('2026-10-27', 1), pt('2026-11-27', 1)]
    expect(rangeStart(points, '1y')).toBe('2025-11-27')
    expect(sliceRange(points, '1y').map(p => p.date)).toEqual(['2025-11-28', '2026-10-27', '2026-11-27'])
    expect(sliceRange(points, '1m').map(p => p.date)).toEqual(['2026-11-27'])
    expect(sliceRange(points, 'all')).toHaveLength(4)
  })

  it('10 日均线：窗口不满或有缺值时为 null', () => {
    const points = Array.from({ length: 12 }, (_, i) => pt(`2026-01-${String(i + 1).padStart(2, '0')}`, i + 1))
    const ma = movingAverage(points, 'total', 10)
    expect(ma.slice(0, 9).every(v => v === null)).toBe(true)
    expect(ma[9]).toBe(5.5)
    expect(ma[11]).toBe(7.5)
    points[10] = pt('2026-01-11', null)
    expect(movingAverage(points, 'total', 10)[10]).toBeNull()
  })

  it('分位：中位秩，同值算一半；区间太短不给分位；白话句只描述位置', () => {
    const points = Array.from({ length: 200 }, (_, i) => pt(new Date(Date.UTC(2026, 0, 1) + i * 86_400_000).toISOString().slice(0, 10), (i % 100) / 100))
    points.push(pt('2026-07-20', 0.9))
    const rank = percentileRank(points, 'equity', 1)!
    expect(rank.days).toBe(201)
    expect(rank.pct).toBe(90)
    expect(percentileSentence('股票期权', rank)).toBe('股票期权比值处在近一年 90% 分位，看跌成交相对偏多。')
    expect(percentileSentence('总量', { pct: 10 })).toMatch(/看涨成交相对偏多/)
    expect(percentileSentence('总量', { pct: 50 })).toMatch(/中间区间/)
    expect(percentileRank(points.slice(-10), 'equity', 1)).toBeNull()
    expect(percentileSentence('总量', null)).toMatch(/历史不足/)
  })

  it('日变化与上一行比，缺值为 null', () => {
    const points = [pt('2026-11-24', 0.9), pt('2026-11-25', 0.98), pt('2026-11-27', null)]
    expect(dayChange(points, 1, 'total')).toBe(0.08)
    expect(dayChange(points, 0, 'total')).toBeNull()
    expect(dayChange(points, 2, 'total')).toBeNull()
  })

  it('SPY：静态文件与接口合并，接口为准', () => {
    const spy = parseSpyFile({ dates: ['2026-11-24', '2026-11-25', 'x'], close: [680, 690, 1] })
    expect(spy).toEqual([{ date: '2026-11-24', close: 680 }, { date: '2026-11-25', close: 690 }])
    expect(spyMap(spy, [{ date: '2026-11-25', close: 691 }]).get('2026-11-25')).toBe(691)
    expect(() => parseSpyFile({})).toThrow()
  })

  it('横轴刻度：多年用整年，一年内用月份，一个月内用周', () => {
    const days = (from: string, n: number) => Array.from({ length: n }, (_, i) => new Date(Date.parse(`${from}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10))
    const years = timeTicks(days('1995-09-27', 365 * 31), 6)
    expect(years.length).toBeLessThanOrEqual(7)
    expect(years.every(t => /^\d{4}$/.test(t.label) && Number(t.label) % 5 === 0)).toBe(true)
    const months = timeTicks(days('2025-11-28', 365), 6)
    expect(months.some(t => t.label === '2026')).toBe(true)
    expect(months.every(t => /^(\d{4}|\d{1,2} 月)$/.test(t.label))).toBe(true)
    const weeks = timeTicks(days('2026-11-02', 28).filter(d => ![0, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay())), 6)
    expect(weeks.map(t => t.label)).toEqual(['11-09', '11-16', '11-23'])
  })

  it('左轴刻度 2–6 个，CSV 带 BOM、来源与 SPY', () => {
    const ticks = ratioTicks(0.42, 1.38)
    expect(ticks.length).toBeGreaterThanOrEqual(2)
    expect(ticks.length).toBeLessThanOrEqual(6)
    const csv = toCsv([{ ...pt('2026-11-25', 0.98, 0.64, 1.04), vol: { total: { put: 9, call: 10 } }, source: 'live' }], new Map([['2026-11-25', 690]]))
    expect(csv.startsWith('﻿日期,总量比')).toBe(true)
    expect(csv).toContain('2026-11-25,0.98,0.64,1.04,9,10,,,,,690,Cboe 每日统计页（本次现取）')
  })
})
