import { describe, expect, it } from 'vitest'
import { attachValuation, valuationHoldsHorizon } from './attachValuation'
import { PAUSED_SCENARIO_CHANGE, parseScenarioPriceText as sp, scenarioPriceForCalc } from './scenarioPrice'
import { toListCompany } from './companyList'
import type { Company } from './companies'

const pe = (horizonHold?: boolean) => ({
  name: 'PE',
  applicable: true,
  reason: 't',
  formula: 't',
  inputs: horizonHold === undefined ? { epsForward: 1 } : { epsForward: 1, horizonHold },
  values: [1, 2, 3] as number[] | null,
  sourceIds: [] as string[],
})

const valuation = (over: { status?: string; horizonHold?: boolean | 'omit'; extraMethods?: boolean } = {}) => ({
  key: 'us:T', market: 'us' as const, code: 'T', name: 'T', currency: 'USD', asOf: '2026-12-16',
  status: (over.status ?? 'insufficient') as 'insufficient' | 'conditional' | 'reviewed',
  price: { value: 10, date: '2026-12-16', currency: 'USD', source: 'q' },
  value: null,
  methods: [
    pe(over.horizonHold === 'omit' ? undefined : over.horizonHold ?? true),
    ...(over.extraMethods ? [{ name: 'PB', applicable: false, reason: '', formula: '', inputs: { horizonHold: true }, values: null, sourceIds: [] }] : []),
  ],
  quality: 'q', pricing: 'p', expectations: 'e', risk: 'r',
  assumptions: [] as string[], missing: ['x'],
  sources: [{ id: 'q', title: 'q', url: 'https://example.com', asOf: '2026-12-16' }],
  review: { mode: 'programmatic' as const, by: 't', note: 't' },
})

const company = (scenarios = true): Company => ({
  code: 'T', name: 'T', market: 'us', sector: '信息技术', batch: 't', rating: '观察', headline: 'h',
  metrics: [], thesis: [], risk: [], next: [], asOf: '2026-12-16',
  scenarios: scenarios ? [
    { name: '悲观', price: sp('$8'), change: '−20%', assumption: 'a', trigger: 't' },
    { name: '基准', price: sp('$10'), change: '+0%', assumption: 'a', trigger: 't' },
    { name: '乐观', price: sp('$12'), change: '+20%', assumption: 'a', trigger: 't' },
  ] : undefined,
})

describe('valuationHoldsHorizon', () => {
  it('仅 insufficient + PE.inputs.horizonHold===true', () => {
    expect(valuationHoldsHorizon(valuation())).toBe(true)
    expect(valuationHoldsHorizon(valuation({ status: 'conditional' }))).toBe(false)
    expect(valuationHoldsHorizon(valuation({ status: 'reviewed' }))).toBe(false)
    expect(valuationHoldsHorizon(valuation({ horizonHold: false }))).toBe(false)
    expect(valuationHoldsHorizon(valuation({ horizonHold: 'omit' }))).toBe(false)
    expect(valuationHoldsHorizon(undefined)).toBe(false)
    expect(valuationHoldsHorizon(null)).toBe(false)
  })
  it('只认 PE 主方法上的标记，不把其他方法的 horizonHold 当真', () => {
    const v = valuation({ horizonHold: 'omit', extraMethods: true })
    expect(v.methods.find(m => m.name === 'PB')?.inputs.horizonHold).toBe(true)
    expect(valuationHoldsHorizon(v)).toBe(false)
  })
})

describe('attachValuation', () => {
  it('触发时挂估值、情景 change 标暂停，原价与评级不变', () => {
    const c = company()
    const v = valuation()
    const out = attachValuation(c, v)
    expect(out).not.toBe(c)
    expect(c.scenarios![1].change).toBe('+0%')
    expect(out.valuation).toBe(v)
    expect(out.rating).toBe('观察')
    expect(out.scenarios!.map(s => s.change)).toEqual([PAUSED_SCENARIO_CHANGE, PAUSED_SCENARIO_CHANGE, PAUSED_SCENARIO_CHANGE])
    expect(out.scenarios!.map(s => s.price.value)).toEqual([8, 10, 12])
    expect(out.scenarios!.every(s => s.price.status === 'ok')).toBe(true)
  })

  it('已有暂停标记不重复分配新对象字段以外的副作用；计算入口剥价', () => {
    const c = company()
    c.scenarios = c.scenarios!.map(s => ({ ...s, change: PAUSED_SCENARIO_CHANGE }))
    const out = attachValuation(c, valuation())
    expect(out.scenarios!.every(s => s.change === PAUSED_SCENARIO_CHANGE)).toBe(true)
    expect(scenarioPriceForCalc(out.scenarios![1])).toMatchObject({ status: 'missing', value: null })
    expect(out.scenarios![1].price.status).toBe('ok')
  })

  it('无标记 / 无情景 / 无估值：不改 scenarios', () => {
    const c = company()
    expect(attachValuation(c, valuation({ horizonHold: false })).scenarios).toEqual(c.scenarios)
    expect(attachValuation(c, valuation({ status: 'conditional', horizonHold: true })).scenarios).toEqual(c.scenarios)
    expect(attachValuation(company(false), valuation()).scenarios).toBeUndefined()
    const bare = attachValuation(c, undefined)
    expect(bare.valuation).toBeUndefined()
    expect(bare.scenarios).toEqual(c.scenarios)
  })

  it('列表投影前挂载后，toListCompany 经 scenarioPriceForCalc 剥暂停价，导出底稿仍可读原公司价', () => {
    const attached = attachValuation(company(), valuation())
    const row = toListCompany(attached)
    expect(row.scenarios?.map(s => s.price.status)).toEqual(['missing', 'missing', 'missing'])
    expect(attached.scenarios!.map(s => s.price.value)).toEqual([8, 10, 12])
    expect(row.rating).toBe('观察')
    expect(row.valuation?.status).toBe('insufficient')
  })
})
