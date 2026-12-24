import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Company } from './companies'
import { buildResolvedCompanies } from './companyShardBuild'
import { applyHoldingReview, holdingStudies, reviewedStudies } from './coverage202612/holdings'
import { priceStudy } from './coverage202612/model'
import { PRIORITY_REPORT, PRIORITY_REVIEW_DATE, priorityRows } from './coverage202612/priority'
import { studyValuation } from './coverage202612/valuation'
import { researchDateOf } from '../features/signals/reportFreshness'
import { ratingBucket } from '../features/signals/companySignals'

/** 前五家原评级「优先关注」；后四家原评级「条件关注」，股价跌到旧估价的便宜线以下 */
const FIRST = ['us:USB', 'us:STT', 'us:CB', 'us:RMD', 'us:GM']
const CHEAP = ['us:NVDA', 'us:ADBE', 'us:HBAN', 'us:MTB']

const pages = new Map<string, Company>()
const metric = (c: Company, label: string) => c.metrics.find(([k]) => k === label)?.[1] ?? ''
beforeAll(async () => {
  const read = async (file: string) => JSON.parse(readFileSync(`public/data/${file}`, 'utf8'))
  for (const c of (await buildResolvedCompanies('us', read)).values()) pages.set(`us:${c.code}`, c)
}, 60_000)

describe('公司库九家按最新财报复核（「优先关注」五家、跌进便宜线的「条件关注」四家）', () => {
  it('公司页换成新结论、新情景和新报告，研究日晚于最近财报', () => {
    expect(priorityRows.map(s => s.key)).toEqual([...FIRST, ...CHEAP])
    for (const study of priorityRows) {
      const c = pages.get(study.key)!
      expect([c.headline, c.rating, c.auto], study.key).toEqual([study.headline, study.rating, false])
      expect(c.scenarios?.map(s => s.price.value), study.key).toEqual([...priceStudy(study).values])
      expect(c.researchReport, study.key).toBe(`${PRIORITY_REPORT}#${study.key.replace(':', '-')}`)
      expect(researchDateOf(c.marketRefresh?.originalAsOf ?? c.asOf), study.key).toEqual({ date: PRIORITY_REVIEW_DATE, basis: 'research' })
      expect(c.ratioNote, study.key).toMatch(/^估值初稿（未认证）/)
      for (const [label] of study.metrics) expect(metric(c, label), `${study.key} ${label}`).not.toBe('')
    }
  })

  it('旧结论留档，写明降级原因；重复套用不变；不混进持仓名单', () => {
    for (const study of priorityRows) {
      const c = pages.get(study.key)!
      const old = FIRST.includes(study.key) ? '优先' : '条件关注'
      expect(metric(c, '上轮评级存档').startsWith(old), study.key).toBe(true)
      expect(metric(c, '上轮结论存档'), study.key).toBeTruthy()
      expect(metric(c, '与原研究的差异'), study.key).toMatch(new RegExp(`评级(由「${old}.*」下调为|仍是)「.+」：`))
      expect(applyHoldingReview(c), study.key).toBe(c)
    }
    expect(holdingStudies('us').some(s => s.reviewedAt === PRIORITY_REVIEW_DATE)).toBe(false)
    expect(reviewedStudies('us').length).toBe(holdingStudies('us').length + priorityRows.length)
  })

  it('涨跌空间之比都没到 2:1 的研究门槛，所以没有一家放进「优先关注」', () => {
    for (const study of priorityRows) {
      const [low, base] = priceStudy(study).values
      const price = pages.get(study.key)!.marketRefresh!.price
      if (pages.get(study.key)!.marketRefresh!.priceDate === '2026-12-23') expect((base - price) / (price - low), study.key).toBeLessThan(2)
      expect(ratingBucket(study.rating), study.key).not.toBe('优先关注')
    }
  })

  it('估值记录与公司页同一套情景，报价变化只改价差；来源至少三份，日期不晚于复核日；报告有对应段落', () => {
    const report = readFileSync('public/' + PRIORITY_REPORT, 'utf8')
    for (const study of priorityRows) {
      const c = pages.get(study.key)!
      const at = (price: number) => studyValuation({ ...c, marketRefresh: { ...c.marketRefresh!, price, priceDate: '2026-12-23' } }, study, '2026-12-23')!
      const [low, base, high] = priceStudy(study).values
      expect(at(10).value, study.key).toMatchObject({ low, base, high, date: '2027-12-31' })
      expect(at(10).value).toEqual(at(1000).value)
      expect(study.sources.length, study.key).toBeGreaterThanOrEqual(3)
      expect(study.sources.every(s => s.locator && s.asOf <= study.reviewedAt), study.key).toBe(true)
      expect(report).toContain(`id="${study.key.replace(':', '-')}"`)
      expect(report).toContain(study.headline)
    }
  })
})
