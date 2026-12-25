import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import type { Company } from './companies'
import { buildResolvedCompanies } from './companyShardBuild'
import { plainLeadOf } from './plainLead'
import { recentReviewOf } from './recentReview'
import { PAUSED_SCENARIO_CHANGE } from './scenarioPrice'

const read = async (p: string): Promise<unknown> => { try { return JSON.parse(readFileSync(`public/data/${p}`, 'utf8')) } catch { return null } }
const refs = (JSON.parse(readFileSync('public/data/company-refs.json', 'utf8')) as { items: Record<string, { w?: { d: string; g: number }; x?: unknown }> }).items

const make = (over: Partial<Company> = {}, price = 50): Company => ({
  code: '000001', name: '测试', market: 'cn', sector: '工业', batch: '', rating: '观察', headline: '', metrics: [], thesis: [], risk: [], next: [], asOf: '',
  researchReport: 'research/cn-valuation-2026-12-17/index.html#cn-000001',
  scenarios: [20, 38, 60].map((value, i) => ({ name: ['悲观', '基准', '乐观'][i], price: { status: 'ok' as const, value, currency: 'CNY' as const }, change: '', logic: '' })) as unknown as Company['scenarios'],
  marketRefresh: { checkedAt: '2026-12-24', priceDate: '2026-12-24', price, currency: 'CNY', source: '', originalAsOf: '' },
  ...over,
} as Company)

describe('12 月按最新财报看过、只有三档价的公司', () => {
  it('便宜价按「往上是往下两倍」算；旧报告、停用的估价、不同的钱都不认', () => {
    expect(recentReviewOf(make())).toEqual({ date: '2026-12-17', low: 20, base: 38, gate: 26 })
    expect(recentReviewOf(make({ researchReport: 'research/cn-finance-2026-10-07/000001.md' }))).toBeUndefined()
    expect(recentReviewOf(make({ researchReport: undefined }))).toBeUndefined()
    const paused = make(); paused.scenarios![0].change = PAUSED_SCENARIO_CHANGE
    expect(recentReviewOf(paused)).toBeUndefined()
    const other = make(); other.marketRefresh!.currency = 'HKD'
    expect(recentReviewOf(other)).toBeUndefined()
  })

  it('说清哪天看过、多少钱才便宜', () => {
    expect(plainLeadOf(make())).toBe('先不买。12 月 17 日按最新财报看过，约 26 元以下才够便宜，还要再跌约 48%。')
    expect(plainLeadOf(make({}, 25))).toContain('可以留意，先别急着买。12 月 17 日按最新财报看过，约 26 元以下算够便宜，现在已经到了')
    expect(plainLeadOf(make({ rating: '回避' }))).toBe('先别碰。12 月 17 日按最新财报看过，结论是避开。')
    expect(plainLeadOf(make({ rating: '等待证据' }))).toMatch(/^先不碰。12 月 17 日按最新财报看过，还缺关键证据/)
  })

  it('真实数据：不再写「没仔细看过」「电脑粗算」，提醒和搜索用的也是看过的价', async () => {
    for (const [market, codes] of [['cn', ['000333', '600985', '000831']], ['hk', ['00148', '06869']], ['us', ['OKTA', 'TWLO']]] as const) {
      const list = await buildResolvedCompanies(market, read, [...codes])
      for (const code of codes) {
        const c = list.get(code)!, r = recentReviewOf(c)!, ref = refs[`${market}:${code}`]
        expect(c.plainLead, code).toMatch(/^先不买。12 月 \d+ 日按最新财报看过，约 [\d.]+ (元|港元|美元)以下才够便宜/)
        expect(c.plainLeadAt, code).toBeUndefined()
        expect(ref.w, code).toEqual({ d: r.date, g: Math.round(r.gate * 100) / 100 })
        expect(ref.x, code).toBeUndefined()
      }
    }
  }, 60000)
})
