import { describe, expect, it } from 'vitest'
import type { MonthEnd } from '../../invest-desk/decisionMonthEnd'
import { compositeFixture } from './fixture'
import { backtestPlain, candidatesPlain, pillarsPlain, plainPosture, plainRows, tacticalPlain } from './plain'

const change: MonthEnd = { status: 'change', direction: 'down', from: 'lean-offense', to: 'neutral', asOf: '2026-12-23', remaining: 5, condition: '', likely: true }

describe('plainPosture', () => {
  it('说清现在放多少、月底会不会变；没有正式档位时不给比例', () => {
    const withLine = { ...change, line: { close: 7500, threshold: 8000, remaining: 5 } }
    expect(plainPosture(85, false, withLine, 100)).toEqual({ title: '股票放 85%，现在不用动', action: '按月调整的那 40%，股票月底很可能从 85% 降到 70%。等月底定了再调，不用提前动。' })
    expect(plainPosture(85, false, change, 100)).toEqual({ title: '股票放 85%，现在不用动', action: '按月调整的那 40%，股票月底很可能从 85% 降到 70%。等月底定了再调，不用提前动。' })
    expect(plainPosture(85, false, { status: 'steady', asOf: '2026-12-10', remaining: 9, offset: null }, 100).action).toBe('照现在看，月底不用变。')
    expect(plainPosture(85, false, { status: 'unknown', reason: '宏观读数已过期' }, 100).action).toBe('月底再看一次。')
    expect(plainPosture(70, true, null, 100)).toEqual({ title: '股票调到 70%', action: '这个月里调好。月底再看一次。' })
    expect(plainPosture(null, false, null, 100).title).toBe('这个月的股票比例还没定')
    expect(plainPosture(85, false, null, 100, '1 月 2 日中午').action).toBe('月底的结果还没出来，1 月 2 日中午再来看。')
    expect(plainPosture(null, false, null, 100, '1 月 2 日中午').action).toBe('先不动，1 月 2 日中午再来看。')
  })
})

describe('plainRows', () => {
  it('得分在 ±0.25 以内算一般，缺数据写没有数据，跌破均线写偏弱', () => {
    const file = compositeFixture()
    const score = (id: string, value: number | null) => { const p = file.current.pillars.find(x => x.id === id); if (p) p.score = value }
    score('growth', 0.4); score('credit', 0.2); score('liquidity', -0.25); score('inflation', null)
    file.current.tactical.mtd = undefined
    file.current.tactical.below = true
    expect(plainRows(file).map(r => [r.label, r.word, r.tone])).toEqual([
      ['经济和就业', '还不错', 'good'], ['公司借钱', '一般', 'mid'], ['市场上的钱', '偏紧', 'bad'], ['物价', '暂时没有数据', 'missing'], ['标普走势', '偏弱：低于近 10 个月均价', 'bad'],
    ])
    file.current.tactical.below = null
    expect(plainRows(file).at(-1)?.word).toBe('暂时没有数据')
  })
})

describe('收起各块的一句大白话', () => {
  it('数四个方面的好坏；走势和紧急规则分开说', () => {
    expect(pillarsPlain([{ score: 0.4 }, { score: 0.33 }, { score: 0 }, { score: 0 }])).toBe('看四个方面：2 个还不错，2 个一般。')
    expect(pillarsPlain([{ score: 0.4 }, { score: -0.5 }, { score: null }, { score: 0 }])).toBe('看四个方面：1 个还不错，1 个在变差，1 个一般，1 个没有数据。')
    const { tactical, breakers } = compositeFixture().current
    const off = breakers.map(b => ({ ...b, active: false }))
    expect(tacticalPlain({ tactical: { ...tactical, below: false, mtd: undefined }, breakers: off })).toBe('标普走势没叫减仓；没有紧急情况。')
    expect(tacticalPlain({ tactical: { ...tactical, below: true }, breakers: off.map((b, i) => ({ ...b, active: i === 0 })) })).toBe('标普比过去十个月的平均还低，这个月已经降了一档；有 1 条紧急规则生效。')
  })

  it('回测和候选指标：数字来自数据，缺数据不编', () => {
    expect(backtestPlain({ cagr: 0.099, maxDd: -0.224 }, { cagr: 0.11, maxDd: -0.489 })).toBe('过去每年比一直拿着少赚约 1.1 个百分点，最惨时跌得少很多。')
    expect(backtestPlain(undefined, undefined)).toBe('过去照这个做法，结果怎么样。')
    expect(candidatesPlain({ candidates: [{ verdict: 'adopt' }, { verdict: 'reject' }] })).toBe('试过 2 个新指标，用上了 1 个。')
    expect(candidatesPlain({ candidates: [{ verdict: 'reject' }] })).toBe('试过 1 个新指标，一个都没用上。')
  })
})
