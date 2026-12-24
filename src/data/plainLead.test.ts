import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import type { Company } from './companies'
import { plainLeadOf } from './plainLead'
import { PAUSED_SCENARIO_CHANGE, type ScenarioCurrency } from './scenarioPrice'
import { buildResolvedCompanies } from './companyShardBuild'
import { toListCompany } from './companyList'

const make = (over: Partial<Company> & { price?: number; triple?: [number, number, number] | null; currency?: ScenarioCurrency; change?: string; mr?: Partial<NonNullable<Company['marketRefresh']>> } = {}): Company => {
  const { price = 50, triple = [40, 60, 90], currency = 'USD', change = '+1%', mr, ...rest } = over
  return {
    code: 'ZZZT', name: '测试', market: 'us', sector: '工业', batch: '', rating: '观察', headline: '观察：TTM PE 41.0×，基准 -1% ÷ 悲观 −68%，不成立',
    metrics: [], thesis: [], risk: [], next: [], asOf: '',
    scenarios: triple ? ['悲观', '基准', '乐观'].map((name, i) => ({ name, price: { status: 'ok' as const, value: triple[i], currency }, change, logic: '' })) as unknown as Company['scenarios'] : undefined,
    marketRefresh: { checkedAt: '2026-12-23', priceDate: '2026-12-23', price, currency: 'USD', source: '', originalAsOf: '', trailingPE: 41.2, high52: 100, ...mr },
    ...rest,
  }
}

describe('没重看过的公司配一句大白话', () => {
  it('按股价落在上次估价的哪一段给说法', () => {
    expect(plainLeadOf(make({ price: 60 }))).toBe('先不买。股价已经不低于上次估的合理价。股价约是过去一年利润的 41 倍，比一年里最高的时候低 40%。')
    expect(plainLeadOf(make({ price: 50 }))).toContain('先不买。照上次的估价，往上约 20%，往下约 20%，不够划算。')
    expect(plainLeadOf(make({ price: 42 }))).toContain('可以留意，先别急着买。照上次的估价，往上约 43%，往下约 5%；估价旧了，要先看新财报。')
    expect(plainLeadOf(make({ price: 39 }))).toContain('先查清楚。股价比上次最差的估价还低')
  })

  it('评级是回避的，再划算也写先别碰', () => {
    expect(plainLeadOf(make({ price: 42, rating: '回避（财报对不上）' }))).toContain('先别碰。照上次的估价，往上约 43%，往下约 5%，但上次看完的结论是避开。')
    expect(plainLeadOf(make({ price: 70, rating: '回避' }))).toMatch(/^先别碰。股价已经不低于上次估的合理价。/)
  })

  it('估价停用、没有估价、不是同一种钱时，不比价', () => {
    const none = /^先看着。这家还没有能用的估价/
    expect(plainLeadOf(make({ change: PAUSED_SCENARIO_CHANGE }))).toMatch(none)
    expect(plainLeadOf(make({ triple: null }))).toMatch(none)
    expect(plainLeadOf(make({ currency: 'CNY' }))).toMatch(none)
  })

  it('股价没核实过就不下结论；没有的数不写', () => {
    expect(plainLeadOf(make({ mr: { tradability: 'unverified' } }))).toBeUndefined()
    expect(plainLeadOf(make({ marketRefresh: undefined }))).toBeUndefined()
    expect(plainLeadOf(make({ price: 60, mr: { trailingPE: null, high52: null } }))).toBe('先不买。股价已经不低于上次估的合理价。')
    expect(plainLeadOf(make({ price: 60, mr: { trailingPE: 180, high52: 61 } }))).toContain('股价超过过去一年利润的 100 倍，很贵，接近一年里最高的价。')
  })

  it('公司库：没重看过的都有，重看过的不加，列表也带着', async () => {
    const read = async (p: string): Promise<unknown> => { try { return JSON.parse(readFileSync(`public/data/${p}`, 'utf8')) } catch { return null } }
    const us = await buildResolvedCompanies('us', read, ['MSFT', 'ECL', 'TSCO'])
    expect(us.get('MSFT')?.plainLead).toBeUndefined()
    for (const code of ['ECL', 'TSCO']) {
      const c = us.get(code)!
      expect(c.plainLead).toMatch(/^(先|可以留意)/)
      expect(c.plainLead).not.toMatch(/TTM|PE|基准|悲观|赔率|MISSING/)
      expect(toListCompany(c).plainLead).toBe(c.plainLead)
      expect(c.headline).not.toBe(c.plainLead)
    }
  }, 60000)
})
