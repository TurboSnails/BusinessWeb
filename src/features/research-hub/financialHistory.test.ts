import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import type { PrefillItem } from '../dcf/autofill.ts'
import { resetDataJsonCache } from '../../utils/dataJson.ts'
import {
  annualEnd,
  buildFinancialHistory,
  filingCurrencyOf,
  netMarginOf,
  normalizePrefillCode,
  prefillKey,
  prefillVenueOf,
  lookupFinancialHistory,
  resetFinancialHistoryCache,
} from './financialHistory.ts'

const YI = 1e8

function item(over: Partial<PrefillItem> = {}): PrefillItem {
  return {
    m: 'cn',
    c: '600519',
    n: '贵州茅台',
    g: [],
    px: 1400,
    pxDate: '2026-12-16',
    ccy: 'CNY',
    fy: '2025-12-31',
    years: [
      ['2025', 1688 * YI, 615 * YI, 31 * YI, 22 * YI, null, 0, 823 * YI, 2446 * YI],
      ['2024', 1709 * YI, 925 * YI, 47 * YI, null, null, null, 800 * YI, 2200 * YI],
      ['2023', 1477 * YI, 666 * YI, 26 * YI, null, null, null, 700 * YI, 2000 * YI],
    ],
    cash: 100 * YI,
    inv: 0,
    debt: 0,
    shares: 12.56 * YI,
    interest: 0,
    pretax: 1000 * YI,
    tax: 250 * YI,
    ebitda: 900 * YI,
    ni: 823 * YI,
    beta: 1,
    betaRaw: 1,
    betaWeeks: 100,
    src: 'https://emweb.securities.eastmoney.com/example',
    at: '2026-12-15',
    cfc: 'CNY',
    ...over,
  }
}

describe('market / code 别名', () => {
  it('adr / ndx 落到美股预填库', () => {
    expect(prefillVenueOf('adr')).toBe('us')
    expect(prefillVenueOf('ndx')).toBe('us')
    expect(prefillVenueOf('us')).toBe('us')
    expect(prefillVenueOf('hk')).toBe('hk')
    expect(prefillVenueOf('cn')).toBe('cn')
  })

  it('港股 700 / 0700 / 00700 同一键；美股类别股统一点号', () => {
    expect(normalizePrefillCode('hk', '700')).toBe('00700')
    expect(normalizePrefillCode('hk', '0700')).toBe('00700')
    expect(normalizePrefillCode('hk', '00700.HK')).toBe('00700')
    expect(prefillKey('hk', '0700')).toBe('hk:00700')
    expect(normalizePrefillCode('us', 'brk-b')).toBe('BRK.B')
    expect(normalizePrefillCode('cn', '519')).toBe('000519')
  })
})

describe('币种与缺口', () => {
  it('有 fx 时报表原币 ≠ 报价币种；金额列示用报价币', () => {
    const pdd = item({
      m: 'us',
      c: 'PDD',
      n: '拼多多',
      ccy: 'USD',
      cfc: 'CNY',
      fx: { from: 'CNY', rate: 0.15, date: '2026-12-17', src: 'cfets-ccpr' },
      years: [['2025', 64e9, 15e9, null, null, 1e9, null, 14e9, 60e9]],
      ttm: undefined,
      pretax: 20e9,
      tax: 4e9,
    })
    expect(filingCurrencyOf(pdd)).toBe('CNY')
    const view = buildFinancialHistory(pdd)
    expect(view.status).toBe('ok')
    expect(view.amountCurrency).toBe('USD')
    expect(view.filingCurrency).toBe('CNY')
    expect(view.cashFlowCurrency).toBe('CNY')
    expect(view.currencyNotes.some((n) => n.includes('报表原币 CNY，已折算为报价币种 USD'))).toBe(true)
    expect(view.periods[0].capex).toBeNull()
    expect(view.periods[0].fcf).toBeNull()
    expect(view.periods[0].gaps).toContain('资本开支缺失')
    expect(view.periods[0].gaps).not.toContain('营收缺失')
  })

  it('缺失不当零：null 利润率与 FCF', () => {
    expect(netMarginOf(null, 10)).toBeNull()
    expect(netMarginOf(0, 10)).toBeNull()
    expect(netMarginOf(100, 25)).toBe(0.25)
    const thin = item({
      years: [['2025', 100 * YI, null, null, null, null, null, null, null]],
      ttm: undefined,
    })
    const view = buildFinancialHistory(thin)
    expect(view.periods[0].revenue).toBe(100 * YI)
    expect(view.periods[0].ocf).toBeNull()
    expect(view.periods[0].capex).toBeNull()
    expect(view.periods[0].netIncome).toBeNull()
    expect(view.periods[0].fcf).toBeNull()
    expect(view.periods[0].netMargin).toBeNull()
  })

  it('金融不硬算 FCF，即使 OCF/Capex 齐全', () => {
    const bank = item({
      c: '000001',
      n: '平安银行',
      fin: true,
      org: '银行',
      years: [['2025', 130 * YI, 300 * YI, 3 * YI, 4 * YI, null, null, 42 * YI, 450 * YI]],
      ttm: { end: '2026-09-30', rev: 133 * YI, ocf: 500 * YI, capex: 2 * YI, sbc: null, int: null, ni: 43 * YI },
    })
    const view = buildFinancialHistory(bank)
    expect(view.financial).toBe(true)
    expect(view.periods.every((p) => p.fcf == null)).toBe(true)
    expect(view.methodNotes.some((n) => n.includes('自由现金流公式不适用'))).toBe(true)
    expect(view.periods.at(-1)?.kind).toBe('ttm')
    expect(view.periods.at(-1)?.revenue).toBe(133 * YI)
  })

  it('TTM 不新于财年则不单列；年报旧→新', () => {
    const view = buildFinancialHistory(item({
      ttm: { end: '2025-12-31', rev: 1, ocf: 1, capex: 1, sbc: null, int: null, ni: 1 },
    }))
    expect(view.periods.map((p) => p.label)).toEqual(['2023', '2024', '2025'])
    expect(view.gaps.some((g) => g.includes('无可用 TTM'))).toBe(true)

    const withTtm = buildFinancialHistory(item({
      ttm: { end: '2026-09-30', rev: 171 * YI, ocf: 100 * YI, capex: 2 * YI, sbc: null, int: 0, ni: 82 * YI },
    }))
    expect(withTtm.periods.map((p) => p.label)).toEqual(['2023', '2024', '2025', 'TTM'])
    expect(withTtm.periods.at(-1)?.fcf).not.toBeNull()
  })

  it('无条目 → empty', () => {
    expect(buildFinancialHistory(null).status).toBe('empty')
    expect(buildFinancialHistory(item({ years: [] })).status).toBe('empty')
  })

  it('annualEnd：仅最近财年带精确日，历史年不硬填 12-31（NVDA 非自然年度）', () => {
    const nvda = item({
      m: 'us',
      c: 'NVDA',
      n: '英伟达',
      ccy: 'USD',
      cfc: 'USD',
      fy: '2026-01-25',
      years: [
        ['2026', 100 * YI, 40 * YI, 5 * YI, null, null, null, 30 * YI, 50 * YI],
        ['2025', 80 * YI, 30 * YI, 4 * YI, null, null, null, 20 * YI, 40 * YI],
        ['2024', 60 * YI, 20 * YI, 3 * YI, null, null, null, 10 * YI, 30 * YI],
      ],
      ttm: undefined,
    })
    expect(annualEnd(nvda, '2026')).toBe('2026-01-25')
    expect(annualEnd(nvda, '2025')).toBeNull()
    expect(annualEnd(nvda, '2024')).toBeNull()
    const view = buildFinancialHistory(nvda)
    expect(view.periods.map((p) => [p.label, p.end])).toEqual([
      ['2024', null],
      ['2025', null],
      ['2026', '2026-01-25'],
    ])
    expect(view.periods.every((p) => p.end !== `${p.label}-12-31`)).toBe(true)
  })

  it('金额不再次乘汇率：有 fx 时原样用 years 数值（发布库已折过一次）', () => {
    const raw = 64_370_999_712
    const pdd = item({
      m: 'us',
      c: 'PDD',
      n: '拼多多',
      ccy: 'USD',
      cfc: 'CNY',
      fx: { from: 'CNY', rate: 0.14906018, date: '2026-12-17', src: 'cfets-ccpr' },
      years: [['2025', raw, 15e9, null, null, 1e9, null, 14e9, 60e9]],
      ttm: undefined,
    })
    const view = buildFinancialHistory(pdd)
    expect(view.periods[0].revenue).toBe(raw)
    expect(view.periods[0].revenue).not.toBe(raw * 0.14906018)
    expect(view.currencyNotes.some((n) => n.includes('已折算为报价币种'))).toBe(true)
  })
})

describe('共享加载与换股不串', () => {
  beforeEach(() => { resetFinancialHistoryCache(); resetDataJsonCache() })
  afterEach(() => { resetFinancialHistoryCache(); resetDataJsonCache() })

  it('lookup 用规范化键命中；abort 不污染结果', async () => {
    const lib = {
      schemaVersion: 1 as const,
      generatedAt: '2026-12-17T00:00:00.000Z',
      riskFree: {
        cn: { value: 1.5, date: '2026-12-16', label: '中国10年期国债' },
        us: { value: 4.8, date: '2026-12-15', label: '美国10年期国债' },
      },
      universe: 2,
      issues: [],
      items: [
        item({ m: 'hk', c: '00700', n: '腾讯控股', ccy: 'HKD', cfc: 'CNY', fx: { from: 'CNY', rate: 1.17, date: '2026-12-17' } }),
        item({ m: 'us', c: 'AAPL', n: '苹果', ccy: 'USD', cfc: 'USD' }),
      ],
    }
    const fetcher: typeof fetch = async () =>
      new Response(JSON.stringify({
        ...lib,
        source: [{ id: 'test', url: null, fetchedAt: null }],
        asOf: '2026-12-16',
        frequency: 'daily',
        expectedLagDays: 3,
        calendar: 'us',
        units: {},
        currency: null,
        status: 'complete',
      }), { status: 200, headers: { 'content-type': 'application/json' } })

    const hk = await lookupFinancialHistory('hk', '700', { fetcher })
    expect(hk.status).toBe('ok')
    expect(hk.name).toBe('腾讯控股')
    expect(hk.filingCurrency).toBe('CNY')
    expect(hk.amountCurrency).toBe('HKD')

    const us = await lookupFinancialHistory('adr', 'AAPL', { fetcher })
    expect(us.name).toBe('苹果')
    expect(us.amountCurrency).toBe('USD')

    const ac = new AbortController()
    ac.abort()
    await expect(lookupFinancialHistory('hk', '00700', { fetcher, signal: ac.signal })).rejects.toSatisfy(
      (e: unknown) => (e as { name?: string }).name === 'AbortError',
    )
  })
})
