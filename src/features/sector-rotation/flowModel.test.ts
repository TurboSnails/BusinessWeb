import { describe, expect, it } from 'vitest'
import { asSectorFlow, cumulative, dayRanks, dayRatio, rankings, streakAt, windowRows, type FlowBoard } from './flowModel'

const board = (code: string, net: Array<number | null>, amt: Array<number | null>, pct: Array<number | null> = net.map(() => 1)): FlowBoard =>
  ({ code, name: code, in: null, out: null, leader: null, net, amt, pct })

export const flowFixture = () => ({
  asOf: '2026-12-21', generatedAt: '2026-12-21T09:00:00Z', dates: ['2026-12-17', '2026-12-18', '2026-12-21'], note: '', sources: [{ id: 'sina', label: '新浪', url: 'https://finance.sina.com.cn/' }],
  industry: [
    { ...board('软件', [10, -5, 20], [100, 100, 200]), in: 120, out: 100, leader: { code: '300229', name: '拓尔思', pct: 20 } },
    board('银行', [-3, -4, -8], [400, 400, 400]),
    board('小板块', [0.5, 0.2, 0.9], [1, 1, 1]),
  ],
  concept: [board('机器人', [1, 2, 3], [10, 10, 10])],
})

describe('板块资金流 · 数据校验', () => {
  it('合法文件通过；序列长度与日期不符、最后日期不是 asOf 时拒绝', () => {
    expect(asSectorFlow(flowFixture())?.industry.length).toBe(3)
    expect(asSectorFlow({ ...flowFixture(), asOf: '2026-12-18' })).toBeNull()
    const bad = flowFixture()
    bad.industry[0].net = [1, 2]
    expect(asSectorFlow(bad)).toBeNull()
    expect(asSectorFlow(null)).toBeNull()
  })
})

describe('板块资金流 · 区间汇总与排行', () => {
  const data = asSectorFlow(flowFixture())!
  it('当日：净流入、占成交额、连续天数', () => {
    const rows = windowRows(data.industry, 1, 2)
    const soft = rows.find(r => r.code === '软件')!
    expect(soft.net).toBe(20)
    expect(soft.ratio).toBe(10)
    expect(soft.streak).toBe(1)
    expect(rows.find(r => r.code === '银行')!.streak).toBe(-3)
  })
  it('多日：净额相加、占比 = 区间净额 ÷ 区间成交额、涨跌幅复利', () => {
    const soft = windowRows(data.industry, 3, 2).find(r => r.code === '软件')!
    expect(soft.net).toBe(25)
    expect(soft.ratio).toBeCloseTo(25 / 400 * 100)
    expect(soft.pct).toBeCloseTo((1.01 ** 3 - 1) * 100)
    expect([soft.inDays, soft.days]).toEqual([2, 3])
  })
  it('净流入榜只收净流入为正、净流出榜只收为负；按占比时去掉成交额过小的板块', () => {
    const rows = windowRows(data.industry, 1, 2)
    const byNet = rankings(rows, 'net', 10)
    expect(byNet.inflow.map(r => r.code)).toEqual(['软件', '小板块'])
    expect(byNet.outflow.map(r => r.code)).toEqual(['银行'])
    expect(rankings(rows, 'ratio', 10).inflow.map(r => r.code)).toEqual(['软件'])
  })
  it('当日名次、单日占比、累计净流入', () => {
    expect(dayRanks(data.industry, 2).get('软件')).toBe(1)
    expect(dayRanks(data.industry, 2).get('银行')).toBe(3)
    expect(dayRatio(data.industry[1], 2)).toBe(-2)
    expect(cumulative([null, 1, null, 2])).toEqual([null, 1, 1, 3])
    expect(streakAt([1, null, 2, 3], 3)).toBe(2)
  })
})
