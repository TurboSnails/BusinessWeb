import { describe, expect, it } from 'vitest'
import { parseScenarioPriceText as sp } from '../../data/scenarioPrice'
import { reconcileValuations, type ValuationSourceInput } from './reconcile'
import { companyValuationSources, type ResearchValuationLike } from './sources'

const TODAY = '2026-12-17'
const src = (o: Partial<ValuationSourceInput> & Pick<ValuationSourceInput, 'kind' | 'base'>): ValuationSourceInput => ({ currency: 'CNY', asOf: '2026-12-16', ...o })
const scen = (b: string) => [{ name: '悲观', price: sp(`${Number(b) / 2} 元`) }, { name: '基准', price: sp(`${b} 元`) }, { name: '乐观', price: sp(`${Number(b) * 2} 元`) }]
const val = (kind: string | undefined, base: number, date: string | null = '2027-12-31'): ResearchValuationLike =>
  ({ currency: 'CNY', asOf: '2026-12-16', status: 'conditional', value: { low: base / 2, base, high: base * 2, kind, date, primaryMethod: 'PE' } })
const run = (list: ValuationSourceInput[], price = 10) => reconcileValuations(list, { price, currency: 'CNY', today: TODAY })

describe('未来情景价不与当下估值混合', () => {
  it('future 带期限列出，但不计权、无方向、不进离散度', () => {
    const rec = run([src({ kind: 'research-valuation', base: 30, timing: 'future', horizon: '2027-12-31' }), src({ kind: 'dcf-auto', base: 12 })])
    const f = rec.sources.find(s => s.kind === 'research-valuation')!
    expect(f.weight).toBe(0)
    expect(f.excluded).toContain('2027-12-31')
    expect(f.side).toBeUndefined()
    expect(rec.grade).toBe('single')
    expect(rec.straddle).toBe(false)
    expect(rec.dispersion).toBeNull()
    expect(rec.range).toEqual({ low: 12, high: 12 })
    expect(rec.summary).toContain('未来情景价')
    expect(rec.summary).toContain('2027-12-31')
  })
  it('只有 future 时没有可比估值，不给合成值', () => {
    const rec = run([src({ kind: 'research-valuation', base: 30, timing: 'future', horizon: '2027-12-31' })])
    expect(rec.grade).toBe('none')
    expect(rec.central).toBeNull()
    expect(rec.summary).toContain('未折现')
  })
  it('future 低于 / 高于现价也不制造 conflict', () => {
    const rec = run([src({ kind: 'research-valuation', base: 5, timing: 'future', horizon: '2027-12-31' }), src({ kind: 'dcf-auto', base: 20 }), src({ kind: 'dcf-record', base: 22 })])
    expect(rec.straddle).toBe(false)
    expect(rec.grade).not.toBe('conflict')
  })
  it('有 future 覆盖时，原研究三情景无独立现值依据：保守列示不计权，不论价格是否相同', () => {
    for (const price of [30, 30.1, 19, 19.2, 14]) {
      const rec = run([src({ kind: 'research-valuation', base: 30, timing: 'future', horizon: '2027-12-31' }), src({ kind: 'research-scenarios', base: price }), src({ kind: 'dcf-auto', base: 12 })])
      const s = rec.sources.find(x => x.kind === 'research-scenarios')!
      expect(s.weight).toBe(0)
      expect(s.excluded).toContain('期限待核')
      expect(s.excluded).not.toContain('副本')
      expect(rec.grade).toBe('single')
    }
  })
  it('独立专题笔记不按价格误杀：同价或不同价都照常计权', () => {
    for (const price of [30, 30.1, 19.2, 14]) {
      const rec = run([src({ kind: 'research-valuation', base: 30, timing: 'future', horizon: '2027-12-31' }), src({ kind: 'note-scenarios', base: price }), src({ kind: 'dcf-auto', base: 12 })], 15)
      expect(rec.sources.find(x => x.kind === 'note-scenarios')!.weight).toBeGreaterThan(0)
    }
  })
  it('没有 future 时，原研究三情景照常', () => {
    expect(run([src({ kind: 'research-scenarios', base: 14 })]).sources[0].weight).toBe(1)
  })
  it('future 行在摘要里用自己的币种，不套现价币种', () => {
    const rec = reconcileValuations([src({ kind: 'research-valuation', base: 30, timing: 'future', horizon: '2027-12-31', currency: 'HKD' }), src({ kind: 'dcf-auto', base: 12, currency: 'USD' }), src({ kind: 'dcf-record', base: 12.5, currency: 'USD' })], { price: 10, currency: 'USD', today: TODAY })
    expect(rec.summary).toContain('HKD 30')
    expect(rec.summary).not.toContain('USD 30')
  })
  it('正常现值（无 timing）行为不变', () => {
    const rec = run([src({ kind: 'research-valuation', base: 14 }), src({ kind: 'dcf-auto', base: 12 })])
    expect(rec.grade).toBe('consistent')
    expect(rec.summary).not.toContain('未来情景价')
  })
  it('空输入与非正数基准', () => {
    expect(run([]).grade).toBe('none')
    expect(run([src({ kind: 'research-valuation', base: 0, timing: 'future' })]).sources).toEqual([])
  })
})

describe('undated 只列出、不参与现值合成', () => {
  it('不计权、无方向、不进离散度，摘要说明期限未定义', () => {
    const rec = run([src({ kind: 'research-valuation', base: 14, timing: 'undated' }), src({ kind: 'dcf-auto', base: 12 })])
    const u = rec.sources.find(s => s.kind === 'research-valuation')!
    expect(u.weight).toBe(0)
    expect(u.excluded).toContain('期限未定义')
    expect(u.side).toBeUndefined()
    expect(rec.grade).toBe('single')
    expect(rec.dispersion).toBeNull()
    expect(rec.range).toEqual({ low: 12, high: 12 })
    expect(rec.summary).toContain('期限未定义')
    expect(rec.summary).not.toContain('未折现')
    expect(rec.summary).not.toContain('历史口径')
  })
  it('只有 undated 时没有可比估值', () => {
    const rec = run([src({ kind: 'research-valuation', base: 14, timing: 'undated' })])
    expect(rec.grade).toBe('none')
    expect(rec.central).toBeNull()
  })
  it('undated 低于/高于现价也不制造 conflict', () => {
    const rec = run([src({ kind: 'research-valuation', base: 5, timing: 'undated' }), src({ kind: 'dcf-auto', base: 20 }), src({ kind: 'dcf-record', base: 22 })])
    expect(rec.straddle).toBe(false)
    expect(rec.grade).not.toBe('conflict')
  })
  it('有 undated 覆盖时，原研究三情景保守列示不计权；独立笔记不误伤', () => {
    for (const price of [14, 19, 30]) {
      const withScen = run([src({ kind: 'research-valuation', base: 14, timing: 'undated' }), src({ kind: 'research-scenarios', base: price }), src({ kind: 'dcf-auto', base: 12 })])
      expect(withScen.sources.find(x => x.kind === 'research-scenarios')!.weight).toBe(0)
      expect(withScen.sources.find(x => x.kind === 'research-scenarios')!.excluded).toContain('期限待核')
      expect(withScen.grade).toBe('single')
      const withNote = run([src({ kind: 'research-valuation', base: 14, timing: 'undated' }), src({ kind: 'note-scenarios', base: price }), src({ kind: 'dcf-auto', base: 12 })], 15)
      expect(withNote.sources.find(x => x.kind === 'note-scenarios')!.weight).toBeGreaterThan(0)
    }
  })
})

describe('companyValuationSources 接入期限口径', () => {
  it('future 研究估值 + 同价原研究情景 + DCF：只剩 DCF 计权', () => {
    const sources = companyValuationSources({ valuation: val('future', 30), scenarios: scen('30'), scenariosAsOf: '2026-09-30', autoDcf: { status: 'ok', fair: 12, currency: 'CNY', credibility: 'medium', priceDate: '2026-12-16' } })
    const rec = run(sources)
    expect(sources[0]).toMatchObject({ timing: 'future', horizon: '2027-12-31' })
    expect(rec.sources.filter(s => s.weight > 0).map(s => s.kind)).toEqual(['dcf-auto'])
  })
  it('独立专题笔记情景（不同价）与 future 并存', () => {
    const rec = run(companyValuationSources({ valuation: val('future', 30), scenarios: scen('13'), scenariosKind: 'note-scenarios', autoDcf: { status: 'ok', fair: 12, currency: 'CNY', credibility: 'medium', priceDate: '2026-12-16' } }))
    expect(rec.sources.filter(s => s.weight > 0).map(s => s.kind).sort()).toEqual(['dcf-auto', 'note-scenarios'])
  })
  it('future 的期限与不计权原因只出现一次（来自 excluded），detail 只留方法', () => {
    const [f] = companyValuationSources({ valuation: val('future', 30) })
    expect(f.detail).toBe('方法 PE')
    const row = run([f]).sources[0]
    const text = [row.excluded, row.detail].filter(Boolean).join('；')
    expect(text.match(/2027-12-31/g)).toHaveLength(1)
    expect(text.match(/未折现/g)).toHaveLength(1)
    expect(text.match(/不计现值权重/g)).toHaveLength(1)
  })
  it('原研究三情景的说明简短，无内部措辞', () => {
    const s = run([src({ kind: 'research-valuation', base: 30, timing: 'future', horizon: '2027-12-31' }), src({ kind: 'research-scenarios', base: 19 })]).sources.find(x => x.kind === 'research-scenarios')!
    expect(s.excluded).toBe('期限待核，暂不计权')
  })
  it('undated 与缺省 kind：缺 kind 不视为 undated；期限说明只在 excluded', () => {
    const u = companyValuationSources({ valuation: val('undated', 14, null) })
    expect(u[0].timing).toBe('undated')
    expect(u[0].detail).toBe('方法 PE')
    const row = run([u[0]]).sources[0]
    expect(row.excluded).toContain('期限未定义')
    expect(companyValuationSources({ valuation: val(undefined, 14, null) })[0].timing).toBeUndefined()
    expect(companyValuationSources({})).toEqual([])
  })
})

// 代表性夹具：取自 public/data/company-valuations 的真实记录（2026-12-16 收盘口径）。不读动态正式库、不断言条数，
// 数据换期后本测试不受影响；全库 kind 分布由报告里的一次性复算说明。
const SAMPLES: { code: string; currency: string; price: number; value: NonNullable<ResearchValuationLike['value']> }[] = [
  { code: '000831 中国稀土', currency: 'CNY', price: 43.25, value: { low: 2.26, base: 5.28, high: 10.37, kind: 'future', date: '2027-12-31', primaryMethod: 'PE' } },
  { code: '00148 建滔集团', currency: 'HKD', price: 36.26, value: { low: 24.06, base: 49.92, high: 84.7, kind: 'future', date: '2027-12-31', primaryMethod: 'PE' } },
  { code: 'OKTA', currency: 'USD', price: 209.54, value: { low: 69.65, base: 122.4, high: 181.5, kind: 'future', date: '2027-12-31', primaryMethod: 'PE' } },
]
describe('真实公司样本', () => {
  it.each(SAMPLES)('$code：future 带期限列出、零权重、无合成值，且不因低于现价制造方向', ({ currency, price, value }) => {
    const v: ResearchValuationLike = { currency, asOf: '2026-12-16', status: 'conditional', value }
    const rec = reconcileValuations(companyValuationSources({ valuation: v }), { price, currency, today: TODAY })
    expect(rec.sources).toHaveLength(1)
    expect(rec.sources[0]).toMatchObject({ weight: 0, timing: 'future', horizon: '2027-12-31' })
    expect(rec.sources[0].side).toBeUndefined()
    expect(rec.straddle).toBe(false)
    expect(rec.grade).toBe('none')
    expect(rec.central).toBeNull()
  })
  it('同一真实样本再叠加自动 DCF：只有 DCF 计权，摘要里的未来价用自己的币种', () => {
    const [{ currency, price, value }] = [SAMPLES[1]]
    const v: ResearchValuationLike = { currency, asOf: '2026-12-16', status: 'conditional', value }
    const rec = reconcileValuations(companyValuationSources({ valuation: v, autoDcf: { status: 'ok', fair: 40, currency, credibility: 'medium', priceDate: '2026-12-16' } }), { price, currency, today: TODAY })
    expect(rec.sources.filter(s => s.weight > 0).map(s => s.kind)).toEqual(['dcf-auto'])
    expect(rec.grade).toBe('single')
    expect(rec.summary).toContain('HKD 49.92')
  })
  it('undated 真实形态（期限空）零权重、无方向', () => {
    const v: ResearchValuationLike = { currency: 'CNY', asOf: '2026-12-16', status: 'conditional', value: { low: 22.53, base: 30.04, high: 37.55, kind: 'undated', date: null, primaryMethod: 'PE' } }
    const rec = reconcileValuations(companyValuationSources({ valuation: v }), { price: 19.7, currency: 'CNY', today: TODAY })
    expect(rec.sources[0]).toMatchObject({ weight: 0, timing: 'undated' })
    expect(rec.sources[0].side).toBeUndefined()
    expect(rec.grade).toBe('none')
    expect(rec.central).toBeNull()
  })
})
