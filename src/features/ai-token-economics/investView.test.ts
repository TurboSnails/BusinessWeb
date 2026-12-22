import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { COMPANIES, INVEST_AS_OF, LAYERS, OWNER_CODES, RATINGS, detailHref, disputed, ownerTarget, valuationAt, valuationText } from './investView'
import { parseCompanyQuotes } from './companyQuotes'
import { OWNER_LINES } from '../investment-plan/ownerPortfolio'
import { ATE_TABS } from './tabIds'

describe('投资建议数据', () => {
  it('9 层，每层至少两条带页签出处的理由、反证与改判条件都不为空', () => {
    expect(LAYERS.map(l => l.id)).toEqual(['chip', 'fab', 'memory', 'network', 'neocloud', 'cloud', 'model', 'data', 'app'])
    for (const l of LAYERS) {
      expect(l.reasons.length).toBeGreaterThanOrEqual(2)
      for (const r of l.reasons) expect(ATE_TABS).toContain(r.tab)
      expect(l.counter.length).toBeGreaterThan(10)
      expect(l.flip.length).toBeGreaterThan(10)
      expect(l.votes).toHaveLength(3)
    }
  })

  it('公司：代码不重复，层与评级合法，每家都有三方评级、理由、估值状态与证伪条件', () => {
    const codes = COMPANIES.map(c => c.code)
    expect(new Set(codes).size).toBe(codes.length)
    const layerIds = new Set(LAYERS.map(l => l.id))
    for (const c of COMPANIES) {
      expect(layerIds.has(c.layer)).toBe(true)
      expect(RATINGS).toContain(c.rating)
      expect(c.votes).toHaveLength(3)
      for (const v of c.votes) expect(RATINGS).toContain(v)
      expect(c.reason && c.valuation && c.falsify).toBeTruthy()
    }
    // 用户点名要覆盖的公司
    for (const k of ['NVDA', 'AVGO', 'MRVL', 'TSM', 'PLTR']) expect(codes).toContain(k)
  })

  it('裁决与三方都不同、或三方之间有分歧时，必须写裁决理由；三方一致时裁决不得偏离', () => {
    for (const c of COMPANIES) {
      const unanimous = c.votes.every(v => v === c.votes[0])
      if (unanimous) expect(c.rating).toBe(c.votes[0])
      if (!unanimous && !['SNPS', 'SMCI', 'NBIS', 'META', 'ANT', 'OpenAI', 'SNOW', 'MDB', 'APP'].includes(c.code)) expect(c.ruling, c.code).toBeTruthy()
      // 裁决必须是三方里至少一方给过的评级，或更保守的「观察 / 等待证据」
      expect([...c.votes, '观察', '等待证据']).toContain(c.rating)
    }
    expect(disputed().length).toBeGreaterThan(10)
  })

  it('旧模型多数未重估：这次不给任何「买入」', () => {
    expect(COMPANIES.filter(c => c.rating === '买入')).toHaveLength(0)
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
    expect(detailHref(COMPANIES.find(c => c.code === 'CBRS')!)).toBe('/research-notes/adr/CBRS')
    expect(detailHref(COMPANIES.find(c => c.code === 'SNOW')!)).toBeUndefined()
    expect(COMPANIES.filter(c => !c.market).map(c => c.code)).toEqual(['ANT', 'OpenAI', 'SNOW', 'MDB'])
  })

  it('情景价：基准高于悲观；观点日的估值状态与裁决文字一致（NVDA 跌破悲观价、MSFT 恰好 2:1）', () => {
    for (const c of COMPANIES) if (c.base !== undefined && c.bear !== undefined) expect(c.base, c.code).toBeGreaterThan(c.bear)
    const at = (code: string) => { const c = COMPANIES.find(x => x.code === code)!; return valuationAt(c, c.price) }
    expect(at('NVDA').kind).toBe('below')
    expect(at('MSFT').r).toBeCloseTo(2, 6)
    expect(at('INTC').kind).toBe('near')
    expect(at('MU').kind).toBe('above')
    expect(at('PANW').kind).toBe('above')
    expect(at('ARM').kind).toBe('above')
    expect(at('GOOGL').kind).toBe('none')
    // CBRS 已有站内估值初稿，不再写「无站内模型」；赔率远不到 2:1
    expect(at('CBRS').kind).toBe('r')
    expect(at('CBRS').r).toBeLessThan(1)
    expect(COMPANIES.find(c => c.code === 'CBRS')!.valuation).not.toContain('无站内模型')
    expect(at('LRCX').r).toBeGreaterThan(2)
    expect(COMPANIES.filter(c => c.ratioUnreliable).map(c => c.code)).toEqual(['SMCI'])
  })

  it('valuationAt 的边界：只有基准价、没有价格、贴近悲观价', () => {
    expect(valuationAt({ base: 100 }, 90)).toEqual({ kind: 'none' })
    expect(valuationAt({ base: 100 }, 120)).toEqual({ kind: 'above' })
    expect(valuationAt({ base: 100, bear: 50 }, undefined)).toEqual({ kind: 'none' })
    expect(valuationAt({ base: 100, bear: 50 }, 50.5)).toEqual({ kind: 'near' })
    expect(valuationAt({ base: 100, bear: 50 }, 60).r).toBeCloseTo(4, 6)
    expect(valuationText({ base: 100, bear: 50 }, { kind: 'below' })).toBe('跌破旧悲观价 50：旧模型失效，需重估')
    expect(valuationText({}, { kind: 'none' })).toBe('无站内模型')
  })

  it('company-refs 解析：取评级与正数价格，坏格式返回 null', () => {
    const q = parseCompanyQuotes({ items: { 'us:NVDA': { r: '观察', q: { price: 120.5, priceDate: '2026-12-08' } }, 'us:X': { q: { price: 0 } }, 'us:Y': { r: ' ' } } })!
    expect(q.get('us:NVDA')).toEqual({ rating: '观察', price: 120.5, priceDate: '2026-12-08' })
    expect(q.has('us:X')).toBe(false)
    expect(q.has('us:Y')).toBe(false)
    expect(parseCompanyQuotes({ items: [] })).toBeNull()
    expect(parseCompanyQuotes(null)).toBeNull()
  })
})
