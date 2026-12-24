import { describe, expect, it } from 'vitest'
import type { Indicator, Signal } from '../jixing-signals/model'
import type { ValRow, ValState, Gold } from '../jixing-global/model'
import type { JixingStarData } from '../jixing-star/model'
import { globalPlain, signalsPlain, starPlain } from './plain'

const sig = (id: string, group: 'valuation' | 'mood', signal: Signal | null): Indicator => ({ id, group, name: id, unit: '', digits: 0, value: 1, date: '2026-12-23', pct: null, window: null, start: null, n: 1, signal, rule: 'r', note: null, extra: [], history: [] })
const row = (key: string, state: ValState | null): ValRow => ({ key, name: key, state } as unknown as ValRow)

describe('今天几星的大白话', () => {
  it('星级：结论跟着页面主星级走，行业按便宜度分到便宜和贵', () => {
    const data = {
      star: 3.9, change: 0, neutral: { star: 4.3, change: 0.1, industries: [{ name: '能源', cheapness: 0.19 }, { name: '工业', cheapness: 0.72 }, { name: '医药', cheapness: 0.95 }, { name: '通信', cheapness: null }] },
    } as unknown as JixingStarData
    const p = starPlain(data)
    expect(p.title).toBe('A 股现在 4.3 星：偏便宜')
    expect(p.rows.map(r => r.word)).toEqual(['便宜了一点', '3.9 星，不贵', '医药、工业', '能源'])
    expect(starPlain({ star: 1.8, change: -0.2 } as unknown as JixingStarData)).toMatchObject({ title: 'A 股现在 1.8 星：很贵', rows: [{ word: '贵了一点' }] })
  })

  it('信号板：四分之三以上说便宜才算便宜；「破发少」是热，不是冷；不判的不列', () => {
    const p = signalsPlain([sig('buffett', 'valuation', '低估'), sig('erp', 'valuation', '低估'), sig('pb', 'valuation', '低估'), sig('trM2', 'valuation', '正常'),
      sig('margin', 'mood', '偏牛'), sig('ipoBroken', 'mood', '偏牛'), sig('amount', 'mood', '偏熊'), sig('funds', 'mood', null)])
    expect(p.title).toBe('A 股现在便宜，买的人不冷不热')
    expect(p.rows.map(r => [r.id, r.word])).toEqual([['buffett', '便宜'], ['erp', '便宜'], ['pb', '便宜'], ['trM2', '一般'], ['margin', '多'], ['ipoBroken', '少'], ['amount', '少']])
    expect(signalsPlain([sig('erp', 'valuation', '高估'), sig('pb', 'valuation', '低估')]).title).toBe('A 股现在不算便宜也不算贵')
    expect(signalsPlain([]).title).toBe('A 股贵不贵暂时没有数据')
  })

  it('港股全球：先说便宜的和贵的；不判定的写算不准，不当成一般', () => {
    const p = globalPlain([row('hsi', '正常'), row('hscei', '高估'), row('hstech', null), row('spx_cape', '低估'), row('hsiii', '高估')], { state: '高估' } as unknown as Gold)
    expect(p.title).toBe('现在便宜的：标普 500；现在贵的：恒生国企、黄金')
    expect(p.rows.find(r => r.id === 'hstech')).toMatchObject({ word: '算不准，不下结论', tone: 'missing' })
    expect(globalPlain([row('hsi', '正常')], null).title).toBe('恒生指数：现在不算贵，也不算便宜')
    expect(globalPlain([row('hstech', null)], null).title).toBe('暂时说不清贵不贵')
  })
})
