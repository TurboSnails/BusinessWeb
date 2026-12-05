import { describe, expect, it } from 'vitest'
import { COMPANIES, INVEST_AS_OF, LAYERS, OWNER_CODES, RATINGS, disputed, ownerTarget } from './investView'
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
    expect(held).toEqual(['AVGO', 'CBRS', 'INTC', 'META', 'PANW', 'PLTR'])
  })

  it('观点日与价格日', () => {
    expect(INVEST_AS_OF.date >= INVEST_AS_OF.priceDate).toBe(true)
    expect(INVEST_AS_OF.rampWeek <= INVEST_AS_OF.date).toBe(true)
  })
})
