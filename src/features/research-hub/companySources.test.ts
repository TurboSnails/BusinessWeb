import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  classifySourceUrl,
  collectCompanySources,
  withCompanyFilings,
  coverageStats,
  identitiesMatch,
  parseStrictIdentity,
  type CatalogFile,
} from './companySources.ts'

it('仅追加监管原文，同一份年报保留首个页码定位', () => {
  const url = 'https://static.cninfo.com.cn/finalpage/2026-08-27/1225513179.PDF'
  const docs = [url + '#page=7', url, 'https://example.com/report'].map(u => ({ url: u, title: '年报', asOf: '2026-08-27' }))
  const view = withCompanyFilings({ asOf: null, updatedAt: null, items: [] }, docs)
  expect(view.items.map(i => i.url)).toEqual([url + '#page=7'])
})

const catalog = JSON.parse(
  readFileSync(new URL('../../data/futureTrends.catalog.json', import.meta.url), 'utf8'),
) as CatalogFile

const company = (o: Partial<CatalogFile['trends'][0]['chain'][0]['cn'][0]> & { code: string; sourceUrl: string }) => ({
  name: o.name ?? 'X',
  code: o.code,
  role: o.role ?? 'role',
  exposure: o.exposure ?? '直接业务',
  evidence: o.evidence ?? '已查阅所列资料',
  sourceKind: o.sourceKind ?? 'report',
  sourceUrl: o.sourceUrl,
  sourceTitle: o.sourceTitle ?? 'title',
})

const mini = (rows: ReturnType<typeof company>[]): CatalogFile => ({
  asOf: '2026-10-07',
  updatedAt: '2026-12-17',
  trends: [{ id: 't', name: 'T', chain: [{ link: 'L', cn: rows.filter(r => /^\d{6}$/.test(r.code) || r.code.includes('.HK')), us: rows.filter(r => !/^\d{6}$/.test(r.code) && !r.code.includes('.HK')) }] }],
})

describe('parseStrictIdentity / identitiesMatch', () => {
  it('accepts single-venue codes and normalizes HK digits', () => {
    expect(parseStrictIdentity('NVDA')).toEqual({ venue: 'us', key: 'NVDA' })
    expect(parseStrictIdentity('000988')).toEqual({ venue: 'cn', key: '000988' })
    expect(parseStrictIdentity('0700.HK')).toEqual({ venue: 'hk', key: '0700' })
    expect(parseStrictIdentity('00700')).toEqual({ venue: 'hk', key: '0700' })
    expect(parseStrictIdentity('700')).toEqual({ venue: 'hk', key: '0700' })
  })

  it('rejects compound, borrow-parent, and unknown-exchange codes', () => {
    expect(parseStrictIdentity('9988.HK / BABA')).toBeNull()
    expect(parseStrictIdentity('GOOGL（母公司；无独立股票）')).toBeNull()
    expect(parseStrictIdentity('上市状态待核')).toBeNull()
    expect(parseStrictIdentity('000660.KS')).toBeNull()
    expect(parseStrictIdentity('2454.TW')).toBeNull()
    expect(parseStrictIdentity('SU.PA')).toBeNull()
  })

  it('does not cross cn / hk / us (ndx/adr)', () => {
    expect(identitiesMatch('us', 'NVDA', 'NVDA')).toBe(true)
    expect(identitiesMatch('ndx', 'NVDA', 'NVDA')).toBe(true)
    expect(identitiesMatch('adr', 'AMD', 'AMD')).toBe(true)
    expect(identitiesMatch('cn', 'NVDA', 'NVDA')).toBe(false)
    expect(identitiesMatch('hk', '0700', '0700.HK')).toBe(true)
    expect(identitiesMatch('cn', '0700', '0700.HK')).toBe(false)
    expect(identitiesMatch('us', 'BABA', '9988.HK / BABA')).toBe(false)
    expect(identitiesMatch('hk', '9988', '9988.HK / BABA')).toBe(false)
    expect(identitiesMatch('hk', '9988', '9988.HK')).toBe(true)
  })
})

describe('classifySourceUrl', () => {
  it('keeps SEC / 巨潮 / 港交所 filings and blocks search/Notion', () => {
    expect(classifySourceUrl('https://www.sec.gov/Archives/edgar/data/2488/000000248826000018/amd-20251227.htm')).toBe('filing')
    expect(classifySourceUrl('https://static.cninfo.com.cn/finalpage/2026-08-27/1225513179.PDF#page=13')).toBe('filing')
    expect(classifySourceUrl('https://www1.hkexnews.hk/listedco/listconews/sehk/2026/0812/2026081200296.pdf')).toBe('filing')
    expect(classifySourceUrl('https://www.sec.gov/edgar/browse/?CIK=2488')).toBeNull()
    expect(classifySourceUrl('https://www.cninfo.com.cn/new/disclosure/detail?stockCode=000988')).toBeNull()
    expect(classifySourceUrl('https://www.notion.so/abc')).toBeNull()
    expect(classifySourceUrl('http://www.sec.gov/Archives/edgar/data/1/2/a.htm')).toBeNull()
  })

  it('classifies clear issuer product pages separately from filings', () => {
    expect(classifySourceUrl('https://english.sse.com.cn/markets/dataservice/xbrl/companyinfo/?stock_id=688361')).toBeNull()
    expect(classifySourceUrl('https://www.fda.gov/news-events/press-announcements/example')).toBe('regulator')
    expect(classifySourceUrl('https://example.com/issuer')).toBeNull()
    expect(classifySourceUrl('https://developer.nvidia.com/isaac')).toBe('issuer')
    expect(classifySourceUrl('https://www.micron.com/products/memory/hbm')).toBe('issuer')
  })
})

describe('collectCompanySources', () => {
  it('dedupes by URL stem and labels filing vs issuer', () => {
    const view = collectCompanySources(mini([
      company({
        code: 'NVDA',
        sourceKind: 'reviewed',
        sourceUrl: 'https://developer.nvidia.com/isaac',
        sourceTitle: 'Isaac',
      }),
      company({
        code: 'NVDA',
        sourceKind: 'reviewed',
        sourceUrl: 'https://developer.nvidia.com/isaac#x',
        sourceTitle: 'Isaac dup',
      }),
      company({
        code: 'AMD',
        sourceKind: 'report',
        sourceUrl: 'https://www.sec.gov/Archives/edgar/data/2488/000000248826000018/amd-20251227.htm',
        sourceTitle: 'AMD 10-K',
      }),
    ]), 'us', 'NVDA')
    expect(view.items).toHaveLength(1)
    expect(view.items[0].sourceClass).toBe('issuer')
    expect(view.items[0].originLabel).toContain('发行人')
    expect(collectCompanySources(mini([
      company({
        code: 'AMD',
        sourceKind: 'report',
        sourceUrl: 'https://www.sec.gov/Archives/edgar/data/2488/000000248826000018/amd-20251227.htm',
        sourceTitle: 'AMD 10-K',
      }),
    ]), 'us', 'AMD').items[0].originLabel).toContain('监管披露')
  })

  it('returns empty for unknown or cross-market codes', () => {
    expect(collectCompanySources(catalog, 'us', 'ZZZZNOPE').items).toHaveLength(0)
    expect(collectCompanySources(catalog, 'cn', 'NVDA').items).toHaveLength(0)
    expect(collectCompanySources(catalog, 'adr', 'BABA').items).toHaveLength(0)
  })
})

describe('real catalog samples + coverage', () => {
  it('NVDA / AMD / 沪深 / 香港样例', () => {
    const nvda = collectCompanySources(catalog, 'us', 'NVDA')
    expect(nvda.items.length).toBeGreaterThan(0)
    expect(nvda.items.every(i => i.sourceClass === 'issuer')).toBe(true)
    expect(nvda.items.every(i => i.url.startsWith('https://'))).toBe(true)

    const amd = collectCompanySources(catalog, 'us', 'AMD')
    expect(amd.items.some(i => i.sourceClass === 'filing' && i.url.includes('sec.gov'))).toBe(true)

    const cn = collectCompanySources(catalog, 'cn', '000988')
    expect(cn.items.some(i => i.url.includes('static.cninfo.com.cn'))).toBe(true)

    const jiangfeng = collectCompanySources(catalog, 'cn', '300666')
    expect(jiangfeng.items.some(i => i.url.includes('1225591210'))).toBe(true)

    const tencent = collectCompanySources(catalog, 'hk', '00700')
    expect(tencent.items.some(i => i.url.includes('hkexnews'))).toBe(true)

    const alibabaHk = collectCompanySources(catalog, 'hk', '9988')
    expect(alibabaHk.items.length).toBeGreaterThan(0)
    expect(alibabaHk.items.every(i => !i.code.includes('/'))).toBe(true)
  })

  it('reports strict-identity coverage counts', () => {
    const stats = coverageStats(catalog)
    expect(stats.entries).toBeGreaterThanOrEqual(783)
    expect(stats.strictIdentities).toBeGreaterThan(500)
    expect(stats.withSources).toBeGreaterThan(400)
    expect(stats.byVenue.cn.withSources).toBeGreaterThan(200)
    expect(stats.byVenue.us.withSources).toBeGreaterThan(100)
    expect(stats.byVenue.hk.withSources).toBeGreaterThan(10)
    expect(stats.samples['us:NVDA']).toBeGreaterThan(0)
    expect(stats.samples['us:AMD']).toBeGreaterThan(0)
    expect(stats.samples['cn:000988']).toBeGreaterThan(0)
    expect(stats.samples['hk:0700']).toBeGreaterThan(0)
    expect(stats.samples['adr:BABA']).toBe(0)
  })
})
