import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Company } from './companies'
import { buildResolvedCompanies } from './companyShardBuild'
import { applyHoldingReview, holdingStudies, reviewedStudies } from './coverage202612/holdings'
import { priceStudy } from './coverage202612/model'
import { PRIORITY_REPORT, PRIORITY_REVIEW_DATE, priorityRows } from './coverage202612/priority'
import { HK_REPORT, HK_REVIEW_DATE, hkRows } from './coverage202612/priorityHk'
import { CN_ADR_REPORT, CN_ADR_REVIEW_DATE, cnAdrRows } from './coverage202612/priorityCnAdr'
import { CN_BIG_REPORT, CN_BIG_REVIEW_DATE, cnBigRows } from './coverage202612/priorityCnBig'
import { BIG_REPORT, BIG_REVIEW_DATE, bigRows } from './coverage202612/priorityBig'
import { EVENT_REPORT, EVENT_REVIEW_DATE, eventRows, outsideRows } from './coverage202612/priorityEvent'
import { HK2_REPORT, HK2_REVIEW_DATE, hk2Rows } from './coverage202612/priorityHk2'
import { POOL_REPORT, POOL_REVIEW_DATE, poolOutsideRows, poolRows } from './coverage202612/priorityPool'
import { SOFTWARE_REPORT, SOFTWARE_REVIEW_DATE, softwareRows } from './coverage202612/prioritySoftware'
import { FIN_REPORT, FIN_REVIEW_DATE, finRows } from './coverage202612/priorityFin'
import { FALLEN_REPORT, FALLEN_REVIEW_DATE, fallenRows } from './coverage202612/priorityFallen'
import { COND_REPORT, COND_REVIEW_DATE, condRows } from './coverage202612/priorityCond'
import { LEAD_REPORT, LEAD_REVIEW_DATE, leadRows } from './coverage202612/priorityLead'
import { TOP_REPORT, TOP_REVIEW_DATE, topRows } from './coverage202612/priorityTop'
import { PLAIN_REPORT, PLAIN_REVIEW_DATE } from './coverage202612/priorityPlain'
import { plainRows } from './coverage202612/priorityPlain2'
import { UCOND_REPORT, UCOND_REVIEW_DATE } from './coverage202612/priorityUcond'
import { ucondRows } from './coverage202612/priorityUcond2'
import { RADAR_REPORT, RADAR_REVIEW_DATE } from './coverage202612/priorityRadar'
import { radarRows } from './coverage202612/priorityRadarRows'
import { BLUE_REPORT, BLUE_REVIEW_DATE } from './coverage202612/priorityBlue'
import { blueRows } from './coverage202612/priorityBlueRows'
import { LAST_REPORT, LAST_REVIEW_DATE } from './coverage202612/priorityLast'
import { lastRows } from './coverage202612/priorityLastRows'
import { laterRows } from './coverage202612/laterBatches'
import { studyValuation } from './coverage202612/valuation'
import { OUTSIDE_REVIEWS } from '../features/research/outsideReviews'
import { researchDateOf } from '../features/signals/reportFreshness'
import { ratingBucket } from '../features/signals/companySignals'

/** 前五家原评级「优先关注」；后四家原评级「条件关注」，股价跌到旧估价的便宜线以下 */
const FIRST = ['us:USB', 'us:STT', 'us:CB', 'us:RMD', 'us:GM']
const CHEAP = ['us:NVDA', 'us:ADBE', 'us:HBAN', 'us:MTB']

const pages = new Map<string, Company>()
const metric = (c: Company, label: string) => c.metrics.find(([k]) => k === label)?.[1] ?? ''
beforeAll(async () => {
  const read = async (file: string) => JSON.parse(readFileSync(`public/data/${file}`, 'utf8'))
  for (const market of ['us', 'hk', 'adr', 'cn', 'ndx'] as const) for (const c of (await buildResolvedCompanies(market, read)).values()) pages.set(`${market}:${c.code}`, c)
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
    expect(reviewedStudies('us').length).toBe(holdingStudies('us').length + priorityRows.length + [...bigRows, ...poolRows, ...softwareRows, ...fallenRows, ...leadRows, ...topRows, ...ucondRows, ...radarRows, ...blueRows, ...lastRows, ...laterRows].filter(s => s.key.startsWith('us:')).length)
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

describe('港股十一家按最新披露复核，阿里和网易的美股条目同步', () => {
  const HK = ['00762', '02688', '01044', '00868', '09988', '09999', '01109', '00688', '01928', '02196', '01385'].map(code => `hk:${code}`)

  it('公司页换成新结论、新情景和港股报告；旧评级留档并写明变化', () => {
    expect(hkRows.map(s => s.key)).toEqual([...HK, 'adr:BABA', 'adr:NTES'])
    for (const study of hkRows) {
      const c = pages.get(study.key)!
      expect([c.headline, c.rating, c.auto], study.key).toEqual([study.headline, study.rating, false])
      expect(c.scenarios?.map(s => s.price.value), study.key).toEqual([...priceStudy(study).values])
      expect(c.researchReport, study.key).toBe(`${HK_REPORT}#${study.key.replace(':', '-')}`)
      expect(researchDateOf(c.marketRefresh?.originalAsOf ?? c.asOf), study.key).toEqual({ date: HK_REVIEW_DATE, basis: 'research' })
      expect(metric(c, '上轮评级存档'), study.key).toBe(study.key === 'adr:NTES' ? '观察' : '条件关注')
      expect(metric(c, '与原研究的差异'), study.key).toMatch(/评级(由「.+」(下调|改)为|仍是)「.+」：/)
      expect(applyHoldingReview(c), study.key).toBe(c)
    }
  })

  it('没有一家往上的空间大过往下；估值记录同一套情景；来源不晚于复核日；报告有对应段落', () => {
    const report = readFileSync('public/' + HK_REPORT, 'utf8')
    for (const study of hkRows) {
      const c = pages.get(study.key)!
      const [low, base, high] = priceStudy(study).values
      const { price, priceDate } = c.marketRefresh!
      if (priceDate === '2026-12-23') expect((base - price) / (price - low), study.key).toBeLessThan(1)
      expect(studyValuation({ ...c, marketRefresh: { ...c.marketRefresh!, priceDate: '2026-12-23' } }, study, '2026-12-23')!.value, study.key).toMatchObject({ low, base, high })
      expect(study.sources.length, study.key).toBeGreaterThanOrEqual(3)
      expect(study.sources.every(s => s.locator && s.asOf <= study.reviewedAt), study.key).toBe(true)
      expect(report).toContain(`id="${study.key.replace(':', '-')}"`)
      expect(report).toContain(study.headline)
    }
  })

  it('汇率写明：人民币按 1.17、美元按 7.84 换港元；旧研究的 1.10 不变；美股每份 ADS 与港股同一套盈利', () => {
    const byKey = new Map(hkRows.map(s => [s.key, s]))
    expect(priceStudy(byKey.get('hk:00762')!)).toMatchObject({ fx: 1.17, currency: 'HKD' })
    expect(priceStudy(byKey.get('hk:01928')!)).toMatchObject({ fx: 7.84, currency: 'HKD' })
    const { fx: _fx, ...old } = byKey.get('hk:00762')!.model
    expect(priceStudy({ ...byKey.get('hk:00762')!, model: old }).fx).toBe(1.1)
    for (const [ads, hk, shares] of [['adr:BABA', 'hk:09988', 8], ['adr:NTES', 'hk:09999', 5]] as const) {
      const a = priceStudy(byKey.get(ads)!).values, h = priceStudy(byKey.get(hk)!).values
      a.forEach((v, i) => expect(Math.abs(v / (h[i] * shares / 7.84) - 1), `${ads} ${i}`).toBeLessThan(0.01))
    }
  })
})

describe('A 股九家、美股外国公司四家按最新财报复核', () => {
  const CN = ['002415', '002130', '002602', '603444', '600132', '603605', '688278', '688578', '600299'].map(code => `cn:${code}`)

  it('公司页换成新结论、新情景和新报告；旧评级留档并写明变化', () => {
    expect(cnAdrRows.map(s => s.key)).toEqual([...CN, 'adr:GSK', 'adr:INFY', 'adr:TAL', 'adr:GRAB'])
    for (const study of cnAdrRows) {
      const c = pages.get(study.key)!
      expect([c.headline, c.rating, c.auto], study.key).toEqual([study.headline, study.rating, false])
      expect(c.scenarios?.map(s => s.price.value), study.key).toEqual([...priceStudy(study).values])
      expect(c.researchReport, study.key).toBe(`${CN_ADR_REPORT}#${study.key.replace(':', '-')}`)
      expect(researchDateOf(c.marketRefresh?.originalAsOf ?? c.asOf), study.key).toEqual({ date: CN_ADR_REVIEW_DATE, basis: 'research' })
      expect(metric(c, '上轮评级存档'), study.key).toBe('条件关注')
      expect(metric(c, '上轮情景假设存档'), study.key).toMatch(/悲观.*基准.*乐观/)
      expect(metric(c, '与原研究的差异'), study.key).toMatch(/评级(由「条件关注」下调为|仍是)「.+」：/)
      expect(applyHoldingReview(c), study.key).toBe(c)
    }
  })

  it('没有一家到 2:1；估值记录同一套情景；来源不晚于复核日；报告有对应段落；重看过的公司不再套旧笔记', () => {
    const report = readFileSync('public/' + CN_ADR_REPORT, 'utf8')
    for (const study of cnAdrRows) {
      const c = pages.get(study.key)!
      const [low, base, high] = priceStudy(study).values
      const { price, priceDate } = c.marketRefresh!
      if (priceDate === '2026-12-23') expect((base - price) / (price - low), study.key).toBeLessThan(1.1)
      expect(studyValuation({ ...c, marketRefresh: { ...c.marketRefresh!, priceDate: '2026-12-23' } }, study, '2026-12-23')!.value, study.key).toMatchObject({ low, base, high })
      expect(study.sources.length, study.key).toBeGreaterThanOrEqual(3)
      expect(study.sources.every(s => s.locator && s.asOf <= study.reviewedAt), study.key).toBe(true)
      expect(report).toContain(`id="${study.key.replace(':', '-')}"`)
      expect(report).toContain(study.headline)
    }
    const { items } = JSON.parse(readFileSync('src/data/noteOverrides.json', 'utf8')) as { items: Record<string, { superseded?: string } | undefined> }
    expect(Object.keys(items).filter(key => items[key]?.superseded).sort()).toEqual(['cn:002920', 'cn:300124', 'cn:600276', 'cn:603596', 'cn:688347', 'cn:688981', 'hk:00981', 'hk:01347', 'hk:09880'])
    for (const study of [...priorityRows, ...hkRows, ...cnAdrRows, ...cnBigRows, ...bigRows, ...eventRows, ...hk2Rows, ...poolRows, ...softwareRows, ...finRows, ...fallenRows, ...condRows, ...leadRows, ...topRows, ...plainRows, ...ucondRows, ...radarRows, ...blueRows, ...lastRows, ...laterRows]) expect(!items[study.key] || items[study.key]!.superseded === study.reviewedAt, study.key).toBe(true)
  })
})

describe('A 股龙头十三家按最新财报复核', () => {
  const CODES = ['300750', '601899', '300308', '603993', '300502', '601600', '600362', '600489', '002648', '002001', '600522', '000807', '600741']

  it('公司页换成新结论、新情景和新报告；旧评级留档并写明变化', () => {
    expect(cnBigRows.map(s => s.key)).toEqual(CODES.map(c => `cn:${c}`))
    for (const study of cnBigRows) {
      const c = pages.get(study.key)!
      expect([c.headline, c.rating, c.auto], study.key).toEqual([study.headline, study.rating, false])
      expect(c.scenarios?.map(s => s.price.value), study.key).toEqual([...priceStudy(study).values])
      expect(c.researchReport, study.key).toBe(`${CN_BIG_REPORT}#${study.key.replace(':', '-')}`)
      expect(researchDateOf(c.marketRefresh?.originalAsOf ?? c.asOf), study.key).toEqual({ date: CN_BIG_REVIEW_DATE, basis: 'research' })
      expect(metric(c, '上轮评级存档'), study.key).toBe('观察')
      expect(metric(c, '上轮情景假设存档'), study.key).toMatch(/悲观.*基准.*乐观/)
      expect(metric(c, '与原研究的差异'), study.key).toMatch(study.rating === '观察' ? /评级仍是「观察」：/ : /评级由「观察」上调为「条件关注（好公司，当前价赔率不足）」：/)
      expect(applyHoldingReview(c), study.key).toBe(c)
    }
  })

  it('没有一家到 2:1；最近的三家写明门槛价；估值记录同一套情景；报告有对应段落', () => {
    const report = readFileSync('public/' + CN_BIG_REPORT, 'utf8')
    for (const study of cnBigRows) {
      const c = pages.get(study.key)!
      const [low, base, high] = priceStudy(study).values
      const { price, priceDate } = c.marketRefresh!
      if (priceDate === '2026-12-23') expect((base - price) / (price - low), study.key).toBeLessThan(2)
      expect(studyValuation({ ...c, marketRefresh: { ...c.marketRefresh!, priceDate: '2026-12-23' } }, study, '2026-12-23')!.value, study.key).toMatchObject({ low, base, high })
      expect(study.sources.length, study.key).toBeGreaterThanOrEqual(4)
      expect(study.sources.every(s => s.locator && s.asOf <= study.reviewedAt), study.key).toBe(true)
      expect(report).toContain(`id="${study.key.replace(':', '-')}"`)
      expect(report).toContain(study.headline)
    }
    const gate = (key: string) => { const [low, base] = priceStudy(cnBigRows.find(s => s.key === key)!).values; return (base + 2 * low) / 3 }
    const near = cnBigRows.filter(s => s.rating !== '观察')
    expect(near.map(s => s.key)).toEqual(['cn:300750', 'cn:601899', 'cn:300308'])
    for (const s of near) {
      const g = gate(s.key), shown = g < 100 ? g.toFixed(1) : String(Math.round(g))
      expect(s.headline, s.key).toContain(`${shown} 元左右才够便宜`)
      expect(report, s.key).toContain(`${shown} 元`)
    }
  })
})

describe('十三家大公司、五家 A 股龙头的港股按最新财报复核', () => {
  const KEYS = ['hk:00700', 'adr:PDD', 'us:UBER', 'hk:00883', 'adr:PBR', 'us:NEM', 'adr:SKHY', 'us:SNDK', 'us:AMAT', 'us:LRCX', 'us:BAC', 'us:COF', 'adr:SNY']
  const TWINS = { 'hk:02899': 'cn:601899', 'hk:03750': 'cn:300750', 'hk:03308': 'cn:300308', 'hk:03993': 'cn:603993', 'hk:02600': 'cn:601600' }
  const gate = (study: (typeof bigRows)[number]) => { const [low, base] = priceStudy(study).values; return (base + 2 * low) / 3 }

  it('公司页换成新结论、新情景和新报告；旧评级留档并写明变化', () => {
    expect(bigRows.map(s => s.key).sort()).toEqual([...KEYS, ...Object.keys(TWINS)].sort())
    for (const study of bigRows) {
      const c = pages.get(study.key)!
      expect([c.headline, c.rating, c.auto], study.key).toEqual([study.headline, study.rating, false])
      expect(c.scenarios?.map(s => s.price.value), study.key).toEqual([...priceStudy(study).values])
      expect(c.researchReport, study.key).toBe(`${BIG_REPORT}#${study.key.replace(':', '-')}`)
      expect(researchDateOf(c.marketRefresh?.originalAsOf ?? c.asOf), study.key).toEqual({ date: BIG_REVIEW_DATE, basis: 'research' })
      expect(metric(c, '上轮评级存档'), study.key).toBeTruthy()
      expect(metric(c, '上轮情景假设存档'), study.key).toMatch(/悲观.*基准.*乐观/)
      expect(metric(c, '与原研究的差异'), study.key).toMatch(/评级(由「.+」(上调|下调|改)为|仍是)「.+?」[：。，]/)
      expect(applyHoldingReview(c), study.key).toBe(c)
    }
  })

  it('没有一家到 2:1；估值记录同一套情景；来源不晚于复核日；报告有对应段落', () => {
    const report = readFileSync('public/' + BIG_REPORT, 'utf8')
    for (const study of bigRows) {
      const c = pages.get(study.key)!
      const [low, base, high] = priceStudy(study).values
      const { price, priceDate } = c.marketRefresh!
      if (priceDate === '2026-12-23') expect((base - price) / (price - low), study.key).toBeLessThan(1)
      expect(studyValuation({ ...c, marketRefresh: { ...c.marketRefresh!, priceDate: '2026-12-23' } }, study, '2026-12-23')!.value, study.key).toMatchObject({ low, base, high })
      expect(study.sources.length, study.key).toBeGreaterThanOrEqual(3)
      expect(study.sources.every(s => s.locator && s.asOf <= study.reviewedAt), study.key).toBe(true)
      expect(report).toContain(`id="${study.key.replace(':', '-')}"`)
      expect(report).toContain(study.headline)
      expect(ratingBucket(study.rating), study.key).not.toBe('优先关注')
    }
  })

  it('标题里的「多少钱才够便宜」和情景算出来的一致', () => {
    for (const study of bigRows) {
      const g = gate(study), said = study.headline.match(/(\d+(?:\.\d+)?) ?(?:港元|美元)(?:左右|以下)?才/)
      if (said) expect(Math.abs(Number(said[1]) / g - 1), `${study.key} ${said[1]} / ${g.toFixed(2)}`).toBeLessThan(0.01)
      else expect(study.rating, `${study.key} 没写门槛价`).toBe('观察')
    }
  })

  it('五家港股与 A 股同一套盈利假设，只换倍数和币种', () => {
    for (const [hk, cn] of Object.entries(TWINS)) {
      const h = bigRows.find(s => s.key === hk)!, a = cnBigRows.find(s => s.key === cn)!
      expect(h.model.cases.map(c => c.driver), hk).toEqual(a.model.cases.map(c => c.driver))
      expect(priceStudy(h), hk).toMatchObject({ fx: 1.17, currency: 'HKD' })
    }
  })
})

describe('事情变了、单独重算的公司', () => {
  it('药明康德：公司页换成新结论和新报告，旧结论留档；两边都没到便宜价，门槛价与标题一致', () => {
    const report = readFileSync('public/' + EVENT_REPORT, 'utf8')
    expect(eventRows.map(s => s.key)).toEqual(['cn:603259', 'hk:02359'])
    for (const study of eventRows) {
      const c = pages.get(study.key)!
      const [low, base, high] = priceStudy(study).values
      expect([c.headline, c.rating, c.auto], study.key).toEqual([study.headline, study.rating, false])
      expect(c.researchReport, study.key).toBe(`${EVENT_REPORT}#${study.key.replace(':', '-')}`)
      expect(researchDateOf(c.marketRefresh?.originalAsOf ?? c.asOf), study.key).toEqual({ date: EVENT_REVIEW_DATE, basis: 'research' })
      expect(metric(c, '上轮评级存档'), study.key).toBe('观察')
      expect(metric(c, '上轮情景假设存档'), study.key).toMatch(/悲观.*基准.*乐观/)
      expect(applyHoldingReview(c), study.key).toBe(c)
      const { price, priceDate } = c.marketRefresh!
      if (priceDate === '2026-12-23') expect((base - price) / (price - low), study.key).toBeLessThan(0.2)
      expect(studyValuation({ ...c, marketRefresh: { ...c.marketRefresh!, priceDate: '2026-12-23' } }, study, '2026-12-25')!.value, study.key).toMatchObject({ low, base, high })
      expect(study.sources.length, study.key).toBeGreaterThanOrEqual(4)
      expect(study.sources.every(s => s.locator && s.asOf <= study.reviewedAt), study.key).toBe(true)
      expect(report).toContain(`id="${study.key.replace(':', '-')}"`)
      expect(report).toContain(study.headline)
    }
    const [low, base] = priceStudy(eventRows[0]).values
    expect(Math.round((base + 2 * low) / 3)).toBe(110)
    expect(eventRows[0].headline).toContain('110 元左右才够便宜')
    expect(eventRows[1].model.cases.map(c => c.driver)).toEqual(eventRows[0].model.cases.map(c => c.driver))
  })

  it('传奇生物不在公司库：只进报告，各页「新结论」的便宜价和日期与报告一致，没到便宜价', () => {
    const [legn] = outsideRows
    expect(outsideRows).toHaveLength(1)
    expect([...pages.keys()].filter(k => k.endsWith(':LEGN'))).toEqual([])
    const [low, base, high] = priceStudy(legn).values
    const gate = Math.round((base + 2 * low) / 3 * 100) / 100
    const mark = OUTSIDE_REVIEWS.find(r => r.code === 'LEGN')!
    expect([mark.gate, mark.date, mark.rating]).toEqual([gate, legn.reviewedAt, legn.rating])
    expect(mark.report).toBe(`${EVENT_REPORT}#adr-LEGN`)
    expect(high).toBeGreaterThan(base)
    expect((base - 16.9) / (16.9 - low)).toBeLessThan(0.5)
    expect(legn.headline).toContain('13.5 美元左右才够便宜')
    const report = readFileSync('public/' + EVENT_REPORT, 'utf8')
    for (const t of ['id="adr-LEGN"', legn.headline, String(gate)]) expect(report).toContain(t)
  })
})

describe('港股第二批十六家，连同六家的 A 股和京东美股', () => {
  const TWINS = [['hk:06690', 'cn:600690'], ['hk:02333', 'cn:601633'], ['hk:01772', 'cn:002460'], ['hk:00390', 'cn:601390'], ['hk:01186', 'cn:601186'], ['hk:01800', 'cn:601800']]
  const gateOf = (s: (typeof hk2Rows)[number]) => { const [low, base] = priceStudy(s).values; return (base + 2 * low) / 3 }

  it('公司页换成新结论、新情景和新报告，旧结论留档；没有一家到便宜价', () => {
    const report = readFileSync('public/' + HK2_REPORT, 'utf8')
    expect(hk2Rows.filter(s => s.key.startsWith('hk:'))).toHaveLength(16)
    expect(hk2Rows).toHaveLength(16 + TWINS.length + 1)
    for (const study of hk2Rows) {
      const c = pages.get(study.key)!
      const [low, base, high] = priceStudy(study).values
      expect([c.headline, c.rating, c.auto], study.key).toEqual([study.headline, study.rating, false])
      expect(c.researchReport, study.key).toBe(`${HK2_REPORT}#${study.key.replace(':', '-')}`)
      expect(researchDateOf(c.marketRefresh?.originalAsOf ?? c.asOf), study.key).toEqual({ date: HK2_REVIEW_DATE, basis: 'research' })
      expect(metric(c, '上轮评级存档'), study.key).toBe('观察')
      expect(metric(c, '与原研究的差异'), study.key).toMatch(/^原/)
      expect(applyHoldingReview(c), study.key).toBe(c)
      const { price, priceDate } = c.marketRefresh!
      if (priceDate === '2026-12-23') expect(price, study.key).toBeGreaterThan(gateOf(study))
      expect(studyValuation({ ...c, marketRefresh: { ...c.marketRefresh!, priceDate: '2026-12-23' } }, study, '2026-12-25')!.value, study.key).toMatchObject({ low, base, high })
      expect(study.sources.length, study.key).toBeGreaterThanOrEqual(3)
      expect(study.sources.every(s => s.locator && s.asOf <= study.reviewedAt), study.key).toBe(true)
      expect(report).toContain(`id="${study.key.replace(':', '-')}"`)
      expect(report).toContain(study.headline)
    }
  })

  it('标题、纪律里写的便宜价和情景算出来的一致', () => {
    for (const study of hk2Rows) {
      const said = [study.headline, study.discipline.add].map(t => /到 ([\d.]+) (?:港元|元|美元)(?:左右|附近)/.exec(t)?.[1])
      if (study.rating === '等待证据') { expect(said, study.key).toEqual([undefined, undefined]); continue }
      for (const n of said) expect(Math.abs(Number(n) / gateOf(study) - 1), `${study.key} ${n}`).toBeLessThan(0.02)
    }
  })

  it('同一家公司两边共用一套盈利；港股按 1.17（万洲、联想按 7.84）换算，京东美股一份等于两股', () => {
    const byKey = new Map(hk2Rows.map(s => [s.key, s]))
    for (const [hk, cn] of TWINS) {
      expect(byKey.get(hk)!.model.cases.map(c => c.driver), hk).toEqual(byKey.get(cn)!.model.cases.map(c => c.driver))
      expect(priceStudy(byKey.get(hk)!), hk).toMatchObject({ fx: 1.17, currency: 'HKD' })
    }
    for (const key of ['hk:00288', 'hk:00992']) expect(priceStudy(byKey.get(key)!), key).toMatchObject({ fx: 7.84, currency: 'HKD' })
    const jd = priceStudy(byKey.get('hk:09618')!).values
    priceStudy(byKey.get('adr:JD')!).values.forEach((v, i) => expect(Math.abs(v / (jd[i] * 2 / 7.84) - 1)).toBeLessThan(0.01))
  })
})

describe('主题研究「研究筛出」剩下的十二家', () => {
  const gateOf = (s: (typeof poolRows)[number]) => { const [low, base] = priceStudy(s).values; return (base + 2 * low) / 3 }
  const report = readFileSync('public/' + POOL_REPORT, 'utf8')

  it('公司页换成新结论、新情景和新报告，旧结论留档；没有一家到便宜价', () => {
    expect(poolRows).toHaveLength(11)
    expect(poolRows.some(s => s.key === 'cn:603596')).toBe(false) // 伯特利当时沿用 12-06 专题笔记，12-25 才逐家重算（lastRows）
    for (const study of poolRows) {
      const c = pages.get(study.key)!
      const [low, base, high] = priceStudy(study).values
      expect([c.headline, c.rating, c.auto], study.key).toEqual([study.headline, study.rating, false])
      expect(c.researchReport, study.key).toBe(`${POOL_REPORT}#${study.key.replace(':', '-')}`)
      expect(researchDateOf(c.marketRefresh?.originalAsOf ?? c.asOf), study.key).toEqual({ date: POOL_REVIEW_DATE, basis: 'research' })
      expect(metric(c, '上轮评级存档'), study.key).toMatch(/^(观察|条件关注)/)
      expect(applyHoldingReview(c), study.key).toBe(c)
      const { price, priceDate } = c.marketRefresh!
      if (priceDate === '2026-12-23') expect(price, study.key).toBeGreaterThan(gateOf(study))
      expect(studyValuation({ ...c, marketRefresh: { ...c.marketRefresh!, priceDate: '2026-12-23' } }, study, '2026-12-25')!.value, study.key).toMatchObject({ low, base, high })
      // 「原情景 a / b / c」要和公司页存档的旧情景对得上
      const old = /^原情景 ([\d.]+) \/ ([\d.]+) \/ ([\d.]+)/.exec(study.change!)?.slice(1).map(Number)
      const archived = metric(c, '上轮情景假设存档')
      if (old) for (const n of old) expect(archived, `${study.key} ${n}`).toContain(String(n))
      else expect(study.change, study.key).toMatch(/^原来没有给情景价/)
    }
  })

  it('标题、纪律里写的便宜价和情景算出来的一致，来源齐，报告里都有', () => {
    for (const study of [...poolRows, ...poolOutsideRows]) {
      const said = [study.headline, study.discipline.add].map(t => /到 ([\d.]+) (?:港元|元|美元)(?:左右|附近)/.exec(t)?.[1])
      if (study.rating === '等待证据') expect(said, study.key).toEqual([undefined, undefined])
      else for (const n of said) expect(Math.abs(Number(n) / gateOf(study) - 1), `${study.key} ${n}`).toBeLessThan(0.02)
      expect(study.sources.length, study.key).toBeGreaterThanOrEqual(3)
      expect(study.sources.every(s => s.locator && s.asOf <= study.reviewedAt), study.key).toBe(true)
      expect(report).toContain(`id="${study.key.replace(':', '-')}"`)
      expect(report).toContain(study.headline)
    }
  })

  it('奥来德不在公司库：只进报告，各页「新结论」的便宜价和日期与报告一致', () => {
    const [olead] = poolOutsideRows
    expect(poolOutsideRows).toHaveLength(1)
    expect(pages.has(olead.key)).toBe(false)
    const mark = OUTSIDE_REVIEWS.find(r => r.code === '688378')!
    expect([mark.gate, mark.date, mark.rating]).toEqual([Math.round(gateOf(olead) * 100) / 100, olead.reviewedAt, olead.rating])
    expect(mark.report).toBe(`${POOL_REPORT}#cn-688378`)
  })
})

describe('美国软件和支付公司九家', () => {
  const gateOf = (s: (typeof softwareRows)[number]) => { const [low, base] = priceStudy(s).values; return (base + 2 * low) / 3 }
  const report = readFileSync('public/' + SOFTWARE_REPORT, 'utf8')

  it('公司页换成新结论、新情景和新报告，旧结论留档；没有一家到便宜价', () => {
    expect(softwareRows).toHaveLength(9)
    for (const study of softwareRows) {
      const c = pages.get(study.key)!
      const [low, base, high] = priceStudy(study).values
      expect([c.headline, c.rating, c.auto], study.key).toEqual([study.headline, study.rating, false])
      expect(c.researchReport, study.key).toBe(`${SOFTWARE_REPORT}#${study.key.replace(':', '-')}`)
      expect(researchDateOf(c.marketRefresh?.originalAsOf ?? c.asOf), study.key).toEqual({ date: SOFTWARE_REVIEW_DATE, basis: 'research' })
      expect(metric(c, '上轮评级存档'), study.key).toMatch(/^(观察|条件关注)/)
      expect(applyHoldingReview(c), study.key).toBe(c)
      const { price, priceDate } = c.marketRefresh!
      if (priceDate === '2026-12-23') expect(price, study.key).toBeGreaterThan(gateOf(study))
      expect(studyValuation({ ...c, marketRefresh: { ...c.marketRefresh!, priceDate: '2026-12-23' } }, study, '2026-12-25')!.value, study.key).toMatchObject({ low, base, high })
      // 「原情景 a / b / c」要和公司页存档的旧情景对得上
      const old = /^原情景 ([\d.]+) \/ ([\d.]+) \/ ([\d.]+)/.exec(study.change!)!.slice(1).map(Number)
      for (const n of old) expect(metric(c, '上轮情景假设存档'), `${study.key} ${n}`).toContain(String(n))
    }
  })

  it('标题、纪律里写的便宜价和情景算出来的一致，来源齐，报告里都有', () => {
    for (const study of softwareRows) {
      for (const text of [study.headline, study.discipline.add]) {
        const said = Number(/到 ([\d.]+) 美元(?:左右|附近)/.exec(text)?.[1])
        expect(Math.abs(said / gateOf(study) - 1), `${study.key} ${said}`).toBeLessThan(0.02)
      }
      expect(study.sources.length, study.key).toBeGreaterThanOrEqual(3)
      expect(study.sources.every(s => s.locator && s.asOf <= study.reviewedAt), study.key).toBe(true)
      expect(report).toContain(`id="${study.key.replace(':', '-')}"`)
      expect(report).toContain(study.headline)
    }
  })

  it('基准倍数不高于公司现在的倍数：不假设市场会重新喜欢软件股', () => {
    // 现在的倍数 = 12-23 报价 ÷ 情景用的那种每股盈利（最近十二个月；Block 用 2026 年公司目标）
    const now: Record<string, number> = { CRM: 153.8 / 13.55, INTU: 279 / 19.73, ADSK: 215.8 / 12.34, NOW: 78.08 / 3.79, PYPL: 56.42 / 5.4, XYZ: 73.88 / 4.15, ACN: 223.89 / 14.08 }
    for (const [code, multiple] of Object.entries(now)) {
      const study = softwareRows.find(s => s.key === `us:${code}`)!
      expect(study.model.cases[1].multiple, code).toBeLessThan(multiple + 0.25)
    }
  })
})

describe('各批复核的关键数字', () => {
  it('旧研究的存档行都写明是截至哪天的数，不会露出 undefined', () => {
    for (const c of pages.values()) expect(c.metrics.filter(([k, v]) => /undefined/.test(k + v)).map(([k]) => k), `${c.market}:${c.code}`).toEqual([])
  })

  it('旧评级每晚会随股价重算，存档仍写复核那天的评级', () => {
    const page = pages.get('adr:BILI')!
    const redo = applyHoldingReview({ ...page, researchReport: undefined, rating: '随股价变过的评级', metrics: [] })
    expect(metric(redo, '上轮评级存档')).toBe('条件关注')
  })

  it('每一行都能在公司页看到：名字里带「现价」「市值」会被当成过期数字收起来', () => {
    for (const study of [...priorityRows, ...hkRows, ...cnAdrRows, ...cnBigRows, ...bigRows, ...eventRows, ...hk2Rows, ...poolRows, ...softwareRows, ...finRows, ...fallenRows, ...condRows, ...leadRows, ...topRows, ...plainRows, ...ucondRows, ...radarRows, ...blueRows, ...lastRows, ...laterRows]) {
      const labels = new Set(pages.get(study.key)!.metrics.map(([k]) => k))
      expect(study.metrics.map(([k]) => k).filter(k => !labels.has(k)), study.key).toEqual([])
    }
  })
})

describe('大银行、保险、券商十四家，港股和 A 股两边', () => {
  const gateOf = (s: (typeof finRows)[number]) => { const [low, base] = priceStudy(s).values; return (base + 2 * low) / 3 }
  const report = readFileSync('public/' + FIN_REPORT, 'utf8')

  it('公司页换成新结论、新情景和新报告，旧结论留档；没有一家到便宜价', () => {
    expect(finRows).toHaveLength(28)
    for (const study of finRows) {
      const c = pages.get(study.key)!
      const [low, base, high] = priceStudy(study).values
      expect([c.headline, c.rating, c.auto], study.key).toEqual([study.headline, study.rating, false])
      expect(c.researchReport, study.key).toBe(`${FIN_REPORT}#${study.key.replace(':', '-')}`)
      expect(researchDateOf(c.marketRefresh?.originalAsOf ?? c.asOf), study.key).toEqual({ date: FIN_REVIEW_DATE, basis: 'research' })
      expect(metric(c, '上轮评级存档'), study.key).toMatch(/^(观察|条件关注)/)
      expect(applyHoldingReview(c), study.key).toBe(c)
      const { price, priceDate } = c.marketRefresh!
      if (priceDate === '2026-12-23') expect(price, study.key).toBeGreaterThan(gateOf(study))
      expect(studyValuation({ ...c, marketRefresh: { ...c.marketRefresh!, priceDate: '2026-12-23' } }, study, '2026-12-25')!.value, study.key).toMatchObject({ low, base, high })
      // 写了「原情景 a / b / c」的要和公司页存档的旧情景对得上；没写的必须说明原来没有
      const old = /^原情景 ([\d.]+) \/ ([\d.]+) \/ ([\d.]+)/.exec(study.change!)?.slice(1).map(Number)
      if (old) for (const n of old) expect(metric(c, '上轮情景假设存档'), `${study.key} ${n}`).toContain(String(n))
      else expect(study.change, study.key).toMatch(/^原来没有给情景价/)
    }
  })

  it('标题、纪律里写的便宜价和情景算出来的一致，来源齐，报告里都有', () => {
    for (const study of finRows) {
      for (const text of [study.headline, study.discipline.add]) {
        const [, said, unit] = /到 ([\d.]+) (港元|元)(?:左右|附近)/.exec(text)!
        expect(Math.abs(Number(said) / gateOf(study) - 1), `${study.key} ${said}`).toBeLessThan(0.02)
        expect(unit, study.key).toBe(study.key.startsWith('hk:') ? '港元' : '元')
      }
      expect(study.sources.length, study.key).toBeGreaterThanOrEqual(3)
      expect(study.sources.every(s => s.locator && s.asOf <= study.reviewedAt), study.key).toBe(true)
      expect(report).toContain(`id="${study.key.replace(':', '-')}"`)
      expect(report).toContain(study.headline)
    }
  })

  it('同一家公司两边用同一套利润，只有倍数不同；港股行折成港元', () => {
    for (let i = 0; i < finRows.length; i += 2) {
      const [h, a] = [finRows[i], finRows[i + 1]]
      expect([h.key.slice(0, 3), a.key.slice(0, 3)]).toEqual(['hk:', 'cn:'])
      expect(a.model.cases.map(c => c.driver), a.key).toEqual(h.model.cases.map(c => c.driver))
      expect([h.model.fx, a.model.fx], a.key).toEqual([1.17, undefined])
      // A 股那一行不能留下港股的价格、税后分红的话
      expect(JSON.stringify([a.headline, a.metrics, a.bullBear, a.check.stress, a.discipline.add]), a.key).not.toMatch(/港元|港股通/)
    }
  })
})

describe('跌了很多的美国大公司九家', () => {
  const gateOf = (s: (typeof fallenRows)[number]) => { const [low, base] = priceStudy(s).values; return (base + 2 * low) / 3 }
  const report = readFileSync('public/' + FALLEN_REPORT, 'utf8')
  /** 2022–2025 年底的倍数（和各家模型同一口径；诺和诺德只有两年，Nubank 只有三年盈利） */
  const YEAR_END: Record<string, number[]> = {
    'us:BKNG': [20.2, 23.3, 26.6, 23.5], 'us:ZTS': [30.0, 37.1, 27.5, 19.6], 'us:BSX': [27.1, 28.2, 35.6, 31.2],
    'adr:NVO': [24.9, 12.4], 'us:CVS': [10.3, 9.0, 8.3, 11.8], 'adr:NU': [39.3, 25.7, 28.6],
    'us:KKR': [11.7, 24.2, 31.5, 26.2], 'us:MS': [13.8, 18.0, 15.8, 17.4], 'us:GS': [11.4, 16.9, 14.1, 17.1],
  }

  it('公司页换成新结论、新情景和新报告，旧结论留档；没有一家到便宜价', () => {
    expect(fallenRows.map(s => s.key)).toEqual(Object.keys(YEAR_END))
    for (const study of fallenRows) {
      const c = pages.get(study.key)!
      const [low, base, high] = priceStudy(study).values
      expect([c.headline, c.rating, c.auto], study.key).toEqual([study.headline, study.rating, false])
      expect(c.researchReport, study.key).toBe(`${FALLEN_REPORT}#${study.key.replace(':', '-')}`)
      expect(researchDateOf(c.marketRefresh?.originalAsOf ?? c.asOf), study.key).toEqual({ date: FALLEN_REVIEW_DATE, basis: 'research' })
      expect(applyHoldingReview(c), study.key).toBe(c)
      // 「评级由「X」改为」里的 X 要是公司页真的写过的旧评级
      const was = /评级(?:由|仍是)「([^」]+)」/.exec(study.change!)?.[1]
      if (was) expect(metric(c, '上轮评级存档'), study.key).toContain(was)
      const { price, priceDate } = c.marketRefresh!
      if (priceDate === '2026-12-23') expect(price, study.key).toBeGreaterThan(gateOf(study))
      expect(studyValuation({ ...c, marketRefresh: { ...c.marketRefresh!, priceDate: '2026-12-23' } }, study, '2026-12-25')!.value, study.key).toMatchObject({ low, base, high })
      const old = /^原情景 ([\d.]+) \/ ([\d.]+) \/ ([\d.]+)/.exec(study.change!)?.slice(1).map(Number)
      if (old) for (const n of old) expect(metric(c, '上轮情景假设存档').replace(/,/g, ''), `${study.key} ${n}`).toContain(String(n))
      else expect(study.change, study.key).toMatch(/^原来没有给情景价/)
    }
  })

  it('标题、纪律里写的便宜价和情景算出来的一致，来源齐，报告里都有', () => {
    for (const study of fallenRows) {
      for (const text of [study.headline, study.discipline.add]) {
        const said = Number(/到 ([\d.]+) 美元(?:左右|附近)/.exec(text)![1])
        expect(Math.abs(said / gateOf(study) - 1), `${study.key} ${said}`).toBeLessThan(0.02)
      }
      expect(study.sources.length, study.key).toBeGreaterThanOrEqual(3)
      expect(study.sources.every(s => s.locator && s.asOf <= study.reviewedAt), study.key).toBe(true)
      expect(report).toContain(`id="${study.key.replace(':', '-')}"`)
      expect(report).toContain(study.headline)
    }
  })

  it('不靠市场重新喜欢它：基准倍数不高于过去四年年底的中间，悲观倍数低于每一年年底', () => {
    for (const study of fallenRows) {
      const past = [...YEAR_END[study.key]].sort((a, b) => a - b)
      const mid = (past[Math.floor((past.length - 1) / 2)] + past[Math.ceil((past.length - 1) / 2)]) / 2
      const [bear, base] = study.model.cases.map(c => c.multiple)
      expect(base, study.key).toBeLessThanOrEqual(mid)
      expect(bear, study.key).toBeLessThan(past[0])
    }
  })
})

describe('评级还写着「条件关注」的港股和外国公司十一家', () => {
  const gateOf = (s: (typeof condRows)[number]) => { const [low, base] = priceStudy(s).values; return (base + 2 * low) / 3 }
  const report = readFileSync('public/' + COND_REPORT, 'utf8')
  /** 2022–2025 年底的倍数（和各家模型同一口径；携程剔掉 2025 年卖股份的钱，亏钱的年份不算） */
  const YEAR_END: Record<string, number[]> = {
    'hk:09961': [12.2, 17.6, 17.9], 'adr:TCOM': [12.2, 17.6, 17.9], 'hk:01024': [20, 8.8, 11.7], 'hk:06618': [73, 26, 15.8, 23],
    'hk:02331': [38.8, 15.5, 13.3, 14.8], 'hk:02313': [25.6, 24.1, 14.0, 14.2], 'hk:00914': [8.5, 8.7, 13.3, 13.8], 'cn:600585': [9.6, 12.0, 17.0, 15.2],
    'hk:00836': [12.7, 5.6, 6.6, 5.9], 'hk:02057': [21.7, 13.9, 11.7, 12.7], 'adr:ZTO': [21.7, 13.9, 11.7, 12.7],
    'hk:09626': [29], 'adr:BILI': [29], 'adr:ASML': [36.3, 34.4, 34.7, 36.8], 'adr:SAP': [37.6, 52.3, 33.6],
  }
  /** 水泥在利润低谷，悲观那年的盈利已经压得很低，倍数按正常年份的中间给，不要求低于每一年年底 */
  const TROUGH = ['hk:00914', 'cn:600585']

  it('公司页换成新结论、新情景和新报告，旧结论留档；没有一家到便宜价', () => {
    expect(condRows.map(s => s.key)).toEqual(Object.keys(YEAR_END))
    for (const study of condRows) {
      const c = pages.get(study.key)!
      const [low, base, high] = priceStudy(study).values
      expect([c.headline, c.rating, c.auto], study.key).toEqual([study.headline, study.rating, false])
      expect(c.plainLead, study.key).toBeUndefined()
      expect(c.researchReport, study.key).toBe(`${COND_REPORT}#${study.key.replace(':', '-')}`)
      expect(researchDateOf(c.marketRefresh?.originalAsOf ?? c.asOf), study.key).toEqual({ date: COND_REVIEW_DATE, basis: 'research' })
      expect(applyHoldingReview(c), study.key).toBe(c)
      const was = /评级(?:由|仍是)「([^」]+)」/.exec(study.change!)?.[1]
      expect(was, study.key).toBeTruthy()
      expect(metric(c, '上轮评级存档'), study.key).toContain(was)
      const { price, priceDate } = c.marketRefresh!
      if (priceDate === '2026-12-23') expect(price, study.key).toBeGreaterThan(gateOf(study))
      expect(studyValuation({ ...c, marketRefresh: { ...c.marketRefresh!, priceDate: '2026-12-23' } }, study, '2026-12-25')!.value, study.key).toMatchObject({ low, base, high })
      const old = /^原情景 ([\d.,]+) \/ ([\d.,]+) \/ ([\d.,]+)/.exec(study.change!)!.slice(1).map(n => Number(n.replace(/,/g, '')))
      for (const n of old) expect(metric(c, '上轮情景假设存档').replace(/,/g, ''), `${study.key} ${n}`).toContain(String(n))
    }
  })

  it('标题、纪律里写的便宜价和情景算出来的一致，来源齐，报告里都有', () => {
    for (const study of condRows) {
      for (const text of [study.headline, study.discipline.add]) {
        const said = Number(/到 ([\d.,]+) (?:美元|港元|元)(?:左右|附近)/.exec(text)![1].replace(/,/g, ''))
        expect(Math.abs(said / gateOf(study) - 1), `${study.key} ${said}`).toBeLessThan(0.02)
      }
      expect(study.sources.length, study.key).toBeGreaterThanOrEqual(3)
      expect(study.sources.every(s => s.locator && s.asOf <= study.reviewedAt), study.key).toBe(true)
      expect(report).toContain(`id="${study.key.replace(':', '-')}"`)
      expect(report).toContain(study.headline)
    }
  })

  it('不靠市场重新喜欢它：基准倍数不高于过去几年年底的中间，悲观倍数低于每一年年底', () => {
    for (const study of condRows) {
      const past = [...YEAR_END[study.key]].sort((a, b) => a - b)
      const mid = (past[Math.floor((past.length - 1) / 2)] + past[Math.ceil((past.length - 1) / 2)]) / 2
      const [bear, base] = study.model.cases.map(c => c.multiple)
      expect(base, study.key).toBeLessThanOrEqual(mid)
      expect(bear, study.key).toBeLessThanOrEqual(TROUGH.includes(study.key) ? mid : past[0])
    }
  })

  it('两地上市的盈利假设是同一套，只换货币', () => {
    const eps = (key: string) => condRows.find(s => s.key === key)!.model.cases.map(c => c.driver)
    expect(eps('hk:00914')).toEqual(eps('cn:600585'))
    for (const [h, a] of [['hk:09961', 'adr:TCOM'], ['hk:02057', 'adr:ZTO'], ['hk:09626', 'adr:BILI']]) {
      eps(h).forEach((v, i) => expect(eps(a)[i], `${a} ${i}`).toBeCloseTo(v / 6.7, 2))
    }
  })
})

describe('按旧估价写着「可以留意」「先查清楚」的美股和外国公司十八家', () => {
  const gateOf = (s: (typeof leadRows)[number]) => { const [low, base] = priceStudy(s).values; return (base + 2 * low) / 3 }
  const report = readFileSync('public/' + LEAD_REPORT, 'utf8')
  /** 2022–2025 年底的倍数（和各家模型同一口径，亏钱的年份不算） */
  const YEAR_END: Record<string, number[]> = {
    'us:CFG': [8.1, 8.5, 13.5, 15.1], 'us:RF': [9.5, 9.2, 11.0, 11.6], 'us:PNC': [11.4, 11.0, 14.0, 12.6], 'us:TFC': [8.7, 10.3, 11.8, 12.9], 'us:PRU': [9.6, 8.9, 9.4, 7.8],
    'us:SMCI': [15.5, 24.9, 15.9, 17.4], 'us:APTV': [27.3, 18.5, 9.7, 9.7], 'us:LEN': [5.8, 10.9, 9.5, 12.9], 'us:NVR': [9.4, 15.1, 16.1, 16.7], 'us:FIS': [10.2, 9.7, 15.5, 11.6],
    'ndx:ALNY': [171], 'adr:VALE': [4.2, 8.7, 6.2, 7.1], 'adr:VIPS': [8.8, 7.5, 5.9, 7.3], 'adr:MNSO': [31.4, 19.4, 20.1, 14.0],
    'adr:EDU': [71.1, 34.7, 24.1], 'hk:09901': [71.1, 34.7, 24.1], 'adr:SE': [162, 143, 50.6], 'adr:PAGS': [10.1, 11.9, 5.8, 7.4], 'adr:STNE': [37.2, 18.0, 6.8, 8.3],
  }

  it('公司页换成新结论、新情景和新报告，旧结论留档；没有一家到便宜价', () => {
    expect(leadRows.map(s => s.key)).toEqual(Object.keys(YEAR_END))
    for (const study of leadRows) {
      const c = pages.get(study.key)!
      const [low, base, high] = priceStudy(study).values
      expect([c.headline, c.rating, c.auto], study.key).toEqual([study.headline, study.rating, false])
      expect(c.plainLead, study.key).toBeUndefined()
      expect(c.researchReport, study.key).toBe(`${LEAD_REPORT}#${study.key.replace(':', '-')}`)
      expect(researchDateOf(c.marketRefresh?.originalAsOf ?? c.asOf), study.key).toEqual({ date: LEAD_REVIEW_DATE, basis: 'research' })
      expect(applyHoldingReview(c), study.key).toBe(c)
      const was = /评级(?:由|仍是)「([^」]+)」/.exec(study.change!)?.[1]
      expect(was, study.key).toBeTruthy()
      expect(metric(c, '上轮评级存档'), study.key).toContain(was)
      const { price, priceDate } = c.marketRefresh!
      if (priceDate === '2026-12-23') expect(price, study.key).toBeGreaterThan(gateOf(study))
      expect(studyValuation({ ...c, marketRefresh: { ...c.marketRefresh!, priceDate: '2026-12-23' } }, study, '2026-12-25')!.value, study.key).toMatchObject({ low, base, high })
      // 新东方港股原来没有情景价
      if (study.key === 'hk:09901') { expect(study.change).toMatch(/^原来没有给情景价/); continue }
      const old = /^原情景 ([\d.,]+) \/ ([\d.,]+) \/ ([\d.,]+)/.exec(study.change!)!.slice(1).map(n => Number(n.replace(/,/g, '')))
      for (const n of old) expect(metric(c, '上轮情景假设存档').replace(/,/g, ''), `${study.key} ${n}`).toContain(String(n))
    }
  })

  it('标题、纪律里写的便宜价和情景算出来的一致，来源齐，报告里都有', () => {
    for (const study of leadRows) {
      for (const text of [study.headline, study.discipline.add]) {
        const said = Number(/到 ([\d.,]+) (?:美元|港元)(?:左右|附近)/.exec(text)![1].replace(/,/g, ''))
        expect(Math.abs(said / gateOf(study) - 1), `${study.key} ${said}`).toBeLessThan(0.02)
      }
      expect(study.sources.length, study.key).toBeGreaterThanOrEqual(3)
      expect(study.sources.every(s => s.locator && s.asOf <= study.reviewedAt), study.key).toBe(true)
      expect(report).toContain(`id="${study.key.replace(':', '-')}"`)
      expect(report).toContain(study.headline)
    }
  })

  it('不靠市场重新喜欢它：基准倍数不高于过去几年年底的中间，悲观倍数低于每一年年底', () => {
    for (const study of leadRows) {
      const past = [...YEAR_END[study.key]].sort((a, b) => a - b)
      const mid = (past[Math.floor((past.length - 1) / 2)] + past[Math.ceil((past.length - 1) / 2)]) / 2
      const [bear, base] = study.model.cases.map(c => c.multiple)
      expect(base, study.key).toBeLessThanOrEqual(mid)
      expect(bear, study.key).toBeLessThan(past[0])
    }
  })

  it('新东方两地股票的盈利假设是同一套，10 股港股算 1 份美股', () => {
    const eps = (key: string) => leadRows.find(s => s.key === key)!.model.cases.map(c => c.driver)
    eps('hk:09901').forEach((v, i) => expect(v * 10).toBeCloseTo(eps('adr:EDU')[i], 6))
  })
})

describe('市值最大的美国公司十八家', () => {
  const gateOf = (s: (typeof topRows)[number]) => { const [low, base] = priceStudy(s).values; return (base + 2 * low) / 3 }
  const report = readFileSync('public/' + TOP_REPORT, 'utf8')
  /** 2022–2025 年底的倍数（和各家模型同一口径；亚马逊去掉股票投资涨跌，美光只有 2022 年底能比） */
  const YEAR_END: Record<string, number[]> = {
    'us:AAPL': [21.3, 31.4, 37.1, 36.4], 'us:AMZN': [81, 53.7, 38.5, 38.1], 'us:META': [14.0, 23.8, 24.5, 22.2], 'us:TSLA': [34, 58, 198, 416],
    'us:BRK.B': [22.1, 20.8, 20.6, 24.4], 'us:WMT': [22.5, 23.7, 36.0, 42.2], 'us:LLY': [46.1, 92.2, 59.4, 44.4], 'us:JPM': [11.1, 10.5, 12.1, 16.1],
    'us:V': [27.7, 29.7, 31.4, 30.6], 'us:MA': [32.7, 34.8, 36.1, 33.6], 'us:JNJ': [17.4, 15.8, 14.5, 19.2], 'us:XOM': [7.8, 10.5, 13.8, 17.2],
    'us:COST': [34.7, 46.6, 55.3, 47.4], 'us:MU': [6.0], 'us:ABBV': [11.7, 13.9, 17.6, 22.8], 'us:AMD': [18.5, 55.6, 36.5, 51.4],
    'us:NFLX': [29.6, 40.6, 45.0, 37.1], 'us:CSCO': [16.9, 16.5, 23.3, 30.2],
  }
  /** 油价最高的 2022 年底倍数最低，不能拿来配低油价时的盈利；悲观只要求低于其余三年 */
  const PEAK_YEAR = { 'us:XOM': 7.8 } as Record<string, number>

  it('公司页换成新结论、新情景和新报告，旧结论留档；没有一家到便宜价', () => {
    expect(topRows.map(s => s.key)).toEqual(Object.keys(YEAR_END))
    for (const study of topRows) {
      const c = pages.get(study.key)!
      const [low, base, high] = priceStudy(study).values
      expect([c.headline, c.rating, c.auto], study.key).toEqual([study.headline, study.rating, false])
      expect(c.plainLead, study.key).toBeUndefined()
      expect(c.researchReport, study.key).toBe(`${TOP_REPORT}#${study.key.replace(':', '-')}`)
      expect(researchDateOf(c.marketRefresh?.originalAsOf ?? c.asOf), study.key).toEqual({ date: TOP_REVIEW_DATE, basis: 'research' })
      expect(applyHoldingReview(c), study.key).toBe(c)
      const was = /评级(?:由|仍是)「([^」]+)」/.exec(study.change!)?.[1]
      expect(was, study.key).toBeTruthy()
      expect(metric(c, '上轮评级存档'), study.key).toContain(was)
      const { price, priceDate } = c.marketRefresh!
      if (priceDate === '2026-12-23') expect(price, study.key).toBeGreaterThan(gateOf(study))
      expect(studyValuation({ ...c, marketRefresh: { ...c.marketRefresh!, priceDate: '2026-12-23' } }, study, '2026-12-25')!.value, study.key).toMatchObject({ low, base, high })
      // 特斯拉、奈飞原来没有情景价
      if (['us:TSLA', 'us:NFLX'].includes(study.key)) { expect(study.change).toMatch(/^原来没有给情景价/); continue }
      const old = /^原情景 ([\d.,]+) \/ ([\d.,]+) \/ ([\d.,]+)/.exec(study.change!)!.slice(1).map(n => Number(n.replace(/,/g, '')))
      for (const n of old) expect(metric(c, '上轮情景假设存档').replace(/,/g, ''), `${study.key} ${n}`).toContain(String(n))
    }
  })

  it('标题、纪律里写的便宜价和情景算出来的一致，来源齐，报告里都有', () => {
    for (const study of topRows) {
      for (const text of [study.headline, study.discipline.add]) {
        const said = Number(/到 ([\d.,]+) 美元(?:左右|附近)/.exec(text)![1].replace(/,/g, ''))
        expect(Math.abs(said / gateOf(study) - 1), `${study.key} ${said}`).toBeLessThan(0.02)
      }
      expect(study.sources.length, study.key).toBeGreaterThanOrEqual(3)
      expect(study.sources.every(s => s.locator && s.asOf <= study.reviewedAt), study.key).toBe(true)
      expect(report).toContain(`id="${study.key.replace(':', '-')}"`)
      expect(report).toContain(study.headline)
    }
  })

  it('不靠市场重新喜欢它：基准倍数不高于过去几年年底的中间，悲观倍数低于每一年年底', () => {
    for (const study of topRows) {
      const past = [...YEAR_END[study.key]].sort((a, b) => a - b)
      const mid = (past[Math.floor((past.length - 1) / 2)] + past[Math.ceil((past.length - 1) / 2)]) / 2
      const [bear, base] = study.model.cases.map(c => c.multiple)
      expect(base, study.key).toBeLessThanOrEqual(mid)
      expect(bear, study.key).toBeLessThan(past.filter(n => n !== PEAK_YEAR[study.key])[0])
    }
  })
})

describe('旧估价写着「可以留意」「先查清楚」的 A 股和港股二十六家', () => {
  const gateOf = (s: (typeof plainRows)[number]) => { const [low, base] = priceStudy(s).values; return (base + 2 * low) / 3 }
  const report = readFileSync('public/' + PLAIN_REPORT, 'utf8')
  /** 2022–2025 年底的倍数，和各家模型同一口径（多数去掉一次性项目）；亏损年份和上市以前不列。荣昌、三生国健、金山云、云知声是股价除以每股收入 */
  const YEAR_END: Record<string, number[]> = {
    'cn:000426': [55.7, 16.3, 12.8, 36.6], 'cn:002155': [35.4, 27.4, 22.3, 22.1], 'cn:002532': [13.5, 12.7, 8.2, 15.5], 'cn:600595': [11.5, 12.0, 16.1, 19.5],
    'cn:600711': [51.3, 7.6, 23.9], 'cn:600295': [6.6, 9.5, 16.8, 15.9], 'hk:01898': [3.9, 4.1, 5.5, 6.3], 'cn:301358': [16.9, 60.2, 39.7],
    'cn:300373': [27.5, 28.3, 24.8, 32.2], 'cn:688213': [79.4, 38.8], 'cn:002841': [22.9, 27.6, 30.7, 36.7], 'cn:002236': [21.7, 20.5, 22.5, 22.8],
    'cn:603379': [38.5, 99.2, 31.3, 18.1], 'cn:000997': [29.3, 18.7, 20.8, 27.3], 'cn:000623': [9.8, 12.1, 13.3, 9.8], 'cn:002432': [1.5, 14.7, 12.0, 8.2],
    'cn:600062': [17.1, 15.7, 14.4, 12.1], 'cn:688331': [13.5], 'cn:688336': [34], 'cn:601128': [7.5, 5.3, 6.0, 5.5],
    'cn:000729': [110.2, 48.6, 32.6, 20.8], 'cn:002558': [14.5, 14.9, 14.4, 37.6], 'cn:600363': [45.8, 47.2, 114, 63.7], 'hk:06098': [11.2, 4.9, 5.2, 6.8],
    'hk:03896': [0.84, 0.93, 2.49, 2.23], 'hk:09678': [20],
  }
  /** 鄂尔多斯 2022 年利润最高、九安 2022 年检测盒暴利，那两年的低倍数不能拿来配平常年份的盈利；悲观只要求低于其余几年 */
  const PEAK_YEAR: Record<string, number> = { 'cn:600295': 6.6, 'cn:002432': 1.5 }

  it('公司页换成新结论、新情景和新报告，旧结论留档；没有一家到便宜价', () => {
    expect(plainRows.map(s => s.key)).toEqual(Object.keys(YEAR_END))
    for (const study of plainRows) {
      const c = pages.get(study.key)!
      const [low, base, high] = priceStudy(study).values
      expect([c.headline, c.rating, c.auto], study.key).toEqual([study.headline, study.rating, false])
      expect(c.plainLead, study.key).toBeUndefined()
      expect(c.researchReport, study.key).toBe(`${PLAIN_REPORT}#${study.key.replace(':', '-')}`)
      expect(researchDateOf(c.marketRefresh?.originalAsOf ?? c.asOf), study.key).toEqual({ date: PLAIN_REVIEW_DATE, basis: 'research' })
      expect(applyHoldingReview(c), study.key).toBe(c)
      const was = /评级(?:由|仍是)「([^」]+)」/.exec(study.change!)?.[1]
      expect(was, study.key).toBeTruthy()
      expect(metric(c, '上轮评级存档'), study.key).toContain(was)
      const { price, priceDate } = c.marketRefresh!
      if (priceDate === '2026-12-23') expect(price, study.key).toBeGreaterThan(gateOf(study))
      expect(studyValuation({ ...c, marketRefresh: { ...c.marketRefresh!, priceDate: '2026-12-23' } }, study, '2026-12-25')!.value, study.key).toMatchObject({ low, base, high })
      const old = /^原情景 ([\d.,]+) \/ ([\d.,]+) \/ ([\d.,]+)/.exec(study.change!)!.slice(1).map(n => Number(n.replace(/,/g, '')))
      for (const n of old) expect(metric(c, '上轮情景假设存档').replace(/,/g, ''), `${study.key} ${n}`).toContain(String(n))
    }
  })

  it('标题、纪律里写的便宜价和情景算出来的一致，来源齐，报告里都有', () => {
    for (const study of plainRows) {
      for (const text of [study.headline, study.discipline.add]) {
        const said = Number(/到 ([\d.,]+) (?:元|港元)(?:左右|附近)/.exec(text)![1].replace(/,/g, ''))
        expect(Math.abs(said / gateOf(study) - 1), `${study.key} ${said}`).toBeLessThan(0.02)
      }
      expect(study.sources.length, study.key).toBeGreaterThanOrEqual(3)
      expect(study.sources.every(s => s.locator && s.asOf <= study.reviewedAt), study.key).toBe(true)
      expect(report).toContain(`id="${study.key.replace(':', '-')}"`)
      expect(report).toContain(study.headline)
    }
  })

  it('不靠市场重新喜欢它：基准倍数不高于过去几年年底的中间，悲观倍数低于每一年年底', () => {
    for (const study of plainRows) {
      const past = [...YEAR_END[study.key]].sort((a, b) => a - b)
      const mid = (past[Math.floor((past.length - 1) / 2)] + past[Math.ceil((past.length - 1) / 2)]) / 2
      const [bear, base] = study.model.cases.map(c => c.multiple)
      expect(base, study.key).toBeLessThanOrEqual(mid)
      expect(bear, study.key).toBeLessThan(past.filter(n => n !== PEAK_YEAR[study.key])[0])
    }
  })
})

describe('还写着「条件关注」的美国公司十九家', () => {
  const gateOf = (s: (typeof ucondRows)[number]) => { const [low, base] = priceStudy(s).values; return (base + 2 * low) / 3 }
  const report = readFileSync('public/' + UCOND_REPORT, 'utf8')
  /** 2022–2025 年底的倍数，和各家模型同一口径（多数是主业每股盈利；GoDaddy 去掉一次性的税）。Caris 是股价除以每股收入，只有 2025 年底 */
  const YEAR_END: Record<string, number[]> = {
    'us:SYF': [5.3, 7.4, 7.6, 9.0], 'us:CF': [5.2, 10.1, 12.7, 8.6], 'us:APA': [6.1, 7.9, 6.1, 6.5], 'us:HIG': [10.0, 9.1, 10.6, 10.3],
    'us:EIX': [13.7, 15.0, 16.2, 9.2], 'us:PCG': [14.8, 14.7, 14.8, 10.7], 'us:UAL': [15.0, 4.1, 9.2, 10.5], 'us:DAL': [10.3, 6.4, 9.8, 11.9],
    'us:T': [7.2, 7.0, 10.1, 11.7], 'us:CMCSA': [9.6, 11.0, 8.7, 6.9], 'us:LDOS': [15.9, 14.8, 14.1, 15.0], 'us:TXT': [15.9, 14.4, 14.0, 14.3],
    'us:IT': [29.8, 39.8, 34.4, 19.2], 'us:CTSH': [13.0, 16.6, 16.2, 15.7], 'us:GDDY': [34.2, 40, 43, 21], 'us:CAI': [9.8],
    'us:COO': [26.6, 29.6, 24.9, 19.8], 'us:KR': [10.5, 9.6, 13.7, 12.9], 'us:GEHC': [17.3, 19.7, 17.4, 17.9],
  }
  /** CF 2022 年、两家航空 2023 年利润正在高处，那年的低倍数不能拿来配坏年份的盈利；悲观只要求低于其余几年 */
  const PEAK_YEAR: Record<string, number> = { 'us:CF': 5.2, 'us:UAL': 4.1, 'us:DAL': 6.4 }

  it('公司页换成新结论、新情景和新报告，旧结论留档；没有一家到便宜价', () => {
    expect(ucondRows.map(s => s.key)).toEqual(Object.keys(YEAR_END))
    for (const study of ucondRows) {
      const c = pages.get(study.key)!
      const [low, base, high] = priceStudy(study).values
      expect([c.headline, c.rating, c.auto], study.key).toEqual([study.headline, study.rating, false])
      expect(c.plainLead, study.key).toBeUndefined()
      expect(c.researchReport, study.key).toBe(`${UCOND_REPORT}#${study.key.replace(':', '-')}`)
      expect(researchDateOf(c.marketRefresh?.originalAsOf ?? c.asOf), study.key).toEqual({ date: UCOND_REVIEW_DATE, basis: 'research' })
      expect(applyHoldingReview(c), study.key).toBe(c)
      const was = /评级(?:由|仍是)「([^」]+)」/.exec(study.change!)?.[1]
      expect(was, study.key).toBeTruthy()
      expect(metric(c, '上轮评级存档'), study.key).toContain(was)
      const { price, priceDate } = c.marketRefresh!
      if (priceDate === '2026-12-24') expect(price, study.key).toBeGreaterThan(gateOf(study))
      expect(studyValuation({ ...c, marketRefresh: { ...c.marketRefresh!, priceDate: '2026-12-23' } }, study, '2026-12-25')!.value, study.key).toMatchObject({ low, base, high })
      const old = /^原情景 ([\d.,]+) \/ ([\d.,]+) \/ ([\d.,]+)/.exec(study.change!)!.slice(1).map(n => Number(n.replace(/,/g, '')))
      for (const n of old) expect(metric(c, '上轮情景假设存档').replace(/,/g, ''), `${study.key} ${n}`).toContain(String(n))
    }
  })

  it('标题、纪律里写的便宜价和情景算出来的一致，来源齐，报告里都有', () => {
    for (const study of ucondRows) {
      for (const text of [study.headline, study.discipline.add]) {
        const said = Number(/到 ([\d.,]+) 美元(?:左右|附近)/.exec(text)![1].replace(/,/g, ''))
        expect(Math.abs(said / gateOf(study) - 1), `${study.key} ${said}`).toBeLessThan(0.02)
      }
      expect(study.sources.length, study.key).toBeGreaterThanOrEqual(3)
      expect(study.sources.every(s => s.locator && s.asOf <= study.reviewedAt), study.key).toBe(true)
      expect(report).toContain(`id="${study.key.replace(':', '-')}"`)
      expect(report).toContain(study.headline)
    }
  })

  it('不靠市场重新喜欢它：基准倍数不高于过去几年年底的中间，悲观倍数低于每一年年底', () => {
    for (const study of ucondRows) {
      const past = [...YEAR_END[study.key]].sort((a, b) => a - b)
      const mid = (past[Math.floor((past.length - 1) / 2)] + past[Math.ceil((past.length - 1) / 2)]) / 2
      const [bear, base] = study.model.cases.map(c => c.multiple)
      expect(base, study.key).toBeLessThanOrEqual(mid)
      expect(bear, study.key).toBeLessThan(past.filter(n => n !== PEAK_YEAR[study.key])[0])
    }
  })
})

describe('机会雷达里还没重看过的三十三家', () => {
  const gateOf = (s: (typeof radarRows)[number]) => { const [low, base] = priceStudy(s).values; return (base + 2 * low) / 3 }
  const report = readFileSync('public/' + RADAR_REPORT, 'utf8')
  /** 2022–2025 年底的倍数，和各家模型同一口径（A 股去掉一次性，美股多用公司自己算的主业每股）；亏损年份、上市以前、利润太薄的年份不列 */
  const YEAR_END: Record<string, number[]> = {
    'cn:002463': [17.8, 30.0, 29.9, 37.4], 'cn:002916': [24.7, 36.5, 36.8, 49.7], 'cn:600183': [23.5, 39.5, 34.9, 54.6], 'cn:002384': [19.9, 19.3, 55.4, 160.5],
    'cn:603296': [26.7, 30.7, 28.4], 'cn:000977': [18.1, 44.7, 40.8, 47.0], 'cn:300857': [33.9, 47.0, 39.1, 51.4], 'cn:601816': [20.9, 23.7, 19.1],
    'cn:601766': [18.4, 16.6, 23.7, 17.8], 'cn:002008': [27.6, 46.9, 59.2, 52.3], 'cn:301200': [37.9, 117.0, 50.5, 61.3], 'cn:688111': [109.2, 110.8, 80.5, 77.4],
    'cn:300033': [31.3, 60.1, 84.8, 54.0], 'cn:002709': [14.8, 25.5, 78.2, 69.2], 'hk:00669': [19.0, 22.3, 21.5, 17.6], 'hk:00300': [12.1, 11.2, 14.4, 13.9],
    'hk:06181': [23.9, 19.6], 'hk:09992': [50.1, 22.7, 35.7, 17.6], 'hk:01698': [19.5, 16.3, 16.8, 19.9], 'hk:00241': [105, 38, 26, 32],
    'hk:01810': [28, 18, 30, 23], 'adr:TME': [19.5, 16.3, 16.8, 19.9], 'us:JKHY': [34.9, 33.0, 30.8], 'us:FDS': [29.9, 32.6, 29.2, 17.1],
    'us:PAYX': [30.7, 27.9, 29.7, 22.5], 'us:TMUS': [23.1, 22.8, 20.9], 'us:CPAY': [11.4, 16.7, 17.8, 14.1], 'us:HSY': [27.2, 19.4, 18.1, 28.8],
    'us:FICO': [42.2, 68.8, 97.4, 63.7], 'us:DELL': [5.3, 10.4, 14.2, 12.2], 'us:TPR': [11.0, 9.5, 15.2, 25.1], 'us:APP': [40.7, 71.5, 69.1],
    'us:RL': [12.6, 17.3, 22.4, 28.7], 'us:APH': [25.4, 32.8, 36.7, 40.5],
  }
  /** 大族激光、天赐材料 2022 年利润正在高处，戴尔 2022 年电脑刚退潮：那年的低倍数不能拿来配坏年份的盈利；悲观只要求低于其余几年 */
  const PEAK_YEAR: Record<string, number> = { 'cn:002008': 27.6, 'cn:002709': 14.8, 'us:DELL': 5.3 }
  /** 旧研究缺数据、没有给过情景价的 */
  const NO_OLD = ['cn:601816', 'cn:601766', 'cn:002008', 'cn:301200', 'hk:06181', 'hk:01698', 'us:TPR', 'us:RL']

  it('公司页换成新结论、新情景和新报告，旧结论留档；没有一家到便宜价', () => {
    expect(radarRows.map(s => s.key)).toEqual(Object.keys(YEAR_END))
    for (const study of radarRows) {
      const c = pages.get(study.key)!
      const [low, base, high] = priceStudy(study).values
      expect([c.headline, c.rating, c.auto], study.key).toEqual([study.headline, study.rating, false])
      expect(c.plainLead, study.key).toBeUndefined()
      expect(c.researchReport, study.key).toBe(`${RADAR_REPORT}#${study.key.replace(':', '-')}`)
      expect(researchDateOf(c.marketRefresh?.originalAsOf ?? c.asOf), study.key).toEqual({ date: RADAR_REVIEW_DATE, basis: 'research' })
      expect(applyHoldingReview(c), study.key).toBe(c)
      const was = /评级(?:由|仍是)「([^」]+)」/.exec(study.change!)?.[1]
      expect(was, study.key).toBeTruthy()
      expect(metric(c, '上轮评级存档'), study.key).toContain(was)
      const { price, priceDate } = c.marketRefresh!
      if (priceDate === '2026-12-24') expect(price, study.key).toBeGreaterThan(gateOf(study))
      expect(studyValuation({ ...c, marketRefresh: { ...c.marketRefresh!, priceDate: '2026-12-23' } }, study, '2026-12-25')!.value, study.key).toMatchObject({ low, base, high })
      if (NO_OLD.includes(study.key)) { expect(study.change, study.key).toMatch(/^原来没有给情景价/); continue }
      const old = /^原情景 ([\d.,]+) \/ ([\d.,]+) \/ ([\d.,]+)/.exec(study.change!)!.slice(1).map(n => Number(n.replace(/,/g, '')))
      for (const n of old) expect(metric(c, '上轮情景假设存档').replace(/,/g, ''), `${study.key} ${n}`).toContain(String(n))
    }
  })

  it('标题、纪律里写的便宜价和情景算出来的一致，来源齐，报告里都有', () => {
    for (const study of radarRows) {
      for (const text of [study.headline, study.discipline.add]) {
        const said = Number(/到 ([\d.,]+) (?:美元|元|港元)(?:左右|附近)/.exec(text)![1].replace(/,/g, ''))
        expect(Math.abs(said / gateOf(study) - 1), `${study.key} ${said}`).toBeLessThan(0.02)
      }
      expect(study.sources.length, study.key).toBeGreaterThanOrEqual(3)
      expect(study.sources.every(s => s.locator && s.asOf <= study.reviewedAt), study.key).toBe(true)
      expect(report).toContain(`id="${study.key.replace(':', '-')}"`)
      expect(report).toContain(study.headline)
    }
  })

  it('不靠市场重新喜欢它：基准倍数不高于过去几年年底的中间，悲观倍数低于每一年年底', () => {
    for (const study of radarRows) {
      const past = [...YEAR_END[study.key]].sort((a, b) => a - b)
      const mid = (past[Math.floor((past.length - 1) / 2)] + past[Math.ceil((past.length - 1) / 2)]) / 2
      const [bear, base] = study.model.cases.map(c => c.multiple)
      expect(base, study.key).toBeLessThanOrEqual(mid)
      expect(bear, study.key).toBeLessThan(past.filter(n => n !== PEAK_YEAR[study.key])[0])
    }
  })
})

describe('大家最常听说的大公司三十五家', () => {
  const gateOf = (s: (typeof blueRows)[number]) => { const [low, base] = priceStudy(s).values; return (base + 2 * low) / 3 }
  const report = readFileSync('public/' + BLUE_REPORT, 'utf8')
  /** 2022–2025 年底的倍数，和各家模型同一口径（A 股去掉一次性，美股多用公司自己算的主业每股，英特尔是市销率）；亏损、利润太薄或突然塌下来的年份不列。比亚迪、神华港股按当年年底 A/H 差价折回来；立讯港股 2026 年才上市，拿 A 股的比 */
  const YEAR_END: Record<string, number[]> = {
    'cn:600519': [34.5, 29.0, 22.2, 21.0], 'cn:000858': [26.3, 18.1, 17.1], 'cn:000568': [32.0, 20.1, 13.8, 15.9], 'cn:600809': [43.0, 26.9, 18.4, 17.1],
    'cn:600887': [23.1, 17.0, 32.0, 16.3], 'cn:000651': [7.6, 6.6, 8.5, 8.1], 'cn:603288': [61.8, 39.1, 42.1, 31.6], 'cn:002594': [47.9, 20.2, 22.2, 30.3],
    'hk:01211': [31.7, 19.8, 19.6, 26.6], 'cn:002475': [26.7, 24.1, 25.2, 29.1], 'hk:02475': [26.7, 24.1, 25.2, 29.1], 'cn:300760': [40.2, 30.8, 27.0, 28.6],
    'cn:300059': [31.2, 28.2, 44.1, 31.4], 'cn:600900': [22.3, 20.8, 22.2, 19.9], 'cn:601088': [7.8, 9.9, 14.4, 16.6], 'hk:01088': [5.7, 7.7, 10.4, 14.3],
    'cn:002352': [53.0, 27.6, 21.2, 20.7], 'hk:03690': [19.8, 20.1], 'hk:00005': [8.6, 6.6, 7.4, 10.3], 'adr:HSBC': [8.6, 6.6, 7.4, 10.3],
    'hk:00941': [8.5, 10.7, 12.6, 12.4], 'cn:600941': [12.5, 18.0, 20.7, 17.1], 'hk:01299': [20.6, 16.1, 12.0, 15.1], 'hk:00388': [42.4, 28.6, 28.6, 29.0],
    'hk:02020': [32.1, 18.7, 17.2, 14.8], 'hk:09633': [51.7, 38.2, 29.6, 29.9], 'us:KO': [25.6, 21.9, 21.6, 23.3], 'us:MCD': [26.1, 24.8, 24.7, 25.1],
    'us:PG': [26.1, 24.8, 25.4, 21.0], 'us:HD': [18.9, 22.7, 25.5, 23.4], 'us:DIS': [24.6, 24.0, 22.4, 19.2], 'us:UNH': [23.9, 21.0, 18.3, 20.2],
    'us:MRK': [14.8, 13.0, 11.7], 'us:INTC': [1.73, 3.9, 1.62, 3.16], 'us:IBM': [15.4, 17.0, 21.3, 25.6], 'us:CAT': [17.3, 13.9, 16.6, 30.1],
    'us:PLTR': [107, 69, 185, 237], 'us:PM': [16.9, 15.7, 18.3, 21.3], 'us:WFC': [12.6, 10.2, 13.1, 14.9], 'us:CVX': [9.5, 11.4, 14.4, 20.9],
  }
  /** 神华、雪佛龙 2022 年利润在最高处：那年的低倍数不能拿来配坏年份的盈利；悲观只要求低于其余几年 */
  const PEAK_YEAR: Record<string, number> = { 'cn:601088': 7.8, 'hk:01088': 5.7, 'us:CVX': 9.5 }
  /** 旧研究缺数据、没有给过情景价的 */
  const NO_OLD = ['cn:002352', 'hk:03690', 'hk:01299', 'us:CVX']

  it('公司页换成新结论、新情景和新报告，旧结论留档；没有一家到便宜价', () => {
    expect(blueRows.map(s => s.key)).toEqual(Object.keys(YEAR_END))
    for (const study of blueRows) {
      const c = pages.get(study.key)!
      const [low, base, high] = priceStudy(study).values
      expect([c.headline, c.rating, c.auto], study.key).toEqual([study.headline, study.rating, false])
      expect(c.plainLead, study.key).toBeUndefined()
      expect(c.researchReport, study.key).toBe(`${BLUE_REPORT}#${study.key.replace(':', '-')}`)
      expect(researchDateOf(c.marketRefresh?.originalAsOf ?? c.asOf), study.key).toEqual({ date: BLUE_REVIEW_DATE, basis: 'research' })
      expect(applyHoldingReview(c), study.key).toBe(c)
      const was = /评级(?:由|仍是)「([^」]+)」/.exec(study.change!)?.[1]
      expect(was, study.key).toBeTruthy()
      expect(metric(c, '上轮评级存档'), study.key).toContain(was)
      const { price, priceDate } = c.marketRefresh!
      if (priceDate === '2026-12-24') expect(price, study.key).toBeGreaterThan(gateOf(study))
      expect(studyValuation({ ...c, marketRefresh: { ...c.marketRefresh!, priceDate: '2026-12-23' } }, study, '2026-12-25')!.value, study.key).toMatchObject({ low, base, high })
      if (NO_OLD.includes(study.key)) { expect(study.change, study.key).toMatch(/^原来没有给情景价/); continue }
      const old = /^原情景 ([\d.,]+) \/ ([\d.,]+) \/ ([\d.,]+)/.exec(study.change!)!.slice(1).map(n => Number(n.replace(/,/g, '')))
      for (const n of old) expect(metric(c, '上轮情景假设存档').replace(/,/g, ''), `${study.key} ${n}`).toContain(String(n))
    }
  })

  it('标题、纪律里写的便宜价和情景算出来的一致，来源齐，报告里都有', () => {
    for (const study of blueRows) {
      for (const text of [study.headline, study.discipline.add]) {
        const said = Number(/到 ([\d.,]+) (?:美元|元|港元)(?:左右|附近)/.exec(text)![1].replace(/,/g, ''))
        expect(Math.abs(said / gateOf(study) - 1), `${study.key} ${said}`).toBeLessThan(0.02)
      }
      expect(study.sources.length, study.key).toBeGreaterThanOrEqual(3)
      expect(study.sources.every(s => s.locator && s.asOf <= study.reviewedAt), study.key).toBe(true)
      expect(report).toContain(`id="${study.key.replace(':', '-')}"`)
      expect(report).toContain(study.headline)
    }
  })

  it('不靠市场重新喜欢它：基准倍数不高于过去几年年底的中间，悲观倍数低于每一年年底', () => {
    for (const study of blueRows) {
      const past = [...YEAR_END[study.key]].sort((a, b) => a - b)
      const mid = (past[Math.floor((past.length - 1) / 2)] + past[Math.ceil((past.length - 1) / 2)]) / 2
      const [bear, base] = study.model.cases.map(c => c.multiple)
      expect(base, study.key).toBeLessThanOrEqual(mid)
      expect(bear, study.key).toBeLessThan(past.filter(n => n !== PEAK_YEAR[study.key])[0])
    }
  })
})

describe('还写着「条件关注」「唯一达标」的二十二家', () => {
  const gateOf = (s: (typeof lastRows)[number]) => { const [low, base] = priceStudy(s).values; return (base + 2 * low) / 3 }
  const report = readFileSync('public/' + LAST_REPORT, 'utf8')
  /** 2022–2025 年底的倍数，和各家模型同一口径（A 股去掉一次性，美股多用公司调整后的每股，中芯国际是市销率）；亏损的年份不列：锦江、皇家加勒比、金沙的 2022 年 */
  const YEAR_END: Record<string, number[]> = {
    'cn:000895': [17.2, 19.6, 18.7, 18.6], 'cn:600600': [45.7, 27.4, 27.9, 20.2], 'cn:603369': [25.6, 19.5, 16.8, 16.7], 'cn:605499': [52.6, 39.0, 39.6, 33.2],
    'cn:000999': [20.8, 18.1, 18.3, 15.1], 'cn:002078': [11.6, 11.2, 12.8, 13.8], 'cn:600483': [8.0, 8.3, 10.0, 9.0], 'cn:603939': [37.5, 29.7, 20.3, 17.1],
    'cn:603233': [37.4, 24.9, 19.4, 16.4], 'cn:600754': [41.3, 53.3, 28.5], 'cn:603596': [52.6, 35.1, 24.3, 25.5], 'hk:00981': [2.3, 3.2, 4.0, 7.8],
    'cn:688981': [6.6, 9.3, 13.0, 14.6], 'us:PEP': [26.6, 22.3, 18.6, 17.6], 'us:GILD': [11.8, 12.1, 20.0, 15.1], 'us:REGN': [16.0, 20.1, 15.6, 17.4],
    'us:IDXX': [50.8, 55.2, 38.7, 51.7], 'us:STE': [22.5, 24.9, 22.3, 24.9], 'us:A': [28.7, 25.6, 25.4, 24.3], 'us:EXPE': [12.9, 15.7, 15.4, 17.9],
    'us:RCL': [19.1, 19.5, 17.8], 'us:LVS': [26.5, 22.6, 21.6], 'us:PHM': [4.3, 9.2, 8.1, 10.4],
  }
  /** 普尔特 2022 年利润在高处：那年的低倍数不能拿来配坏年份的盈利；悲观只要求低于其余几年 */
  const PEAK_YEAR: Record<string, number> = { 'us:PHM': 4.3 }
  /** 旧研究缺数据、没有给过情景价的 */
  const NO_OLD = ['us:EXPE', 'us:RCL']

  it('公司页换成新结论、新情景和新报告，旧结论留档；没有一家到便宜价', () => {
    expect(lastRows.map(s => s.key)).toEqual(Object.keys(YEAR_END))
    for (const study of lastRows) {
      const c = pages.get(study.key)!
      const [low, base, high] = priceStudy(study).values
      expect([c.headline, c.rating, c.auto], study.key).toEqual([study.headline, study.rating, false])
      expect(c.plainLead, study.key).toBeUndefined()
      expect(c.researchReport, study.key).toBe(`${LAST_REPORT}#${study.key.replace(':', '-')}`)
      expect(researchDateOf(c.marketRefresh?.originalAsOf ?? c.asOf), study.key).toEqual({ date: LAST_REVIEW_DATE, basis: 'research' })
      expect(applyHoldingReview(c), study.key).toBe(c)
      const was = /评级(?:由|仍是)「([^」]+)」/.exec(study.change!)?.[1]
      expect(was, study.key).toBeTruthy()
      expect(metric(c, '上轮评级存档'), study.key).toContain(was)
      const { price, priceDate } = c.marketRefresh!
      if (priceDate === '2026-12-24') expect(price, study.key).toBeGreaterThan(gateOf(study))
      expect(studyValuation({ ...c, marketRefresh: { ...c.marketRefresh!, priceDate: '2026-12-23' } }, study, '2026-12-25')!.value, study.key).toMatchObject({ low, base, high })
      if (NO_OLD.includes(study.key)) { expect(study.change, study.key).toMatch(/^原来没有给情景价/); continue }
      const old = /^原情景 ([\d.,]+) \/ ([\d.,]+) \/ ([\d.,]+)/.exec(study.change!)!.slice(1).map(n => Number(n.replace(/,/g, '')))
      for (const n of old) expect(metric(c, '上轮情景假设存档').replace(/,/g, ''), `${study.key} ${n}`).toContain(String(n))
    }
  })

  it('标题、纪律里写的便宜价和情景算出来的一致，来源齐，报告里都有', () => {
    for (const study of lastRows) {
      for (const text of [study.headline, study.discipline.add]) {
        const said = Number(/到 ([\d.,]+) (?:美元|元|港元)(?:左右|附近)/.exec(text)![1].replace(/,/g, ''))
        expect(Math.abs(said / gateOf(study) - 1), `${study.key} ${said}`).toBeLessThan(0.02)
      }
      expect(study.sources.length, study.key).toBeGreaterThanOrEqual(3)
      expect(study.sources.every(s => s.locator && s.asOf <= study.reviewedAt), study.key).toBe(true)
      expect(report).toContain(`id="${study.key.replace(':', '-')}"`)
      expect(report).toContain(study.headline)
    }
  })

  it('不靠市场重新喜欢它：基准倍数不高于过去几年年底的中间，悲观倍数低于每一年年底', () => {
    for (const study of lastRows) {
      const past = [...YEAR_END[study.key]].sort((a, b) => a - b)
      const mid = (past[Math.floor((past.length - 1) / 2)] + past[Math.ceil((past.length - 1) / 2)]) / 2
      const [bear, base] = study.model.cases.map(c => c.multiple)
      expect(base, study.key).toBeLessThanOrEqual(mid)
      expect(bear, study.key).toBeLessThan(past.filter(n => n !== PEAK_YEAR[study.key])[0])
    }
  })
})
