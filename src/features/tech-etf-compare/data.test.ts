import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { chartData, linearTicks, logTicks, parseTechEtfData, pct, pp, signOf, summarize } from './data'

const raw = JSON.parse(readFileSync(resolve(__dirname, '../../../public/data/tech-etf-compare.json'), 'utf8')) as unknown
const data = parseTechEtfData(raw)

describe('科技 ETF 对比 · 数据', () => {
  it('格式化：百分数、百分点、零不带符号', () => {
    expect(pct(0.1234)).toBe('12.3%')
    expect(pct(-0.4)).toBe('−40.0%')
    expect(pct(null)).toBe('—')
    expect(pp(0.0329)).toBe('+3.3')
    expect(pp(-0.0085)).toBe('−0.9')
    expect(pp(-0.0002)).toBe('0.0')
    expect(signOf(-0.0002)).toBeUndefined()
    expect(signOf(0.01)).toBe('up')
  })

  it('结构校验拒绝缺基准或缺周线的文件', () => {
    expect(() => parseTechEtfData({ ...(raw as object), benchmark: 'NOPE' })).toThrow()
    expect(() => parseTechEtfData({ ...(raw as object), weekly: null })).toThrow()
  })

  it('已提交的数据：QQQ 是基准，截至日与各基金价格日一致', () => {
    expect(data.benchmark).toBe('QQQ')
    const qqq = data.funds.find(f => f.symbol === 'QQQ')!
    expect(qqq.last).toBe(data.asOf)
    expect(data.funds.filter(f => f.last !== data.asOf && !f.stale)).toEqual([])
    // SMH 只从 VanEck 产品成立日算起
    expect(data.funds.find(f => f.symbol === 'SMH')!.first >= '2011-12-20').toBe(true)
  })

  it('$10,000 增长：所选基金从同一天起算，起点都是 10,000，回撤 ≤ 0', () => {
    const c = chartData(data, ['QQQ', 'XLK', 'FTEC'], 'all')!
    expect(c.clipped).toBe(true) // FTEC 2013 年才成立
    expect(c.start >= '2013-10-24').toBe(true)
    for (const s of c.series) {
      expect(s.growth[0]).toBeCloseTo(10_000, 6)
      expect(s.drawdown.every(d => d === null || d <= 0)).toBe(true)
    }
    const y1 = chartData(data, ['QQQ', 'XLK'], '1y')!
    expect(y1.dates.length).toBeGreaterThan(50)
    expect(y1.dates.length).toBeLessThan(56)
  })

  it('刻度', () => {
    expect(logTicks(8000, 120000)).toEqual([10000, 20000, 50000, 100000])
    expect(linearTicks(-0.5, 0, 4)).toEqual([-0.4, -0.2, 0])
    expect(linearTicks(0, 100)).toEqual([0, 20, 40, 60, 80, 100])
  })

  it('摘要：近 5 / 10 年跑赢与落后的基金加起来就是全部同类（不含 QQQ / QQQM）', () => {
    const s = summarize(data)
    const peers = data.funds.filter(f => !['QQQ', 'QQQM'].includes(f.symbol) && f.windows['5y'])
    expect(s.beat5.length + s.lag5.length).toBe(peers.length)
    expect(s.beat5.every(f => f.windows['5y']!.excess! > 0)).toBe(true)
    expect(s.sinceQqq.some(x => x.fund.symbol === 'XLK')).toBe(true)
  })
})
