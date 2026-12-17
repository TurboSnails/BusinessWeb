import { describe, expect, it } from 'vitest'
import { fundsFixture, fundsHistoryFixture } from './fixtures'
import { asKplFunds, asKplFundsHistory, resolveFundsView } from './model'

describe('asKplFunds 完整榜（不可放松）', () => {
  it('完整数据通过；嵌套字段、真实日期、排序、重复和非有限数校验', () => {
    expect(asKplFunds(fundsFixture())).not.toBeNull()
    for (const mutate of [
      (x: any) => { x.history[0].date = '2026-02-30' },
      (x: any) => { x.history.reverse() },
      (x: any) => { x.stocks.inflow.pop() },
      (x: any) => { x.stocks.inflow[0].main = null },
      (x: any) => { x.stocks.inflow[0].amount = '' },
      (x: any) => { x.stocks.inflow[0].mainRatio = Infinity },
      (x: any) => { x.industries.outflow[0].main = 1 },
      (x: any) => { x.stocks.inflow[1].code = x.stocks.inflow[0].code },
      (x: any) => { x.sources[0].url = 'javascript:alert(1)' },
      (x: any) => { x.history.at(-1).main = null },
      (x: any) => { x.stocks = { inflow: [], outflow: [] }; x.industries = { inflow: [], outflow: [] } },
    ]) { const x = fundsFixture(); mutate(x); expect(asKplFunds(x)).toBeNull() }
  })

  it('历史专用空排行不得通过完整榜校验', () => {
    expect(asKplFunds(fundsHistoryFixture())).toBeNull()
  })
})

describe('asKplFundsHistory 历史专用', () => {
  it('空排行 + unavailable.rankings 通过；损坏 / 冒充完整榜拒绝', () => {
    expect(asKplFundsHistory(fundsHistoryFixture())).not.toBeNull()
    expect(asKplFundsHistory(fundsFixture())).toBeNull()
    for (const mutate of [
      (x: any) => { delete x.unavailable },
      (x: any) => { x.unavailable = { rankings: '   ' } },
      (x: any) => { x.stocks.inflow = fundsFixture().stocks.inflow },
      (x: any) => { x.history.reverse() },
      (x: any) => { x.history.at(-1).main = null },
      (x: any) => { x.sources[0] = { label: 'x', url: 'https://push2his.eastmoney.com/a' } },
      (x: any) => { x.asOf = '2026-02-30' },
    ]) {
      const x = fundsHistoryFixture(); mutate(x); expect(asKplFundsHistory(x)).toBeNull()
    }
  })
})

describe('resolveFundsView 双源合并', () => {
  it('历史更新时优先历史曲线，四榜仍取完整文件', () => {
    const full = fundsFixture()
    const hist = fundsHistoryFixture({ asOf: '2026-12-01' })
    const view = resolveFundsView(full, hist)!
    expect(view.historyFrom).toBe('history')
    expect(view.historyAsOf).toBe('2026-12-01')
    expect(view.history.at(-1)?.main).toBe(-5e8)
    expect(view.rankings?.asOf).toBe('2026-11-17')
    expect(view.rankingsNote).toMatch(/2026-11-17/)
    expect(view.rankingsNote).toMatch(/存档/)
  })

  it('历史倒退（asOf 更旧）时曲线回退完整文件', () => {
    const full = fundsFixture()
    const hist = fundsHistoryFixture({
      asOf: '2026-11-10',
      history: [
        { date: '2026-11-09', main: 1e8, small: null, medium: null, large: null, superLarge: null },
        { date: '2026-11-10', main: 2e8, small: null, medium: null, large: null, superLarge: null },
      ],
    })
    const view = resolveFundsView(full, hist)!
    expect(view.historyFrom).toBe('full')
    expect(view.historyAsOf).toBe('2026-11-17')
    expect(view.history.at(-1)?.main).toBe(-2e8)
    expect(view.rankings?.stocks.inflow).toHaveLength(30)
  })

  it('仅历史或仅完整文件时仍可解析；双空为 null', () => {
    expect(resolveFundsView(null, null)).toBeNull()
    const onlyHist = resolveFundsView(null, fundsHistoryFixture())!
    expect(onlyHist.historyFrom).toBe('history')
    expect(onlyHist.rankings).toBeNull()
    expect(onlyHist.rankingsNote).toMatch(/暂不可用/)
    const onlyFull = resolveFundsView(fundsFixture(), null)!
    expect(onlyFull.historyFrom).toBe('full')
    expect(onlyFull.rankings?.asOf).toBe('2026-11-17')
  })
})
