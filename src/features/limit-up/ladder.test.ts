import { describe, expect, it } from 'vitest'
import { buildLadder, ladderCopyText, streakLabel } from './ladder'
import { limitUpPlain } from './plain'
import type { LimitUpConcept, LimitUpStock } from '../../types'

const stock = (code: string, boards: number, time: string, pct = 10, spanDays: number | null = boards || null): LimitUpStock => ({ code, name: `股${code}`, currentPrice: 10, changePercent: pct, limitUpTime: time, marketCap: 50, boards, spanDays })
const concept = (name: string, stocks: LimitUpStock[]): LimitUpConcept => ({ name, stockCount: stocks.length, changePercent: 1, stocks } as LimitUpConcept)

describe('buildLadder', () => {
  it('去重跨概念个股并合并概念名，按连板数降序分层，层内按涨停时间升序', () => {
    const tiers = buildLadder([
      concept('A', [stock('1', 3, '10:00:00'), stock('2', 1, '09:40:00'), stock('3', 1, '09:31:00')]),
      concept('B', [stock('1', 3, '10:00:00')]),
    ], true)
    expect(tiers.map(t => t.boards)).toEqual([3, 1])
    expect(tiers[0].stocks[0].concepts).toEqual(['A', 'B'])
    expect(tiers[1].stocks.map(s => s.code)).toEqual(['3', '2'])
  })
  it('连板数缺失的涨停股计为首板；非只看涨停时排除未涨停个股', () => {
    expect(buildLadder([concept('A', [stock('1', 0, '09:31:00')])], true)[0].boards).toBe(1)
    const tiers = buildLadder([concept('A', [stock('1', 0, '', 3.2), stock('2', 0, '09:35:00', 10.01), stock('3', 2, '09:50:00', 10)])], false)
    expect(tiers.flatMap(t => t.stocks.map(s => s.code)).sort()).toEqual(['2', '3'])
  })
  it('生成可复制文本', () => {
    expect(ladderCopyText(buildLadder([concept('A', [stock('1', 2, '09:31:00')])], true))).toBe('连着涨停 2 天：股1(1)')
  })
  it('N 等于 M 才算连着；不等写几天里几次；没给 N 不说连着', () => {
    const tiers = buildLadder([concept('A', [stock('1', 4, '09:31:00', 10, 8), stock('2', 4, '09:32:00'), stock('3', 4, '09:33:00', 10, null), stock('4', 0, '09:34:00')])], true)
    expect(tiers.map(streakLabel)).toEqual(['连着涨停 4 天', '8 天里涨停 4 次', '涨停 4 次（没给天数）', '第一天涨停'])
    const card = limitUpPlain(tiers, [], null)
    expect(card.rows.map(r => `${r.label}|${r.word}`)).toEqual(['连着两天以上涨停|1 只', '第一天涨停|1 只', '中间有天没涨停|1 只', '没给天数，看不出连没连|1 只', '一天没断的，最多|4 天'])
  })
})
