import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { CALENDAR, COMPANIES, INVEST_AS_OF, LAYERS, OWNER_CODES, detailHref, ownerTarget, themeEventIndex } from './investView'
import { COMPANY_LINES } from './investCompanies'
import { ARCHIVED_COMPANIES } from './investArchive'
import { OWNER_LINES } from '../investment-plan/ownerPortfolio'
import { reviewedStudies } from '../../data/coverage202612/holdings'
import { midTermTheme } from '../../data/midTermThemes'
import { ATE_TABS } from './tabIds'

describe('投资建议数据', () => {
  it('9 层，每层至少两条带页签出处的理由，反证、改判条件、上次条件的核对都不为空', () => {
    expect(LAYERS.map(l => l.id)).toEqual(['chip', 'fab', 'memory', 'network', 'neocloud', 'cloud', 'model', 'data', 'app'])
    for (const l of LAYERS) {
      expect(l.reasons.length).toBeGreaterThanOrEqual(2)
      for (const r of l.reasons) expect(ATE_TABS).toContain(r.tab)
      for (const text of [l.what, l.why, l.counter, l.flip, l.checked]) expect(text.length, l.id).toBeGreaterThan(8)
      // 页面上只用「看好 / 一般 / 不看好」这一套说法
      expect(JSON.stringify([l.why, l.reasons, l.counter, l.flip, l.checked]), l.id).not.toMatch(/偏多|偏空|中性|同比|环比|RPO|ARR|资本开支/)
    }
  })

  it('写这份研究的 AI 和 Anthropic 有关系，这一层必须写明', () => {
    expect(LAYERS.find(l => l.id === 'model')!.heed).toContain('Claude 就是 Anthropic 做的')
  })

  it('公司：代码不重复、层合法，用户点名的公司都在', () => {
    const codes = COMPANIES.map(c => c.code)
    expect(new Set(codes).size).toBe(codes.length)
    expect(codes).toHaveLength(COMPANY_LINES.length + 1)
    const layerIds = new Set(LAYERS.map(l => l.id))
    for (const c of COMPANIES) {
      expect(layerIds.has(c.layer), c.code).toBe(true)
      expect(c.lead && c.down, c.code).toBeTruthy()
    }
    for (const k of ['NVDA', 'AVGO', 'MRVL', 'TSM', 'PLTR']) expect(codes).toContain(k)
  })

  it('公司的一句话和公司页同一句；对不上就跑 node scripts/build-ai-company-lines.mjs', () => {
    for (const c of COMPANY_LINES) {
      const study = reviewedStudies(c.market!).find(r => r.key === `${c.market}:${c.code}`)
      expect(study, c.code).toBeTruthy()
      expect(c.lead, c.code).toBe(study!.headline)
      expect(c.down, c.code).toBe(study!.check!.down)
    }
  })

  it('作者持有的标记读 ownerPortfolio，不另写一份', () => {
    for (const l of OWNER_LINES) expect(OWNER_CODES.has(l.code)).toBe(true)
    expect(ownerTarget('AVGO')).toBe(OWNER_LINES.find(l => l.code === 'AVGO')!.target)
    expect(ownerTarget('NVDA')).toBeUndefined()
    const held = COMPANIES.filter(c => OWNER_CODES.has(c.code)).map(c => c.code).sort()
    expect(held).toEqual(['AVGO', 'CBRS', 'GOOGL', 'MRVL', 'MSFT', 'TSM'])
    expect(ownerTarget('GOOGL')).toBe(OWNER_LINES.find(l => l.code === 'GOOG')!.target)
  })

  it('观点日与价格日', () => {
    expect(INVEST_AS_OF.date >= INVEST_AS_OF.priceDate).toBe(true)
    expect(INVEST_AS_OF.rampWeek <= INVEST_AS_OF.date).toBe(true)
  })

  it('个股链接只给公司库里真的有的公司（public/data/company-index.json），市场一致', () => {
    const index = JSON.parse(readFileSync('public/data/company-index.json', 'utf8')) as { items: Array<{ c: string; m: string }> }
    const have = new Set(index.items.map(x => `${x.m}:${x.c}`))
    for (const c of COMPANIES.filter(c => c.market)) expect(have.has(`${c.market}:${c.code}`), c.code).toBe(true)
    expect(detailHref(COMPANIES.find(c => c.code === 'NVDA')!)).toBe('/research-notes/us/NVDA')
    expect(detailHref(COMPANIES.find(c => c.code === 'TSM')!)).toBe('/research-notes/adr/TSM')
    expect(COMPANIES.filter(c => !c.market).map(c => c.code)).toEqual(['OpenAI'])
  })

  it('日历：后来补的只加在末尾；序号和 AI 主题题材页的时间表对得上', () => {
    const firstAdded = CALENDAR.findIndex(c => c.added)
    expect(CALENDAR.slice(firstAdded).every(c => c.added)).toBe(true)
    const { catalysts } = midTermTheme('ai')
    CALENDAR.forEach((c, i) => expect(catalysts[themeEventIndex(i)].what).toBe(c.what))
  })

  it('12-05 的旧评级和旧情景价只留档，八家都在，基准高于悲观', () => {
    expect(ARCHIVED_COMPANIES.map(c => c.code)).toEqual(['AVGO', 'TSM', 'ASML', 'LRCX', 'INTC', 'CRWV', 'MSFT', 'GOOGL'])
    for (const c of ARCHIVED_COMPANIES) if (c.base && c.bear) expect(c.base, c.code).toBeGreaterThan(c.bear)
  })
})
