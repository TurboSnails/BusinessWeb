import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { buildResolvedCompanies } from './companyShardBuild'
import { resolveMarket } from './companyCore'
import { buildCompanyListPayload } from './companyListBuild'
import { researchStage } from '../features/signals/maturity'
import type { Company } from './companies'
import { loadCoverage, loadStudies } from './coverage202612/model'
import { studyValuation } from './coverage202612/valuation'

const readJson = async (file: string) => JSON.parse(readFileSync(`public/data/${file}`, 'utf8'))

// 逐家锁住这批原来只含名单占位的公司，避免行情刷新或覆盖层调整后丢失正文。
const initial = {
  us: ['HONA', 'OKTA', 'TWLO', 'VYLR'],
  cn: ['002294'],
  hk: ['00148', '01729', '01888', '02018', '02475', '02476', '02525', '02577', '02706',
    '03308', '03317', '03896', '06082', '06809', '06869', '09678', '09880'],
}

describe('公司研究页的定性分析', () => {
  it('复查过的六家保留证据、反证和独立于专题的公司评级，报价变化只更新反推要求', async () => {
    const keys: string[] = []
    for (const market of ['us', 'hk'] as const) {
      const all = await buildResolvedCompanies(market, readJson)
      for (const [key, study] of await loadStudies(market)) {
        if (!study.evidenceReview) continue
        keys.push(key)
        const c = all.get(key.split(':')[1])!
        expect(c.libraryRating ?? c.rating).toBe(study.rating)
        expect(c.evidenceReview).toEqual(study.evidenceReview)
        expect(study.evidenceReview.stress).toMatch(/\d/)
        expect(study.evidenceReview.up).not.toEqual(study.evidenceReview.down)
        expect(study.sources.every(s => s.locator && s.asOf <= '2026-12-16')).toBe(true)
        expect(new Set(study.sources.map(s => s.url)).size).toBe(study.sources.length)
        const valueAt = (price: number) => studyValuation({
          ...c, marketRefresh: { ...c.marketRefresh!, price, priceDate: '2026-12-16' },
        }, study, '2026-12-16')!
        const first = valueAt(22)
        const second = valueAt(33)
        expect(first.value).toEqual(second.value)
        expect(first.missing).toContain(study.evidenceReview.up)
        const threshold = (price: number) => {
          const eps = price / (market === 'hk' ? 1.1 : 1) / 20
          return study.model.method === 'PS' ? (eps / study.model.cases[1].driver * 100).toFixed(1) + '%' : eps.toFixed(2)
        }
        expect(first.expectations).toContain(threshold(22))
        expect(second.expectations).toContain(threshold(33))
      }
    }
    expect(keys.sort()).toEqual(['hk:02577', 'hk:02706', 'hk:03317', 'hk:06082', 'hk:09880', 'us:VYLR']) // 金山云、云知声 12-25 又重看过，见下一条
  })

  it('云知声用两次回购后的在外股数，Vylor 用归母净利率推算每股盈利', async () => {
    const hk = (await loadCoverage('hk')).get('hk:09678')!
    const us = (await loadStudies('us')).get('us:VYLR')!
    const shares = 74_675_593 - 173_100 - 104_900 - 44_100
    const cents = (n: number) => Math.round(n * 100) / 100
    expect(hk.model.cases.map(c => c.driver)).toEqual([14, 20, 28].map(n => cents(n * 1e8 / shares)))
    expect(us.model.cases.map(c => c.driver)).toEqual([100, 107, 111].map((n, i) => cents(n * [.08, .115, .14][i] / 6.7)))
  })

  it('又重看过的公司：首次覆盖的结论和情景留在存档里', async () => {
    const all = await buildResolvedCompanies('hk', readJson)
    const first = await loadCoverage('hk')
    for (const code of ['03896', '09678']) {
      const c = all.get(code)!
      const archived = (label: string) => c.metrics.find(([k]) => k === label)?.[1]
      expect(c.headline, code).not.toBe(first.get(`hk:${code}`)!.headline)
      expect(archived('上轮结论存档'), code).toBe(first.get(`hk:${code}`)!.headline)
      expect(archived('上轮评级存档'), code).toBe('等待证据')
      expect(archived('上轮情景假设存档'), code).toContain('每股收入')
    }
  })

  it('有手工研究页的美股都能读到护城河或对竞争壁垒的质疑', async () => {
    const all = await buildResolvedCompanies('us', readJson)
    const missing = [...all.values()].filter(c => !c.auto && !c.moat?.some(line => line.trim()))
    expect(missing.map(c => c.code)).toEqual([])
  })

  it.each(['us', 'cn', 'hk'] as const)('%s 补入研究池的公司有经营假设、核查项和可追溯的资料', async market => {
    const all = await buildResolvedCompanies(market, readJson)
    const list = await buildCompanyListPayload(market, readJson)
    for (const code of initial[market]) {
      const c = all.get(code)!
      expect(c.thesis.length, code).toBeGreaterThanOrEqual(2)
      expect(new Set(c.thesis).size, code).toBe(c.thesis.length)
      expect([c.headline, ...c.thesis, ...c.risk, ...c.next].join(' '), code)
        .not.toMatch(/初筛占位|尚未形成投资论点|尚未手工研究|等待行情刷新|尚无手工研究页/)
      expect(c.thesisSource?.title, code).toBeTruthy()
      expect(new URL(c.thesisSource!.url).protocol, code).toBe('https:')
      if (code === 'HONA') continue // 单独维护的原有研究
      const row = list.companies.find(item => item.code === code)!
      expect(c.auto, code).toBe(false)
      expect(c.marketRefresh?.programmatic, code).toBe(false)
      expect(researchStage(row), code).toBe('verified')
      expect(c.researchReport, code).toContain('#' + market + '-' + code)
      expect(c.profile, code).toBeTruthy()
      for (const items of [c.segments, c.pros, c.cons, c.growth, c.moat, c.pitfalls, c.calendar]) {
        expect(items?.length, code).toBeGreaterThan(0)
      }
      expect(c.risk.length, code).toBeGreaterThanOrEqual(3)
      expect(c.bullBear?.verdict, code).toBeTruthy()
      expect(c.discipline?.invalid, code).toBeTruthy()
      expect(c.scenarios?.map(s => s.name), code).toEqual(['悲观', '基准', '乐观'])
      const [low, base, high] = c.scenarios!.map(s => s.price.value!)
      expect(low, code).toBeGreaterThan(0)
      expect(low, code).toBeLessThan(base)
      expect(base, code).toBeLessThan(high)
      expect(row.valuation?.status, code).toBe('conditional')
      expect(row.valuation?.value, code).toMatchObject({ low, base, high, kind: 'future', date: '2027-12-31' })
      expect(row.valuation?.currency, code).toEqual(c.marketRefresh?.currency)
    }
  })

  it('已有实质研究的公司不会被初筛假设覆盖，代码相同的其他市场也不受影响', async () => {
    const row: Company = {
      market: 'us', code: 'OKTA', name: 'Okta', sector: '信息技术', batch: '测试', rating: '观察',
      headline: '新研究', thesis: ['新的研究逻辑'], risk: ['新风险'], next: ['新核查项'], metrics: [], asOf: '2026-12-01',
    }
    const us = await resolveMarket('us')
    const result = us.merge([row]).find(c => c.code === row.code)!
    expect(result).toMatchObject({ headline: row.headline, thesis: row.thesis, risk: row.risk, next: row.next })
    expect(result.thesisSource).toBeUndefined()
    const adr = await resolveMarket('adr')
    const [other] = adr.merge([{ ...row, market: 'adr', thesis: ['程序化初筛占位，尚未形成投资论点'] }])
    expect(other.thesisSource).toBeUndefined()
  })
})
