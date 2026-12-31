import { describe, expect, it } from 'vitest'
import { buildScreenerCsv, csvCell } from './csv'
import type { ScreenerRow } from './rows'

const row = (name: string): ScreenerRow => ({
  index: 0,
  id: 'US.EQ',
  issuer: '0000000001',
  tickers: ['EQ'],
  name,
  exchange: 'Nasdaq',
  sector: 8,
  sectorName: '信息技术',
  reportCcy: 'USD',
  fyEnd: '12-31',
  lastForm: '10-K',
  filed: '2026-02-20',
  periodEnd: '2025-12-31',
  ttmEnd: '2025-12-31',
  sharesAsOf: '2026-01-15',
  flags: 4096,
  v: { revenue: 1200, netIncome: 50, netMargin: 0.04, roe: 0.1, revenueYoY: 0.05, publicFloat: 1e9, fcf: 10 },
})

describe('选股器 CSV', () => {
  it('公式开头的名称加单引号，首行写来源与截止日', () => {
    expect(csvCell('=CMD')).toBe("'=CMD")
    const text = buildScreenerCsv([row('=HACK')], ['revenue', 'netMargin'], '2026-12-18')
    expect(text.startsWith('\uFEFF')).toBe(true)
    expect(text).toContain('SEC EDGAR')
    expect(text).toContain('2026-12-18')
    expect(text).toContain("'=HACK")
    expect(text).toContain('口径待核')
    expect(text).not.toContain(',pe,')
  })
})
