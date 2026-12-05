import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import data from './data/etf-timing-periods.json'
import results from '../../../docs/research/etf-timing-periods-2026-11-29/results.json'
import EtfTimingPeriodsStudy from './EtfTimingPeriodsStudy'
import { fmtPct } from './LabTable'
import { LAB_STUDIES } from '../../pages/StrategyLab'
import { STRATEGY_SUMMARY } from './data/strategy-summary'

/** results.json 里是百分数（30.6 = 30.6%），页面是小数；按页面的写法排成「30.6%」「−19.3%」 */
const show = (v: number): string => fmtPct(v / 100, 1)
const rowsOf = (testId: string): HTMLTableRowElement[] => [...screen.getByTestId(testId).querySelectorAll<HTMLTableRowElement>('tbody tr')]
const cells = (tr: HTMLTableRowElement): string[] => [...tr.querySelectorAll('td')].map(td => td.textContent ?? '')

interface Sum { n: number; ruleAnnMed: number; holdAnnMed: number; higher: number; within1: number; ruleDdMed: number; holdDdMed: number; shallower: number }
interface UiSum { n: number; ruleMed: number; holdMed: number; higher: number; within1: number; ruleDdMed: number; holdDdMed: number; shallower: number }
function sameSummary(ui: UiSum, src: Sum): void {
  expect(ui.n).toBe(src.n)
  expect(ui.higher).toBe(src.higher)
  expect(ui.within1).toBe(src.within1)
  expect(ui.shallower).toBe(src.shallower)
  expect(ui.ruleMed).toBeCloseTo(src.ruleAnnMed / 100, 6)
  expect(ui.holdMed).toBeCloseTo(src.holdAnnMed / 100, 6)
  expect(ui.ruleDdMed).toBeCloseTo(src.ruleDdMed / 100, 6)
  expect(ui.holdDdMed).toBeCloseTo(src.holdDdMed / 100, 6)
}

describe('研究中 · L-063 朋友 ETF 择时分时段回测汇总', () => {
  it('导出的数字与研究结果一致：三张汇总表逐项相同，明细只带指数 15 行与 ETF 近五年 81 行', () => {
    expect(data.id).toBe(results.study)
    expect(data.indices.periods.map(p => p.id)).toEqual(results.indices.periods.map(p => p.id))
    data.indices.periods.forEach((p, i) => sameSummary(p, results.indices.periods[i]))

    const five = results.etfs.fiveYear
    const src: Record<string, Sum> = { all: five.all, aShare: five.aShare, nonA: five.nonA, ...five.byGroup }
    expect(data.etfs.fiveYear.groups.map(g => g.id)).toEqual(['all', 'aShare', 'nonA', 'hs', 'cyb', 'watch', 'none'])
    for (const g of data.etfs.fiveYear.groups) {
      sameSummary(g, src[g.id])
      expect(g.inMarketMed).toBeCloseTo((src[g.id] as Sum & { inMarketMed: number }).inMarketMed, 4)
    }

    expect(data.etfs.periods.map(p => p.label)).toEqual(results.etfs.periods.map(p => p.label))
    data.etfs.periods.forEach((p, i) => {
      sameSummary(p, results.etfs.periods[i])
      expect(p.unit).toBe(results.etfs.periods[i].unit)
      expect('rows' in p).toBe(false)
    })

    expect(data.indices.rows).toHaveLength(15)
    for (const row of data.indices.rows) {
      for (const p of results.indices.periods) {
        const s = p.rows.find(x => x.code === row.code)!
        const c = (row.periods as Record<string, { rule: number; hold: number; ruleDd: number; holdDd: number }>)[p.id]
        expect(c.rule).toBeCloseTo(s.rule / 100, 6)
        expect(c.hold).toBeCloseTo(s.hold / 100, 6)
        expect(c.ruleDd).toBeCloseTo(s.ruleDd / 100, 6)
        expect(c.holdDd).toBeCloseTo(s.holdDd / 100, 6)
      }
    }
    expect(data.etfs.fiveYear.rows).toHaveLength(81)
    expect(data.etfs.fiveYear.rows).toHaveLength(five.rows.length)
    for (const row of data.etfs.fiveYear.rows) {
      const s = five.rows.find(x => x.code === row.code)!
      expect(row.rule).toBeCloseTo(s.rule / 100, 6)
      expect(row.hold).toBeCloseTo(s.hold / 100, 6)
      expect(row.ruleDd).toBeCloseTo(s.ruleDd / 100, 6)
      expect(row.holdDd).toBeCloseTo(s.holdDd / 100, 6)
      expect(row.inMarket).toBeCloseTo(s.inMarket, 4)
      expect(row.group).toBe(s.group)
    }
    // 明细按「规则 − 持有」从高到低
    const diffs = data.etfs.fiveYear.rows.map(x => x.rule - x.hold)
    expect([...diffs].sort((a, b) => b - a)).toEqual(diffs)
  })

  it('第一句说清是什么、不是什么，接着是一句话结论', () => {
    render(<MemoryRouter initialEntries={['/invest/strategy-lab']}><EtfTimingPeriodsStudy /></MemoryRouter>)
    const article = screen.getByTestId('lab-etf-timing-periods')
    expect(article.id).toBe('lab-etf-timing-periods')
    expect(article.textContent).toContain('2026-11-29 · L-063 · 只描述，不判定 · 不改仓位规则')

    const answer = screen.getByTestId('lab-etf-timing-periods-answer').textContent ?? ''
    expect(answer.startsWith('这是什么这是同一条规则在不同年代的表现汇总；全部是看过的数据，其中 2019 年以后是规则设计期，只作描述，不能据此采用。')).toBe(true)
    expect(answer).toContain('一句话结论：回撤在每个时期都明显更浅；收益取决于行情——有涨有跌时不输甚至更好，单边牛市明显少赚，连起来看大致打平、回撤约减半。')
    expect(answer).toContain('年化收益（平均每年赚多少）中位数是 3.7%，买入后一直持有是 3.9%')
    expect(answer).toContain('最大回撤（从最高点跌到之后最低点的幅度）中位数是 −31.3%，一直持有是 −60.0%')
    expect(answer).toContain('15 个指数里 10 个规则更高；2019 年以后只有 3 个更高；2005–2010 年那轮大牛市里只有 5 个更高')
  })

  it('三张表都在，每一格与研究结果相同', () => {
    render(<MemoryRouter initialEntries={['/invest/strategy-lab']}><EtfTimingPeriodsStudy /></MemoryRouter>)

    // 表一：15 个指数四个时期
    const t1 = rowsOf('lab-etf-timing-periods-indices')
    expect(within(screen.getByTestId('lab-etf-timing-periods-indices')).getAllByRole('row')).toHaveLength(5)
    results.indices.periods.forEach((p, i) => {
      expect(t1[i].querySelector('th')?.textContent).toContain(`${p.from} 至 ${p.to}`)
      expect(t1[i].querySelector('th')?.textContent).toContain(p.note)
      expect(cells(t1[i])).toEqual([show(p.ruleAnnMed), show(p.holdAnnMed), `${p.higher} / ${p.n}`, `${p.within1} / ${p.n}`, `${show(p.ruleDdMed)} / ${show(p.holdDdMed)}`])
    })
    expect(cells(t1[0])).toEqual(['30.6%', '35.7%', '5 / 15', '5 / 15', '−19.3% / −72.1%'])
    expect(cells(t1[3])).toEqual(['3.7%', '3.9%', '8 / 15', '9 / 15', '−31.3% / −60.0%'])

    // 表二：ETF 近五年按分组
    const five = results.etfs.fiveYear
    const t2 = rowsOf('lab-etf-timing-periods-groups')
    const groups = [five.all, five.aShare, five.nonA, five.byGroup.hs, five.byGroup.cyb, five.byGroup.watch, five.byGroup.none]
    expect(t2).toHaveLength(groups.length)
    groups.forEach((g, i) => {
      expect(cells(t2[i])).toEqual([String(g.n), show(g.ruleAnnMed), show(g.holdAnnMed), `${g.higher} / ${g.n}`, `${show(g.ruleDdMed)} / ${show(g.holdDdMed)}`, fmtPct(g.inMarketMed, 0)])
    })
    expect(t2.map(tr => tr.querySelector('th')?.firstChild?.textContent)).toEqual(['全部', '其中 A 股类', '其中海外、港股相关、商品', 'Train 沪深300择时优选', 'Train 创业板择时优选', 'Train 观察池', 'Train 没选的'])
    expect(cells(t2[0])).toEqual(['81', '8.7%', '0.3%', '64 / 81', '−23.4% / −51.2%', '26%'])
    expect(cells(t2[6])).toEqual(['45', '4.5%', '0.3%', '30 / 45', '−23.2% / −49.0%', '25%'])

    // 表三：A 股类 ETF 分时段；不足一年的段标「区间总收益」
    const t3 = rowsOf('lab-etf-timing-periods-segments')
    expect(t3).toHaveLength(results.etfs.periods.length)
    results.etfs.periods.forEach((p, i) => {
      expect(t3[i].querySelector('th')?.textContent).toBe(`${p.label}${p.from} 至 ${p.to}`)
      expect(cells(t3[i])).toEqual([String(p.n), show(p.ruleAnnMed), show(p.holdAnnMed), p.unit === 'total' ? '区间总收益' : '年化', `${p.higher} / ${p.n}`, `${show(p.ruleDdMed)} / ${show(p.holdDdMed)}`])
    })
    expect(t3.map(tr => tr.querySelector('th')?.firstChild?.textContent)).toEqual(['牛市', '慢熊', '大涨', '急跌', '2019 年起合计', '近五年合计'])
    expect(cells(t3[0])).toEqual(['12', '5.5%', '21.9%', '年化', '2 / 12', '−19.7% / −26.9%'])
    expect(cells(t3[3])).toEqual(['63', '−7.8%', '−24.8%', '区间总收益', '52 / 63', '−9.1% / −32.4%'])
    expect(screen.getByTestId('lab-etf-timing-periods').textContent).toContain('报的是这一段从头到尾的总收益，不是年化')
  })

  it('逐只明细默认折叠：指数 15 行、ETF 81 行；怎么读、局限、数据来源都在', () => {
    render(<MemoryRouter initialEntries={['/invest/strategy-lab']}><EtfTimingPeriodsStudy /></MemoryRouter>)
    for (const id of ['lab-etf-timing-periods-detail-indices', 'lab-etf-timing-periods-detail-etfs']) {
      const fold = screen.getByTestId(id) as HTMLDetailsElement
      expect(fold.tagName).toBe('DETAILS')
      expect(fold.open).toBe(false)
    }
    const idx = rowsOf('lab-etf-timing-periods-index-rows')
    expect(idx).toHaveLength(15)
    const hs300 = idx.find(tr => tr.querySelector('th')?.textContent === '沪深300')!
    const src = results.indices.periods.map(p => p.rows.find(x => x.code === 'H00300')!)
    expect(cells(hs300)).toEqual(src.map(s => `${show(s.rule)} / ${show(s.hold)}回撤 ${show(s.ruleDd)} / ${show(s.holdDd)}`))

    const etf = rowsOf('lab-etf-timing-periods-etf-rows')
    expect(etf).toHaveLength(81)
    const best = [...results.etfs.fiveYear.rows].sort((a, b) => (b.rule - b.hold) - (a.rule - a.hold))[0]
    expect(etf[0].querySelector('th')?.textContent).toContain(best.name)
    expect(cells(etf[0]).slice(0, 2)).toEqual([show(best.rule), show(best.hold)])
    expect(cells(etf[0])[2]).toBe(`+${(best.rule - best.hold).toFixed(1)}`)

    const read = screen.getByTestId('lab-etf-timing-periods-read').textContent ?? ''
    for (const t of ['起点很重要', '规则平均只有四分之一的时间在场', 'Train 优选组在这次回测里也更亮眼', '赢在 A 股的成长、周期、中小盘', '证据的分量']) expect(read).toContain(t)
    expect(read).toContain('近五年规则年化中位数 9.6%，一直持有是 −5.4%，44 只里 40 只规则更高')
    expect(read).toContain('规则 6.8%，一直持有 5.3%，12 只里只有 6 只更高')
    expect(read).toContain('在场时间中位数是 26%')
    expect(read).toContain('是 16.0% 和 16.5%，没选的 45 只是 4.5%')
    expect(read).toContain('没选的 45 只里也有 30 只（三分之二）规则比一直持有更高')
    expect(read).toContain('18 只里 8 只更高，规则 6.8%，一直持有 7.3%')
    expect(read).toContain('2011–2018 年（15 个指数里 10 个规则更高）与 2005–2010 年（15 个里 5 个）')

    const limits = screen.getByTestId('lab-etf-timing-periods-limits').textContent ?? ''
    for (const t of ['先算后登记', 'ETF 历史短，彼此又很像', '不能逐个数字相比', '回测略偏乐观', '数字会有小变动']) expect(limits).toContain(t)
    const sources = screen.getByTestId('lab-etf-timing-periods-sources').textContent ?? ''
    expect(sources).toContain('东方财富前复权日线，共 84 只，截至 2026-11-27')
    expect(sources).toContain('这次没有重算')

    const text = screen.getByTestId('lab-etf-timing-periods').textContent ?? ''
    expect(text).toContain('L-004 仍是「部分通过」，L-056 的预注册等级仍是「部分确认」（页面归不通过）')
    expect(text).toContain('不构成买卖建议')
  })

  it('登记在「A 股 / 港股 · 择时与仓位」，标「只描述」；全部汇总里三条相关条目指向它且结论不变', () => {
    const s = LAB_STUDIES.find(x => x.id === 'lab-etf-timing-periods')
    expect(s?.tab).toBe('cn')
    expect(s?.group).toBe('timing')
    expect(s?.status).toBe('note')
    expect(s?.statusText).toBe('只描述')
    expect(s?.date).toBe('2026-11-29')
    expect(s?.summary).toContain('3.7% 对一直持有 3.9%，最大回撤 −31.3% 对 −60.0%')

    const by = (id: string) => STRATEGY_SUMMARY.find(x => x.id === id)
    expect(STRATEGY_SUMMARY.some(x => x.id === 'L-063')).toBe(false)
    expect(by('L-003')?.verdict).toBe('conditional')
    expect(by('L-003')?.link).toEqual({ path: '/invest/strategy-lab', hash: 'lab-etf-timing-periods' })
    expect(by('L-004')?.verdict).toBe('conditional')
    expect(by('L-004')?.verdictText).toBe('部分通过 · 影子运行 · 可靠度复核（L-128）：中')
    expect(by('L-004')?.link).toEqual({ path: '/invest/strategy-lab', hash: 'lab-v01' })
    expect(by('L-056')?.verdict).toBe('unreliable')
    expect(by('L-056')?.verdictText).toBe('不通过')
    expect(by('L-056')?.link).toEqual({ path: '/invest/strategy-lab', hash: 'lab-etf-timing-confirm' })
    expect(by('L-004')?.when).toContain('2019–2021 年的 ETF 牛市里，12 只中有 2 只年化更高')
    for (const id of ['L-003', 'L-004', 'L-056']) {
      expect(by(id)?.why, id).toContain('L-063')
    }
  })
})
