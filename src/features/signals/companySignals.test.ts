import { describe, expect, it } from 'vitest'
import { companySignals, ratingBucket } from './companySignals'
import { parseScenarioPriceText as sp } from '../../data/scenarioPrice'

const scen = (bear: string, base: string, bull = '200') => [{ name: '悲观', price: sp(bear) }, { name: '基准', price: sp(base) }, { name: '乐观', price: sp(bull) }]
const byId = (s: ReturnType<typeof companySignals>, id: string) => s.signals.find(x => x.id === id)!

describe('ratingBucket', () => {
  it('把各种评级用语归到五档', () => {
    expect(ratingBucket('逢低增持')).toBe('条件关注')
    expect(ratingBucket('首选')).toBe('优先关注')
    expect(ratingBucket('暂不考虑')).toBe('回避')
    expect(ratingBucket('未估值（数据不足）')).toBe('未估值')
    expect(ratingBucket('观察（事实已复核）')).toBe('观察')
  })
})

describe('companySignals', () => {
  it('情景按现价算基准涨幅；[MISSING] 与口径不符的价格不参与', () => {
    expect(byId(companySignals({ rating: '观察', price: 100, scenarios: scen('80 元', '120 元（估值初稿）'), today: '2026-10-20' }), 'scenario')).toMatchObject({ verdict: '基准 +20%', direction: 1 })
    expect(byId(companySignals({ rating: '观察', price: 100, scenarios: scen('[MISSING]（未认证）', '[MISSING]（未认证）'), today: '2026-10-20' }), 'scenario')).toMatchObject({ verdict: '情景价未认证', direction: null })
    expect(byId(companySignals({ rating: '观察', price: 100, scenarios: [{ name: '中性', price: sp('$5000') }], today: '2026-10-20' }), 'scenario').direction).toBeNull()
    expect(byId(companySignals({ rating: '观察', scenarios: scen('80', '120'), today: '2026-10-20' }), 'scenario').detail).toContain('缺少可交易的最新价')
  })

  it('林奇：关注度高/中/低给方向，「待定」（PE 缺失）不参与', () => {
    const lynch = (attention: string) => byId(companySignals({ rating: '观察', lynch: { type: '稳健型', attention }, today: '2026-10-20' }), 'lynch').direction
    expect(lynch('高')).toBe(1)
    expect(lynch('中')).toBe(0)
    expect(lynch('低')).toBe(-1)
    expect(lynch('待定')).toBeNull()
  })

  it('林奇缺失时按加载中 / 失败 / 未覆盖分别提示', () => {
    expect(byId(companySignals({ rating: '观察', lynchStatus: 'loading', today: '2026-10-20' }), 'lynch').detail).toBe('分类数据加载中')
    expect(byId(companySignals({ rating: '观察', lynchStatus: 'failed', today: '2026-10-20' }), 'lynch').detail).toBe('分类数据加载失败')
    expect(byId(companySignals({ rating: '观察', lynchStatus: 'ready', today: '2026-10-20' }), 'lynch').detail).toBe('该公司未覆盖林奇分类')
  })

  it('DCF：安全边际 ≥20% 偏积极、低于 −10% 偏谨慎；低可信度与不适用不参与', () => {
    const dcf = (mos: number, extra = {}) => byId(companySignals({ rating: '观察', dcf: { price: 100, mos, source: 'auto', currency: 'USD', current: 90, buyBelow: 95, ...extra }, today: '2026-10-20' }), 'dcf')
    expect(dcf(0.25)).toMatchObject({ direction: 1 })
    expect(dcf(0.25).detail).toContain('现价已低于买入参考价 95.00')
    expect(dcf(-0.15).direction).toBe(-1)
    expect(dcf(-0.05).direction).toBe(0)
    expect(dcf(0.25, { credibility: 'low' }).direction).toBeNull()
    expect(dcf(0.25, { credibility: 'low' }).detail).toContain('模型可信度低')
    expect(byId(companySignals({ rating: '观察', dcf: { price: null, mos: null, status: 'financial' }, today: '2026-10-20' }), 'dcf').verdict).toBe('金融企业不适用')
    expect(byId(companySignals({ rating: '观察', dcf: { price: null, mos: null, status: 'outlier' }, today: '2026-10-20' }), 'dcf')).toMatchObject({ verdict: '合理价异常，需人工核对', direction: null })
  })

  it('自动 DCF 偏离现价超过 2 倍（高低两侧）不参与，也不制造分歧；恰好 2 倍仍参与', () => {
    const run = (price: number, source: 'auto' | 'mine' = 'auto') => companySignals({
      rating: '优先关注', price: 100, today: '2026-10-20',
      dcf: { price, mos: price / 100 - 1, source, currency: 'USD', current: 100, currentFresh: true, credibility: 'high' },
    })
    expect(byId(run(46), 'dcf')).toMatchObject({ verdict: '偏离现价过大', direction: null })
    expect(byId(run(46), 'dcf').detail).toContain('合理价 USD 46.00，不参与判断：合理价只有现价的 0.46 倍')
    expect(run(46).conflicts).toEqual([])
    expect(byId(run(210), 'dcf')).toMatchObject({ verdict: '偏离现价过大', direction: null })
    expect(byId(run(50), 'dcf').direction).toBe(-1)
    expect(run(50).conflicts).toHaveLength(1)
    expect(byId(run(200), 'dcf').direction).toBe(1)
    expect(byId(run(46, 'mine'), 'dcf').direction).toBe(-1)
  })

  it('有方向的信号相反时列出分歧，并提示过期价格与到期复查', () => {
    const s = companySignals({
      rating: '优先关注', price: 100, priceStale: true, priceDate: '2026-09-01', scenarios: scen('70', '90'),
      dcf: { price: 130, mos: 0.3, source: 'mine', currency: 'CNY', current: 100, currentFresh: true }, decision: { action: 'buy', nextCheck: '2026-10-01', count: 2 }, today: '2026-10-20',
    })
    expect(s.conflicts[0]).toContain('研究评级、DCF偏积极，而三情景偏谨慎')
    expect(s.notes.join()).toContain('价格锚点 2026-09-01已过期')
    expect(s.notes.join()).toContain('检查日 2026-10-01 已到')
    expect(byId(s, 'decision')).toMatchObject({ verdict: '买入', direction: null })
  })

  it('买入后评级转为回避时提示复查；方向一致时说明没有分歧', () => {
    expect(companySignals({ rating: '回避', decision: { action: 'buy', nextCheck: '2027-01-01', count: 1 }, today: '2026-10-20' }).conflicts[0]).toContain('最新研究评级为回避')
    const calm = companySignals({ rating: '优先关注', price: 100, scenarios: scen('90', '130'), today: '2026-10-20' })
    expect(calm.conflicts).toEqual([])
    expect(calm.notes[0]).toContain('都偏积极')
  })
})
