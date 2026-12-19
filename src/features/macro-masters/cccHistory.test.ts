import { describe, expect, it } from 'vitest'
import type { Point } from '../us-market/model'
import { cccDecade } from './cccHistory'

const header = 'Series ID,Date,Value,Units'
const start = Date.parse('2016-12-23')
const day = (i: number) => new Date(start + i * 86_400_000).toISOString().slice(0, 10)
const weekly: Point[] = Array.from({ length: 521 }, (_, i) => [day(i * 7), i < 400 ? 700 : 900])
const fred: Point[] = [...weekly.slice(-40), ['2026-12-17', 900]]
const csv = (points: Point[]) => [header, ...points.map(([date, bp]) =>
  `BAMLH0A3HYC,${date},${bp / 100},Percent`)].join('\r\n')

describe('CCC 本机十年历史', () => {
  it('只补历史，FRED 决定截止日，倒序、同周多日、并列值及未来值按周处理', () => {
    const rows: Point[] = [['2016-12-16', 400], ...weekly, ['2016-12-22', 1500], ['2026-12-18', 1200]]
    const result = cccDecade('\uFEFF' + csv(rows.reverse()), fred)
    expect(result.matches).toBe(40)
    expect(result.weeks).toEqual([...weekly, ['2026-12-17', 900]])
    expect(result.percentile).toBe(Math.round((400 + 122 / 2) / 522 * 100))
  })

  it('跟随下一周的 FRED 自动滚动，保留当前周的最新观测', () => {
    const result = cccDecade(csv(weekly), [...fred, ['2026-12-18', 910], ['2026-12-26', 920]])
    expect(result.weeks[0]).toEqual(weekly[1])
    expect(result.weeks.slice(-2)).toEqual([['2026-12-18', 910], ['2026-12-26', 920]])
  })

  it('拒绝错误序列、单位、日期、冲突值和缺口，避免错误标成十年', () => {
    const text = csv(weekly)
    expect(() => cccDecade(text.replace('BAMLH0A3HYC', 'BAMLH0A0HYM2'), fred)).toThrow(/序列/)
    expect(() => cccDecade(text.replace('Percent', 'bp'), fred)).toThrow(/单位/)
    expect(() => cccDecade(text.replace(weekly[0][0], '2017-02-30'), fred)).toThrow(/日期/)
    expect(() => cccDecade(csv([...weekly, weekly[0]]), fred)).toThrow(/重复/)
    expect(() => cccDecade(text, [[weekly[500][0], 1000], ...fred])).toThrow(/不符/)
    expect(() => cccDecade(csv(weekly.slice(0, 490)), fred)).toThrow(/重叠/)
    expect(() => cccDecade(csv(weekly.slice(-150)), fred)).toThrow(/不连续/)
    expect(() => cccDecade(csv(weekly.filter((_, i) => i !== 210)), fred)).toThrow(/不连续/)
  })
})
