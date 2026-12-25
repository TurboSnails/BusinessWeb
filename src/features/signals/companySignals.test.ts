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
  it('三情景：往上的空间至少是往下的两倍才算偏积极；没有悲观价或已跌破悲观价时只看往上', () => {
    const at = (bear: string, base: string) => byId(companySignals({ rating: '观察', price: 100, scenarios: scen(bear, base), today: '2026-12-24' }), 'scenario')
    expect(at('62 元', '138 元')).toMatchObject({ verdict: '基准 +38%', direction: 0 })
    expect(at('62 元', '138 元').detail).toContain('往上的空间只有往下的 1.0 倍，不到 2 倍，只算一般')
    expect(at('90 元', '120 元').direction).toBe(1)
    expect(at('90 元', '120 元').detail).not.toContain('只算一般')
    expect(at('110 元', '140 元').direction).toBe(1)
    expect(at('[MISSING]（未认证）', '120 元').direction).toBe(1)
    expect(at('50 元', '90 元').direction).toBe(-1)
  })

  it('情景按现价算基准涨幅；[MISSING] 与口径不符的价格不参与', () => {
    expect(byId(companySignals({ rating: '观察', price: 100, scenarios: scen('80 元', '120 元（估值初稿）'), today: '2026-10-20' }), 'scenario')).toMatchObject({ verdict: '基准 +20%', direction: 0 })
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
    expect(byId(companySignals({ rating: '观察', lynchStatus: 'ready', today: '2026-10-20' }), 'lynch').detail).toBe('这家还没有分类')
  })

  it('DCF：安全边际 ≥20% 偏积极、低于 −10% 偏谨慎；低可信度与不适用不参与', () => {
    const dcf = (mos: number, extra = {}) => byId(companySignals({ rating: '观察', dcf: { price: 100, mos, source: 'auto', currency: 'USD', current: 90, buyBelow: 95, ...extra }, today: '2026-10-20' }), 'dcf')
    expect(dcf(0.25)).toMatchObject({ direction: 1 })
    expect(dcf(0.25).detail).toContain('现价已低于买入参考价 95.00')
    expect(dcf(-0.15).direction).toBe(-1)
    expect(dcf(-0.05).direction).toBe(0)
    expect(dcf(0.25, { credibility: 'low' }).direction).toBeNull()
    expect(dcf(0.25, { credibility: 'low' }).detail).toContain('模型可信度低')
    expect(byId(companySignals({ rating: '观察', dcf: { price: null, mos: null, status: 'financial' }, today: '2026-10-20' }), 'dcf').verdict).toBe('这种算法不适合它')
    expect(byId(companySignals({ rating: '观察', dcf: { price: null, mos: null, status: 'outlier' }, today: '2026-10-20' }), 'dcf')).toMatchObject({ verdict: '算出来离谱，不用', direction: null })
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
    expect(s.conflicts[0]).toContain('「本站的看法」「按现金流算」看着不错，「按正常情况估」说要小心')
    expect(s.notes.join()).toContain('报价（2026-09-01）太旧了')
    expect(s.notes.join()).toContain('检查日 2026-10-01 到了')
    expect(byId(s, 'decision')).toMatchObject({ verdict: '买入', direction: null })
  })

  it('研究早于财报：结论与数字照常显示，不计入方向，也不制造分歧', () => {
    const why = '研究早于最近财报（财报日 2026-11-17 / 研究日 2026-09-30），更新前仅供参考'
    const input = { rating: '优先关注', price: 100, scenarios: scen('70', '80'), lynch: { type: '稳健型', attention: '高' }, today: '2026-12-22' }
    expect(companySignals(input).conflicts).toHaveLength(1)
    const s = companySignals({ ...input, outdated: { rating: why, scenario: why } })
    expect(byId(s, 'rating')).toMatchObject({ verdict: '优先关注', direction: null })
    expect(byId(s, 'scenario')).toMatchObject({ verdict: '基准 -20%', direction: null })
    expect(byId(s, 'scenario').detail).toContain('正常情况值 80')
    for (const id of ['rating', 'scenario']) expect(byId(s, id).detail).toContain(why)
    expect(s.conflicts).toEqual([])
    expect(s.notes.join()).toContain('能用的太少：只有「公司类型」这一项算数')
    // 只有情景过期（评级已由笔记更新）：评级照常计
    expect(byId(companySignals({ ...input, outdated: { scenario: why } }), 'rating').direction).toBe(1)
    // 没有可用情景价时不硬加原因
    expect(byId(companySignals({ rating: '观察', outdated: { scenario: why }, today: '2026-12-22' }), 'scenario').detail).toBe('没有能用的估价')
  })

  it('可参与信号少于两项时写「能用的太少」；两项起才说一致或中性', () => {
    const notes = (over: object) => companySignals({ rating: '未估值', today: '2026-12-22', ...over }).notes.join()
    expect(notes({})).toContain('能用的太少：没有一项算数')
    expect(notes({ rating: '优先关注' })).toContain('能用的太少：只有「本站的看法」这一项算数')
    expect(notes({ rating: '优先关注' })).not.toMatch(/都看着不错|没有互相打架/)
    const lynch = (attention: string) => ({ lynch: { type: '稳健型', attention } })
    expect(notes({ rating: '观察', ...lynch('中') })).toContain('都说一般')
    expect(notes({ rating: '观察', ...lynch('高') })).toContain('只有「公司类型」看着不错，其余算数的都说一般')
    expect(notes({ rating: '优先关注', ...lynch('高') })).toContain('都看着不错')
  })

  it('财报前的回避评级遇到买入决策：仍提示复查，并写明评级是财报前的', () => {
    const c = companySignals({ rating: '回避', outdated: { rating: 'x' }, decision: { action: 'buy', nextCheck: '2027-01-01', count: 1 }, today: '2026-12-22' }).conflicts
    expect(c[0]).toContain('财报前的看法是回避')
    expect(c[0]).not.toContain('最新')
  })

  it('买入后评级转为回避时提示复查；方向一致时说明没有分歧', () => {
    expect(companySignals({ rating: '回避', decision: { action: 'buy', nextCheck: '2027-01-01', count: 1 }, today: '2026-10-20' }).conflicts[0]).toContain('最新看法是回避')
    const calm = companySignals({ rating: '优先关注', price: 100, scenarios: scen('90', '130'), today: '2026-10-20' })
    expect(calm.conflicts).toEqual([])
    expect(calm.notes[0]).toContain('都看着不错')
  })
})
