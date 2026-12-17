import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { type CompanyResearch, researchForCompany } from './futureTrendsResearch'
import { TRENDS, companyIdentity, trendCoverage } from './futureTrends'
import { SECTOR_PICKS, US_PICKS } from './futureTrendsSectorPicks'
import { POOL, parseGap, parseGrowth } from './futureTrendsPool'
import { CORE } from './futureTrendsCore'

const companies = TRENDS.flatMap(t => t.chain.flatMap(l => [...l.cn, ...l.us]))

describe('十赛道研究池', () => {
  it('每条业务关联说明敞口与证据边界，来源链接仅使用 HTTPS', () => {
    for (const company of companies) {
      expect(['直接业务', '多元业务', '研发验证', '间接配套']).toContain(company.exposure)
      expect(company.evidence, company.name).not.toContain('本轮未逐家公司复核')
      expect(company.evidence.trim().length, company.name).toBeGreaterThan(10)
      expect(['report', 'reference', 'reviewed']).toContain(company.sourceKind)
      expect(company.sourceTitle, company.name).toBeTruthy()
      const url = new URL(company.sourceUrl)
      expect(url.protocol).toBe('https:')
      expect(url.username + url.password).toBe('')
      expect(company.sourceTitle).not.toMatch(/需定位公司官网|须按公司名/)
      expect(url.pathname.toLowerCase(), company.name).not.toMatch(/\/edgar\/browse|\/disclosure\/stock|equities-quote/)
      if (company.sourceKind === 'report') {
        expect(company.sourceTitle, company.name).toMatch(/20\d{2}/)
        if (url.hostname === 'www.sec.gov') {
          expect(url.pathname).toMatch(/^\/Archives\/edgar\/data\/\d+\/\d{18}\/[^/]+\.html?$/i)
          expect(company.sourceTitle).toMatch(/10-K|20-F|40-F/)
        } else {
          expect(url.href, company.name).toMatch(/^https:\/\/(?:static\.cninfo\.com\.cn\/finalpage\/\d{4}-\d{2}-\d{2}|www1\.hkexnews\.hk\/listedco\/listconews\/sehk\/\d{4}\/\d{4})\/\d+(?:_c)?\.pdf#page=[1-9]\d*$/i)
          expect(company.sourceTitle).toContain('第 ' + url.hash.slice(6) + ' 页')
        }
      }
    }
    for (const t of TRENDS) {
      expect(new Set(t.chain.map(l => l.link)).size).toBe(t.chain.length)
      for (const link of t.chain) {
        expect(link.verify, `${t.id}/${link.link}`).toBeTruthy()
        const rows = [...link.cn, ...link.us]
        expect(new Set(rows.map(companyIdentity)).size, `${t.id}/${link.link}`).toBe(rows.length)
      }
    }
  })

  it('同一发行人跨环节引用可定位的原件，并保留独立的资料名称', () => {
    const reports = companies.filter(c => c.sourceKind === 'report')
    expect(reports.length).toBeGreaterThanOrEqual(590)
    expect(companies.filter(c => c.sourceKind === 'reference' && c.sourceUrl.includes('www.cninfo.com.cn/new/disclosure/detail'))).toHaveLength(0)
    const jiangfeng = reports.find(c => c.code === '300666')
    expect(jiangfeng?.sourceUrl).toContain('/2026-09-30/1225591210.PDF#page=')
    expect(jiangfeng?.sourceTitle).toContain('更正')
    const amd = reports.find(c => c.code === 'AMD')
    expect(amd?.sourceUrl).toContain('/Archives/edgar/data/2488/')
    const hgtech = reports.filter(c => c.code === '000988')
    expect(new Set(hgtech.map(c => c.sourceUrl)).size).toBeGreaterThan(1)
    expect(reports.find(c => c.code.startsWith('9988.HK'))?.sourceUrl).toContain('hkexnews.hk/')
  })

  it('新增核查问题按业务环节编写，并保留本源量子两款产品的独立出处', () => {
    const checks = companies.filter(c => c.sourceKind !== 'reviewed')
    expect(new Set(checks.map(c => c.role)).size).toBe(checks.length)
    expect(new Set(checks.map(c => c.evidence)).size).toBe(checks.length)
    expect(trendCoverage().entries).toBeGreaterThanOrEqual(783)
    const quantum = companies.filter(c => c.name === '本源量子')
    expect(new Set(quantum.map(c => c.sourceUrl)).size).toBeGreaterThanOrEqual(2)
    expect(quantum.every(c => c.sourceKind === 'reviewed')).toBe(true)
    expect(quantum.map(c => c.evidence).join(' ')).toMatch(/悟空.*天机|天机.*悟空/)
  })

  it('每个环节的业务描述和对应来源都能在该公司的研究页找到', () => {
    const reports = new Map<string, CompanyResearch>()
    for (const trend of TRENDS) {
      for (const link of trend.chain) {
        for (const c of [...link.cn, ...link.us]) {
          const id = researchForCompany(c.name, c.code)?.id
          if (!id) throw new Error(`未找到公司研究页 ${c.name}`)
          const report: CompanyResearch = reports.get(id) ?? JSON.parse(readFileSync(
            `public/research/future-trends-2026-10-09/companies/${id}.json`, 'utf8',
          ))
          reports.set(id, report)
          const segment = `${trend.name} / ${link.link}：${c.role}（${c.exposure}）`
          expect(report.segments, id).toContain(segment)
          expect(report.sources.some(s => s.url === c.sourceUrl && s.title === c.sourceTitle
            && s.status.includes(c.evidence)), `${id} / ${link.link}`).toBe(true)
        }
      }
    }
    expect(reports.size).toBe(trendCoverage().companies)
  })

  it('纠正不同公司代码混淆，保留更名与分拆后的证券主体', () => {
    expect(companies.filter(c => c.name === '凯赛生物').every(c => c.code === '688065')).toBe(true)
    expect(companies.find(c => c.name === '中科飞测')?.code).toBe('688361')
    expect(companies.filter(c => c.name.includes('百济神州')).every(c => c.code.startsWith('ONC'))).toBe(true)
    expect(companies.some(c => c.name === '韦尔股份' || c.code.includes('BGNE'))).toBe(false)
    expect(companies.filter(c => c.name === 'Qnity Electronics').every(c => c.code === 'Q')).toBe(true)
    expect(companies.find(c => c.name === 'Versigent')?.code).toBe('VGNT')
  })

  it('去重公司计数区分发行人和不同业务关联', () => {
    const nvidia = companies.filter(c => c.code === 'NVDA')
    expect(nvidia.length).toBeGreaterThan(1)
    expect(new Set(nvidia.map(companyIdentity)).size).toBe(1)
    const privateCompanies = companies.filter(c => c.code === '上市状态待核')
    expect(new Set(privateCompanies.map(companyIdentity)).size).toBeGreaterThan(1)
    expect(trendCoverage().companies).toBeLessThan(trendCoverage().entries)
  })
})

describe('赛道综合排序数据', () => {
  it('每家公司都有价位记录，代码不重复', () => {
    for (const [id, s] of [...Object.entries(SECTOR_PICKS), ...Object.entries(US_PICKS).map(([k, v]) => [`us:${k}`, v] as const)]) {
      const codes = s.picks.map(p => p.code)
      expect(new Set(codes).size, id).toBe(codes.length)
      for (const p of s.picks) expect(s.levels.some(l => l.code === p.code), `${id}/${p.name}`).toBe(true)
    }
  })
})

describe('候选池', () => {
  it('跨赛道去重，分数在 0–100，可现在投资的都有模型买点', () => {
    expect(new Set(POOL.map(x => x.key)).size).toBe(POOL.length)
    for (const x of POOL) {
      expect(x.score).toBeGreaterThanOrEqual(0)
      expect(x.score).toBeLessThanOrEqual(100)
      if (x.status === '可现在投资') expect(x.level?.buy.startsWith('≤'), x.pick.name).toBe(true)
    }
  })
  it('解析增速与买点距离', () => {
    expect(parseGrowth('营收 +54% / 归母 −21%（2026H1）')).toEqual([54, -21])
    expect(parseGap('现价附近')).toBe(0)
    expect(parseGap('−21%')).toBe(-21)
    expect(parseGap('重估价约 66 元')).toBeNull()
  })
})

describe('核心 8', () => {
  it('8 家都在候选池中、不重复；估值未认证不升级买入，单一赛道最多 2 家', () => {
    expect(CORE).toHaveLength(8)
    expect(new Set(CORE.map(x => x.key)).size).toBe(8)
    for (const x of CORE) expect(x.item.status, x.key).toBe('估值待认证')
    const trends = CORE.reduce<Record<string, number>>((m, x) => ({ ...m, [x.research.primaryTrend]: (m[x.research.primaryTrend] ?? 0) + 1 }), {})
    for (const [c, n] of Object.entries(trends)) expect(n, c).toBeLessThanOrEqual(2)
  })
})

describe('候选池分桶', () => {
  it('入围且满足盈亏比≥0.75 和期望≥20% 的公司通过情景门槛', async () => {
    const { poolBucket } = await import('./futureTrendsPresentation')
    const { RESEARCH_INDEX } = await import('./futureTrendsResearch')
    const buy = RESEARCH_INDEX.filter(r => poolBucket(r) === 'buy')
    expect(buy.length).toBeGreaterThan(0)
    for (const r of buy) { expect(r.ratio!, r.key).toBeGreaterThanOrEqual(0.75); expect(r.expected!, r.key).toBeGreaterThanOrEqual(0.2) }
    const rich = RESEARCH_INDEX.filter(r => poolBucket(r) === 'rich')
    expect(rich.length).toBeGreaterThan(0)
    for (const r of rich) expect(r.ratio === null || r.ratio < 0.75 || (r.expected ?? 0) < 0.2, r.key).toBe(true)
  })
})
