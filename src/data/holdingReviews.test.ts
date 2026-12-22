import { existsSync, readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Company, Market } from './companies'
import { buildResolvedCompanies } from './companyShardBuild'
import { applyHoldingReview, holdingStudies } from './coverage202612/holdings'
import { priceStudy } from './coverage202612/model'
import { studyValuation } from './coverage202612/valuation'

const readJson = async (file: string) => JSON.parse(readFileSync(`public/data/${file}`, 'utf8'))
const markets: Market[] = ['us', 'ndx', 'adr']
const studies = markets.flatMap(holdingStudies)
const pages = new Map<string, Company>()
const metric = (c: Company, label: string) => c.metrics.find(([k]) => k === label)?.[1] ?? ''

beforeAll(async () => {
  for (const market of markets) {
    for (const c of (await buildResolvedCompanies(market, readJson)).values()) pages.set(`${market}:${c.code}`, c)
  }
}, 60_000)

describe('持仓公司按最新财报复核', () => {
  it('八家公司换成新情景（谷歌两类股各一页），公司页显示的结论、情景和报告来自本次复核', () => {
    expect(studies.map(s => s.key).sort()).toEqual(['adr:CBRS', 'adr:TSM', 'ndx:RKLB', 'us:AVGO', 'us:AXP', 'us:GOOG', 'us:GOOGL', 'us:MRVL', 'us:MSFT'])
    for (const study of studies) {
      const c = pages.get(study.key)!
      expect(c.headline, study.key).toBe(study.headline)
      expect(c.auto, study.key).toBe(false)
      expect(c.scenarios?.map(s => s.price.value), study.key).toEqual([...priceStudy(study).values])
      expect(c.researchReport, study.key).toBe(`${study.report}#${study.key.replace(':', '-')}`)
      // 行情刷新按价格机械复算，不能退回「旧情景未重估」
      expect(c.ratioNote, study.key).toMatch(/^估值初稿（未认证）/)
      expect(metric(c, '估值方法'), study.key).toContain('没有折现')
      // 指标名若撞上行情刷新的敏感词，会被改成「上轮…（原研究口径）」
      for (const [label] of study.metrics) expect(metric(c, label), `${study.key} ${label}`).not.toBe('')
    }
  })

  it('口径说明写出可识别的研究日；情景没重做的 NTRA 不写新研究日', () => {
    for (const study of studies) {
      expect(pages.get(study.key)!.asOf, study.key).toMatch(new RegExp(`${study.reviewedAt} (?:首次研究|复核)`))
    }
    expect(pages.get('us:NTRA')!.asOf).not.toMatch(/2026-12-22 ?(?:首次研究|复核)|研究 ?2026-12-22/)
  })

  it('原结论和原情景都留档，重复套用不会改写存档', () => {
    for (const study of studies) {
      const c = pages.get(study.key)!
      if (study.key === 'adr:CBRS') continue // 首次建档
      expect(metric(c, '上轮结论存档'), study.key).toBeTruthy()
      expect(metric(c, '上轮结论存档'), study.key).not.toBe(study.headline)
      expect(metric(c, '上轮情景假设存档'), study.key).toMatch(/悲观.+基准.+乐观/)
      expect(applyHoldingReview(c), study.key).toBe(c)
    }
  })

  it('旧研究的指标与正文逐项留档并写明期别，今天的报价不混进存档', () => {
    const kept: Record<string, [string, string][]> = {
      'us:MSFT': [['一手现金流证据', '$19.639bn'], ['更早结论', '营收 +17.7%'], ['估值', '28.3×'], ['增长', '900.1 亿美元'], ['风险与证伪', '66%']],
      'us:AVGO': [['估值', '45.4×'], ['最新季', '+85.5%'], ['质量与杠杆', '47.0%'], ['增长', '3 倍']],
      'us:AXP': [['净核销率', '10.4%'], ['收入 / 费用同比', '+12%'], ['口径', '准备金释放']],
      'us:GOOG': [['一手事实与口径', '$98.0bn'], ['更早结论', '16.9×'], ['TTM 营收', '$445.87bn']],
      'us:GOOGL': [['一手事实与口径', '$98.0bn'], ['更早结论', '17.1×'], ['TTM 营收', '$445.87bn']],
      'us:MRVL': [['最新季', '$2.74bn'], ['TTM 营收', '$9.45bn'], ['增长', '+22%']],
      'ndx:RKLB': [['增长', '23.6 亿'], ['质量', '36.1%'], ['简介', '4,926 万']],
      'adr:TSM': [['原件财务核读', 'NT$1,270.38bn'], ['待补证据', 'ROIC'], ['证券单位', '1 ADS = 5 股']],
    }
    for (const [key, rows] of Object.entries(kept)) {
      const archive = pages.get(key)!.metrics.filter(([label]) => label.startsWith('上轮存档·'))
      for (const [label, value] of rows) {
        expect(archive.some(([k, v]) => k.startsWith(`上轮存档·${label}`) && v.includes(value)), `${key} ${label} ${value}`).toBe(true)
      }
      for (const [k, v] of archive) {
        expect(`${k}${v}`, `${key} ${k} 要写明期别`).toMatch(/\d{4}-\d{2}-\d{2}/)
        expect(v, `${key} ${k}`).not.toContain('供应商最后报价')
      }
      expect(new Set(archive.map(([k]) => k)).size, key).toBe(archive.length)
    }
    expect(pages.get('adr:TSM')!.previousReport).toBe('research/adr-2026-10-07/TSM.html')
  })

  it('上轮评级留档；评级变了的写出原因', () => {
    for (const study of studies) {
      if (study.key === 'adr:CBRS') continue
      const c = pages.get(study.key)!
      const old = metric(c, '上轮评级存档')
      expect(old, study.key).toBeTruthy()
      if (old !== c.rating) expect(metric(c, '与原研究的差异'), study.key).toMatch(/评级由「.+」(下调|上调|改)为「.+」：/)
    }
    expect(metric(pages.get('us:AVGO')!, '上轮评级存档')).toContain('条件关注')
  })

  it('CBRS 的倍数按 GAAP 对 GAAP 计算，三倍目标落在基准与乐观之间', () => {
    const { cases } = studies.find(s => s.key === 'adr:CBRS')!.model
    const gaap2026 = 5.843 + 3.2 * (5.843 / 6.3) // 前三季实际 + 四季度核心指引中值按前三季比例折算
    const revenue = cases.map(c => Number(c.assumption.match(/收入 (\d+) 亿/)![1]))
    expect(revenue.map(v => (v / gaap2026).toFixed(1))).toEqual(['1.7', '2.6', '3.3'])
    expect(cases[1].assumption).toContain('2.6 倍')
    expect(cases[2].assumption).toContain('3.3 倍')
    expect(cases[2].assumption).not.toContain('基本兑现')
  })

  it('每家至少两份一手来源，日期不晚于复核日，报告里有对应段落', () => {
    const report = readFileSync('public/research/holdings-refresh-2026-12-22/index.html', 'utf8')
    for (const study of studies) {
      expect(study.sources.length, study.key).toBeGreaterThanOrEqual(2)
      expect(study.sources.every(s => s.locator && s.asOf <= study.reviewedAt), study.key).toBe(true)
      expect(new Set(study.sources.map(s => s.url)).size, study.key).toBe(study.sources.length)
      expect(report).toContain(`id="${study.key.replace(':', '-')}"`)
    }
    expect(report).toContain('id="us-NTRA"')
  })

  it('估值记录与公司页情景一致，报价变化只改价差', () => {
    for (const study of studies) {
      const c = pages.get(study.key)!
      const at = (price: number) => studyValuation({ ...c, marketRefresh: { ...c.marketRefresh!, price, priceDate: '2026-12-21' } }, study, '2026-12-21')!
      const [low, base, high] = priceStudy(study).values
      expect(at(10).value, study.key).toMatchObject({ low, base, high, date: '2027-12-31' })
      expect(at(10).value, study.key).toEqual(at(1000).value)
    }
  })

  it('GOOGL 与 GOOG 共用正文和情景，价差各用自己的报价，并写明投票权不同', () => {
    const [a, c] = ['us:GOOGL', 'us:GOOG'].map(key => pages.get(key)!)
    const [sa, sc] = ['us:GOOGL', 'us:GOOG'].map(key => studies.find(s => s.key === key)!)
    // 引用同一份，不是复制的正文
    for (const field of ['model', 'thesis', 'risk', 'segments', 'sources'] as const) expect(sa[field]).toBe(sc[field])
    expect(a.scenarios?.map(s => s.price)).toEqual(c.scenarios?.map(s => s.price))
    expect(a.headline).toBe(c.headline)
    expect(metric(a, '股份类别')).toContain('与 GOOG 同一家公司，情景共用，投票权不同')
    expect(a.profile).toContain('每股一票的 A 类股')
    expect(a.profile).not.toContain('C 类股')
    expect(a.marketRefresh?.priceRef?.key).toBe('us:GOOGL')
    for (const page of [a, c]) {
      const base = page.scenarios![1]
      expect(Number.parseFloat(base.change)).toBeCloseTo((base.price.value! / page.marketRefresh!.price - 1) * 100, 1)
    }
  })

  it('NTRA 情景不变，只更正数字', () => {
    const c = pages.get('us:NTRA')!
    expect(c.scenarios).toHaveLength(3)
    expect(metric(c, '2026Q3')).toContain('64.7%')
    expect(metric(c, '现金与债务')).toContain('0.80 亿')
    expect(existsSync('public/' + c.researchReport!.split('#')[0])).toBe(true)
  })
})
