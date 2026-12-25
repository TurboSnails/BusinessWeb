import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import type { Company } from './companies'
import { plainLeadOf, shortVerdictOf } from './plainLead'
import { roughPriceOf } from './roughPrice'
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

  it('有电脑粗算的，用粗算的便宜价说话，写清是粗算、用到哪期财报', () => {
    const avy = (price: number, over: Partial<Company> = {}) => plainLeadOf(make({ code: 'AVY', price, mr: { trailingPE: null, high52: null }, ...over }))
    const gate = roughPriceOf(make({ code: 'AVY' }))!.gate!
    expect(avy(gate * 1.25)).toMatch(/^先不买。和它自己过去四年比，约 \d+ 美元以下才算便宜，还要再跌约 20%。这是电脑用到 2026 年 \d+ 月的财报粗算的，误差常有两成。股价约是过去一年利润的 \d+(\.\d)? 倍。$/)
    expect(avy(gate * 0.9)).toMatch(/^看着便宜，先别急着买。.*现在已经到了；便宜往往有原因，要先看最新财报。/)
    expect(avy(gate * 0.9, { rating: '回避' })).toMatch(/^先别碰。上次看完的结论是避开。/)
    expect(avy(gate * 0.9, { name: '*ST测试' })).toMatch(/^先别碰。这只股票挂着 ST/)
  })

  it('公司库：没重看过的都有，重看过的不加，列表也带着', async () => {
    const read = async (p: string): Promise<unknown> => { try { return JSON.parse(readFileSync(`public/data/${p}`, 'utf8')) } catch { return null } }
    const us = await buildResolvedCompanies('us', read, ['MSFT', 'ECL', 'AVY'])
    expect(us.get('MSFT')?.plainLead).toBeUndefined()
    for (const code of ['ECL', 'AVY']) {
      const c = us.get(code)!
      expect(c.plainLead).toMatch(/^(先|可以留意|看着便宜，先别急着买)/)
      expect(c.plainLead).not.toMatch(/TTM|PE|基准|悲观|赔率|MISSING/)
      expect(toListCompany(c).plainLead).toBe(c.plainLead)
      expect(c.headline).not.toBe(c.plainLead)
    }
  }, 60000)
})

describe('公司页股价下面那一行', () => {
  const reviewed = (over: Parameters<typeof make>[0] = {}) => shortVerdictOf(make({ triple: [40, 70, 90], ...over }))
  it('重看过的：先不买、再跌多少；到价了、要避开的另说', () => {
    expect(reviewed({ price: 100 })).toBe('先不买 · 再跌 50% 才便宜（50 美元）')
    expect(reviewed({ price: 49 })).toBe('到便宜价了，先看最新消息（50 美元）')
    expect(reviewed({ rating: '回避' })).toBe('先不碰')
    expect(reviewed({ rating: '等待证据' })).toBe('先不碰')
    expect(reviewed({ name: 'ST测试' })).toBe('先不碰')
    expect(reviewed({ triple: null })).toBeUndefined()
    expect(reviewed({ mr: { tradability: 'unverified' } })).toBeUndefined()
  })

  it('没细看过的：写明是粗算；算不出来的只给前半句', () => {
    const c = (code: string, price: number) => { const x = make({ code, price }); return shortVerdictOf({ ...x, plainLead: plainLeadOf(x) }) }
    const gate = roughPriceOf(make({ code: 'AVY' }))!.gate!
    expect(c('AVY', gate * 1.25)).toMatch(/^先不买 · 粗算再跌约 20% 才便宜（\d+ 美元）$/)
    expect(c('AVY', gate * 0.9)).toMatch(/^看着便宜，先查原因（\d+ 美元）$/)
    expect(c('ZZZT', 60)).toBe('先不买')
  })
})
