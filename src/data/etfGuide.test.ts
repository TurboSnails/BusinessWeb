import { describe, expect, it } from 'vitest'
import { ETF_COUNT, ETF_DISCLAIMER, ETF_SCHOOLS, type EtfItem } from './etfGuide'

const BATCH1 = ['IWM', 'QUAL', 'USMV', 'ACWV', 'EFAV', 'SOXX', 'TLT', 'SLV', 'IBIT'] as const

const allEtfs = (): EtfItem[] => ETF_SCHOOLS.flatMap(s => s.etfs)

const byTicker = (ticker: string): EtfItem => {
  const hit = allEtfs().find(e => e.ticker === ticker)
  expect(hit, ticker).toBeTruthy()
  return hit!
}

describe('etfGuide data integrity', () => {
  it('流派与条目计数一致，ticker 唯一，必填字段非空', () => {
    const all = allEtfs()
    expect(all.length).toBe(ETF_COUNT)
    expect(new Set(all.map(e => e.ticker)).size).toBe(all.length)
    for (const e of all) {
      for (const key of ['ticker', 'name', 'issuer', 'tracks', 'focus', 'intro', 'fit', 'risk'] as const) {
        expect(e[key].trim().length, `${e.ticker}.${key}`).toBeGreaterThan(0)
      }
    }
  })

  it('各卡片均有核验日期和 HTTPS 原始资料，组合覆盖每只产品', () => {
    for (const e of allEtfs()) {
      if (!e.verification) throw new Error(e.ticker + ' 未附出处')
      expect(e.verification.checkedAt, e.ticker).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(new Set(e.verification.sources.map(s => s.url)).size, e.ticker).toBeGreaterThanOrEqual(e.ticker.split('/').length)
      for (const s of e.verification.sources) {
        expect(s.url, e.ticker).toMatch(/^https:\/\//)
        if (s.asOf !== undefined) expect(s.asOf, e.ticker).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      }
    }
  })

  it('iShares 九只均有官方产品页', () => {
    for (const ticker of BATCH1) {
      const e = byTicker(ticker)
      expect(e.verification?.sources.some(s => s.url.includes('ishares.com/us/products/')), ticker).toBe(true)
      expect(e.issuer).toMatch(/iShares/)
    }
  })

  it('第一批关键结构字段与官网核验一致', () => {
    expect(byTicker('QUAL').tracks).toContain('Sector Neutral Quality')
    expect(byTicker('ACWV').name).toBe('iShares MSCI Global Min Vol Factor ETF')
    expect(byTicker('ACWV').tracks).toMatch(/All Country World Minimum Volatility/)
    expect(byTicker('TLT').tracks).toContain('ICE US Treasury 20+ Year Bond')
    expect(byTicker('SLV').tracks).toMatch(/LBMA Silver Price/)
    expect(byTicker('IBIT').name).toBe('iShares Bitcoin Trust ETF')
    expect(byTicker('IBIT').tracks).toContain('CME CF Bitcoin Reference Rate')
    expect(byTicker('SOXX').tracks).toContain('NYSE Semiconductor')
    expect(byTicker('USMV').tracks).toContain('MSCI USA Minimum Volatility')
    expect(byTicker('EFAV').tracks).toContain('MSCI EAFE Minimum Volatility')
    expect(byTicker('IWM').tracks).toContain('Russell 2000')
  })

  it('总说明不固化某一轮 ticker 清单，也不暴露技术字段名', () => {
    expect(ETF_DISCLAIMER).toMatch(/核验日期和原始资料/)
    expect(ETF_DISCLAIMER).not.toMatch(/verification\.checkedAt/)
    expect(ETF_DISCLAIMER).not.toMatch(/本轮已核验 .+、.+、/)
  })

  it('第一批 intro 不含易变费率数字', () => {
    for (const ticker of BATCH1) {
      expect(byTicker(ticker).intro, ticker).not.toMatch(/\d+\.\d+\s*%/)
    }
  })
})
