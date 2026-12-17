import { describe, expect, it } from 'vitest'
import type { PrefillItem } from '../dcf/autofill'
import { buildFinancialHistory, type FinancialHistoryView, type HistoryPeriod } from '../research-hub/financialHistory.ts'
import { annualFacts } from './annualFacts'

const YI = 1e8
const TODAY = '2026-12-18'

function period(over: Partial<HistoryPeriod> & Pick<HistoryPeriod, 'kind' | 'label'>): HistoryPeriod {
  return {
    end: null,
    revenue: null,
    netIncome: null,
    ocf: null,
    capex: null,
    fcf: null,
    netMargin: null,
    gaps: [],
    ...over,
  }
}

function view(over: Partial<FinancialHistoryView> = {}): FinancialHistoryView {
  return {
    status: 'ok',
    name: '测试',
    amountCurrency: 'CNY',
    filingCurrency: 'CNY',
    cashFlowCurrency: 'CNY',
    quoteCurrency: 'CNY',
    financial: false,
    org: null,
    fiscalYearEnd: '2025-12-31',
    sourceUrl: 'https://example.test/src',
    fetchedAt: '2026-12-15',
    asOf: '2026-12-16',
    fx: null,
    ah: null,
    fxGap: null,
    currencyNotes: ['表中金额为 CNY', '不应出现在 note'],
    methodNotes: ['冗长方法说明不应出现在 note'],
    gaps: ['视图缺口不应变成 debug warning'],
    periods: [],
    freshness: null,
    ...over,
  }
}

describe('annualFacts', () => {
  it('有精确期末：÷1e8、净利率×100（仅营收>0），disclosed 不为采集日；note 不含 sourceURL/currencyNotes', () => {
    const v = view({
      periods: [
        period({
          kind: 'annual',
          label: '2025',
          end: '2025-12-31',
          revenue: 168.856447276 * YI,
          netIncome: 82.3 * YI,
          ocf: 61.5 * YI,
          fcf: 50 * YI,
          netMargin: 82.3 / 168.856447276,
        }),
      ],
    })
    const r = annualFacts(v, TODAY)
    const rev = r.facts.find((f) => f.metric === 'revenue')
    expect(rev).toMatchObject({
      window: 'annual',
      period: '2025',
      end: '2025-12-31',
      disclosed: null,
      asOf: '2026-12-16',
      value: 168.856447276,
      unit: '亿CNY',
      source: 'https://example.test/src',
    })
    expect(rev?.note).not.toMatch(/example\.test|不应出现|冗长/)
    expect(r.facts.find((f) => f.metric === 'margin')?.value).toBeCloseTo((82.3 / 168.856447276) * 100, 12)
    expect(r.warning).toBeUndefined()
    expect(annualFacts(view({
      periods: [period({ kind: 'annual', label: '2025', end: '2025-12-31', revenue: 0, netIncome: 1, ocf: 1, fcf: 1, netMargin: null })],
    }), TODAY).facts.some((f) => f.metric === 'margin')).toBe(false)
  })

  it('上年 end 严格为 null 且标签相邻：可作同比基数，不猜期末、不单独出上年事实', () => {
    const v = view({
      periods: [
        period({ kind: 'annual', label: '2024', end: null, revenue: 100 * YI, netIncome: 20 * YI }),
        period({
          kind: 'annual',
          label: '2025',
          end: '2025-12-31',
          revenue: 120 * YI,
          netIncome: -5 * YI,
          ocf: 1,
          fcf: 1,
          netMargin: -5 / 120,
        }),
      ],
    })
    const r = annualFacts(v, TODAY)
    expect(r.facts.every((f) => f.period === '2025')).toBe(true)
    expect(r.facts.some((f) => f.period === '2024')).toBe(false)
    const rg = r.facts.find((f) => f.metric === 'revenueGrowth')
    const pg = r.facts.find((f) => f.metric === 'profitGrowth')
    expect(rg).toMatchObject({ value: 20, unit: '%' })
    expect(rg?.note).toMatch(/上年只有年度标签/)
    expect(pg?.value).toBe((-5 - 20) / 20 * 100)
    expect(pg?.note).toMatch(/转亏/)
  })

  it('时间链、非法期末、期末与标签冲突、重复年份均拒绝', () => {
    const ok = period({
      kind: 'annual',
      label: '2025',
      end: '2025-12-31',
      revenue: 10 * YI,
      netIncome: 1 * YI,
      ocf: 1,
      fcf: 1,
      netMargin: 0.1,
    })
    expect(annualFacts(view({ periods: [ok], fetchedAt: '2025-12-30' }), TODAY).facts).toEqual([])
    expect(annualFacts(view({ periods: [ok], asOf: '2026-12-19' }), TODAY).facts).toEqual([])
    expect(annualFacts(view({ periods: [{ ...ok, end: '2026-02-30' }] }), TODAY).facts).toEqual([])
    expect(annualFacts(view({ periods: [{ ...ok, end: '2024-12-31' }] }), TODAY).facts).toEqual([])
    expect(annualFacts(view({
      periods: [
        period({ kind: 'annual', label: '2025', end: '2025-12-31', revenue: 100 * YI, netIncome: 10 * YI, ocf: 1, fcf: 1, netMargin: 0.1 }),
        period({ kind: 'annual', label: '2025', end: '2025-12-31', revenue: 200 * YI, netIncome: 20 * YI, ocf: 1, fcf: 1, netMargin: 0.1 }),
      ],
    }), TODAY).facts).toEqual([])
  })

  it('TTM 分窗无同比；非相邻或基数≤0 不做同比', () => {
    const v = view({
      periods: [
        period({ kind: 'annual', label: '2023', end: null, revenue: 100 * YI, netIncome: 10 * YI }),
        period({
          kind: 'annual',
          label: '2025',
          end: '2025-12-31',
          revenue: 120 * YI,
          netIncome: 12 * YI,
          ocf: 8 * YI,
          fcf: 5 * YI,
          netMargin: 0.1,
        }),
        period({
          kind: 'ttm',
          label: 'TTM',
          end: '2026-09-30',
          revenue: 130 * YI,
          netIncome: 13 * YI,
          ocf: 9 * YI,
          fcf: 6 * YI,
          netMargin: 0.1,
        }),
      ],
    })
    const r = annualFacts(v, TODAY)
    expect(r.facts.filter((f) => f.window === 'ttm').every((f) => f.period === '2026-09-30')).toBe(true)
    expect(r.facts.some((f) => f.metric.endsWith('Growth'))).toBe(false)

    const neg = view({
      periods: [
        period({ kind: 'annual', label: '2024', end: null, revenue: 100 * YI, netIncome: -10 * YI }),
        period({ kind: 'annual', label: '2025', end: '2025-12-31', revenue: 120 * YI, netIncome: 5 * YI, ocf: 1, fcf: 1, netMargin: 5 / 120 }),
      ],
    })
    expect(annualFacts(neg, TODAY).facts.some((f) => f.metric === 'profitGrowth')).toBe(false)
  })

  it('fxGap、跨币无有效汇率、币种非法直接不出事实；金融不出 FCFF；A+H/折算精炼进 note', () => {
    const basePeriod = period({
      kind: 'annual',
      label: '2025',
      end: '2025-12-31',
      revenue: 10 * YI,
      netIncome: 1 * YI,
      ocf: 2 * YI,
      fcf: 1 * YI,
      netMargin: 0.1,
    })
    expect(annualFacts(view({ fxGap: 'RUB/USD', amountCurrency: 'USD', filingCurrency: 'RUB', periods: [basePeriod] }), TODAY).facts).toEqual([])
    expect(annualFacts(view({ amountCurrency: 'USD', filingCurrency: 'CNY', fx: null, periods: [basePeriod] }), TODAY).facts).toEqual([])
    expect(annualFacts(view({ amountCurrency: 'EUR', filingCurrency: 'EUR', periods: [basePeriod] }), TODAY).facts).toEqual([])

    const fin = annualFacts(view({ financial: true, periods: [{ ...basePeriod, fcf: null }] }), TODAY)
    expect(fin.facts.some((f) => f.metric === 'fcf')).toBe(false)

    const ah = annualFacts(view({
      amountCurrency: 'HKD',
      filingCurrency: 'CNY',
      fx: { from: 'CNY', rate: 1.1, date: '2026-12-15', src: 'cfets-ccpr' },
      ah: { code: '600519', px: 1400, pxDate: '2026-12-15', hBeta: 1 },
      periods: [basePeriod],
    }), TODAY)
    expect(ah.facts[0]?.note).toMatch(/折算 1 CNY = 1\.1 HKD/)
    expect(ah.facts[0]?.note).toMatch(/A\+H 财务取自 A 股 600519/)
    expect(ah.facts[0]?.note).not.toMatch(/不应出现|冗长|example\.test/)
  })

  it('非自然财年样本：最新年精确期末出事实，上年标签作同比基数，核算与库一致', () => {
    const item:PrefillItem = {m:'us', c:'NVDA', ccy:'USD', n:'样本', g:[], px:1, pxDate:null, cash:null,
      inv:null,debt:null,shares:null,interest:null,pretax:null,tax:null,ebitda:null,ni:null,
      beta:null,betaRaw:null,betaWeeks:0,src:'https://example.test',fy:'2026-01-25', at:'2026-12-15',
      years:[['2026',215938000000,null,null,null,null,null,120067000000],
        ['2025',130497000000,null,null,null,null,null,72880000000]],
      ttm:{end:'2026-10-25',rev:361808000000,ocf:null,capex:null,sbc:null,int:null,ni:null},
    }
    const hist = buildFinancialHistory(item, { asOf: '2026-12-16' })
    const r = annualFacts(hist, TODAY)

    const annual = r.facts.filter((f) => f.window === 'annual')
    expect(annual.every((f) => f.period === '2026' && f.end === '2026-01-25')).toBe(true)
    expect(r.facts.some((f) => f.period === '2025')).toBe(false)

    const rev = annual.find((f) => f.metric === 'revenue')!
    const profit = annual.find((f) => f.metric === 'profit')!
    expect(rev.value).toBe(215938000000 / YI)
    expect(profit.value).toBe(120067000000 / YI)

    const rg = annual.find((f) => f.metric === 'revenueGrowth')!
    const pg = annual.find((f) => f.metric === 'profitGrowth')!
    expect(rg.value).toBe((215938000000 - 130497000000) / 130497000000 * 100)
    expect(pg.value).toBe((120067000000 - 72880000000) / 72880000000 * 100)
    expect(rg.note).toMatch(/上年只有年度标签/)

    const ttmRev = r.facts.find((f) => f.window === 'ttm' && f.metric === 'revenue')!
    expect(ttmRev).toMatchObject({ period: '2026-10-25', end: '2026-10-25', value: 361808000000 / YI, unit: '亿USD' })
    expect(r.warning).toBeUndefined()
  })
})
