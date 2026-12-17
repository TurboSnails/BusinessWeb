import { describe, expect, it } from 'vitest'
import type { CompanyValuation } from '../../features/company-valuation/model'
import { parseScenarioPriceText as sp } from '../../data/scenarioPrice'
import {
  formatPremiumVsBase,
  isPausedScenarioChange,
  parseScenarioPrice,
  pickScenarioTriple,
  premiumToBase,
  priceLabelAlign,
  resolveHeaderScenarioBundle,
  resolvePageScenarios,
  scenarioExtent,
  scenariosForCalc,
} from './scenarioPrices'

describe('parseScenarioPrice', () => {
  it('accepts a single currency-prefixed number', () => {
    expect(parseScenarioPrice('$215')).toEqual({ kind: 'point', value: 215, display: '$215' })
    expect(parseScenarioPrice('HK$380')).toEqual({ kind: 'point', value: 380, display: 'HK$380' })
    expect(parseScenarioPrice('11.5 元')).toEqual({ kind: 'point', value: 11.5, display: '11.5 元' })
  })

  it('does not invent a midpoint from date-like parentheses', () => {
    const raw = 'HK$420.6（10-07）'
    expect(parseScenarioPrice(raw)).toEqual({ kind: 'none', display: raw })
  })

  it('does not average dual-listing quotes', () => {
    const raw = 'A 111.99 元 / H HK$60.9'
    expect(parseScenarioPrice(raw)).toEqual({ kind: 'none', display: raw })
  })

  it('keeps explicit ranges as ranges, never midpoint', () => {
    expect(parseScenarioPrice('25–30')).toEqual({
      kind: 'range',
      low: 25,
      high: 30,
      display: '25–30',
    })
    expect(parseScenarioPrice('25-30')).toEqual({
      kind: 'range',
      low: 25,
      high: 30,
      display: '25-30',
    })
    expect(parseScenarioPrice('25~30')).toEqual({
      kind: 'range',
      low: 25,
      high: 30,
      display: '25~30',
    })
    expect(parseScenarioPrice('25 至 30')).toEqual({
      kind: 'range',
      low: 25,
      high: 30,
      display: '25 至 30',
    })
    // 绝不产出 27.5 这类页面上没有的数字
    expect(parseScenarioPrice('25–30')).not.toMatchObject({ kind: 'point', value: 27.5 })
  })

  it('rejects MISSING / empty', () => {
    expect(parseScenarioPrice('MISSING')).toEqual({ kind: 'none', display: 'MISSING' })
    expect(parseScenarioPrice('')).toEqual({ kind: 'none', display: '未取得' })
  })
})

describe('pickScenarioTriple / premium', () => {
  it('maps bear/base/bull and computes premium only for base points', () => {
    const t = pickScenarioTriple([
      { name: '悲观', price: sp('$180') },
      { name: '基准', price: sp('$215') },
      { name: '乐观', price: sp('$260') },
    ])
    expect(t.base?.parsed).toEqual({ kind: 'point', value: 215, display: '$215' })
    expect(premiumToBase(232.5, 215)).toBeCloseTo(8.139, 2)
    expect(formatPremiumVsBase(8.1)).toBe('现价高于基准情景价 8.1%')
    expect(formatPremiumVsBase(-31)).toBe('现价低于基准情景价 31.0%')
  })

  it('scenarioExtent exposes range bounds for the bar', () => {
    expect(scenarioExtent({ kind: 'range', low: 25, high: 30, display: '25–30' })).toEqual({
      low: 25,
      high: 30,
    })
    expect(scenarioExtent({ kind: 'none', display: 'x' })).toBeUndefined()
  })
})

describe('priceLabelAlign', () => {
  it('maps edge bands to start/end', () => {
    expect(priceLabelAlign(0)).toBe('start')
    expect(priceLabelAlign(14.9)).toBe('start')
    expect(priceLabelAlign(15)).toBe('center')
    expect(priceLabelAlign(50)).toBe('center')
    expect(priceLabelAlign(85)).toBe('center')
    expect(priceLabelAlign(85.1)).toBe('end')
    expect(priceLabelAlign(100)).toBe('end')
  })
})

describe('resolveHeaderScenarioBundle', () => {
  const research = [
    { name: '悲观', price: sp('$215') },
    { name: '基准', price: sp('$317') },
    { name: '乐观', price: sp('$400') },
  ]
  const valuation = {
    key: 'us:AAPL',
    market: 'us',
    code: 'AAPL',
    name: '苹果',
    currency: 'USD',
    asOf: '2026-09-21',
    status: 'conditional',
    price: { value: 342.56, date: '2026-11-20', currency: 'USD', source: 's1' },
    value: { low: 280, base: 348.9, high: 420, kind: 'undated', date: null, primaryMethod: 'PE' },
    methods: [
      {
        name: 'PE', applicable: true, reason: 'x', formula: '',
        inputs: { epsForward: 10.57273, epsTrailingTwelveMonths: 8.98 },
        values: [280, 348.9, 420], sourceIds: [],
      },
    ],
    quality: 'q',
    pricing: 'p',
    expectations: 'e',
    risk: 'r',
    assumptions: [],
    missing: [],
    sources: [],
    review: { mode: 'programmatic', by: 'x', note: 'n' },
  } as unknown as CompanyValuation

  it('valuation path: premium and bar share baseValue 348.9', () => {
    const b = resolveHeaderScenarioBundle({
      valuation,
      price: 342.56,
      currency: 'USD',
      scenarios: research,
      marketRefresh: {
        price: 342.56,
        priceDate: '2026-11-20',
        currency: 'USD',
        checkedAt: '2026-11-21',
        source: 't',
        originalAsOf: '2026-09-18',
        tradability: 'no-known-restriction',
      },
    })
    expect(b.source).toBe('valuation')
    expect(b.baseValue).toBe(348.9)
    expect(b.triple.base?.parsed).toMatchObject({ kind: 'point', value: 348.9 })
    expect(b.premiumLabel).toBe('现价低于基准情景价 1.8%')
    expect(b.title).toContain('综合估值')
  })

  it('research fallback when no valuation: shared base 317', () => {
    const b = resolveHeaderScenarioBundle({
      price: 342.56,
      scenarios: research,
      researchAsOf: '2026-09-18',
    })
    expect(b.source).toBe('research')
    expect(b.baseValue).toBe(317)
    expect(b.triple.base?.parsed).toMatchObject({ kind: 'point', value: 317 })
    expect(b.premiumLabel).toBe(formatPremiumVsBase(premiumToBase(342.56, 317)))
    expect(b.title).toContain('原研究情景')
  })

  it('unreliable valuation: no premium, no research fallback, keeps valuation triple', () => {
    const unreliable = {
      ...valuation,
      price: { value: 125.53, date: '2026-11-20', currency: 'USD', source: 's1' },
      value: { low: 332.11, base: 464.95, high: 531.37, kind: 'undated', date: null, primaryMethod: 'PE' },
      methods: [
        {
          name: 'PE', applicable: true, reason: 'x', formula: '',
          inputs: { epsForward: 16.60528, epsTrailingTwelveMonths: 9.31 },
          values: [332.11, 464.95, 531.37], sourceIds: [],
        },
      ],
    } as unknown as CompanyValuation
    const b = resolveHeaderScenarioBundle({
      valuation: unreliable,
      price: 125.53,
      currency: 'USD',
      scenarios: research,
    })
    expect(b.source).toBe('valuation-unreliable')
    expect(b.title).toBe('情景价位 · 综合估值待核')
    expect(b.premiumLabel).toBe('')
    expect(b.baseValue).toBeUndefined()
    expect(b.triple.base?.parsed).toMatchObject({ kind: 'point', value: 464.95 })
    expect(b.unreliableReasons?.some(r => r.code === 'gap')).toBe(true)
  })

  it('paused research scenarios: header does not use archive numbers for premium', () => {
    const paused = [
      { name: '悲观', price: sp('$1018'), change: '原模型未认证／已暂停，待重估' },
      { name: '基准', price: sp('$2311'), change: '原模型未认证／已暂停，待重估' },
      { name: '乐观', price: sp('$3277'), change: '原模型未认证／已暂停，待重估' },
    ]
    const b = resolveHeaderScenarioBundle({ price: 92.01, scenarios: paused, researchAsOf: '2026-09-18' })
    expect(b.source).toBe('none')
    expect(b.baseValue).toBeUndefined()
    expect(b.triple).toEqual({})
  })

  it('paused research does not replace usable valuation triple', () => {
    const paused = [
      { name: '悲观', price: sp('$15'), change: '原模型未认证／已暂停，待重估' },
      { name: '基准', price: sp('$57'), change: '原模型未认证／已暂停，待重估' },
      { name: '乐观', price: sp('$70'), change: '原模型未认证／已暂停，待重估' },
    ]
    const b = resolveHeaderScenarioBundle({
      valuation,
      price: 342.56,
      currency: 'USD',
      scenarios: paused,
      marketRefresh: {
        price: 342.56,
        priceDate: '2026-11-20',
        currency: 'USD',
        checkedAt: '2026-11-21',
        source: 't',
        originalAsOf: '2026-09-18',
        tradability: 'no-known-restriction',
      },
    })
    expect(b.source).toBe('valuation')
    expect(b.baseValue).toBe(348.9)
    expect(b.triple.base?.parsed).toMatchObject({ kind: 'point', value: 348.9 })
  })
})

describe('paused programmatic scenarios (calc vs archive)', () => {
  const pausedChange = '原模型未认证／已暂停，待重估'
  const sndk = [
    { name: '悲观', price: sp('$1018'), change: pausedChange },
    { name: '基准', price: sp('$2311'), change: pausedChange },
    { name: '乐观', price: sp('$3277'), change: pausedChange },
  ]
  const live = [
    { name: '悲观', price: sp('$180'), change: '+5.0%（旧情景／新报价）' },
    { name: '基准', price: sp('$215'), change: '+10.0%（旧情景／新报价）' },
    { name: '乐观', price: sp('$260'), change: '+20.0%（旧情景／新报价）' },
  ]

  it('detects pause marker without blanket-matching ordinary pct change', () => {
    expect(isPausedScenarioChange(pausedChange)).toBe(true)
    expect(isPausedScenarioChange('+2411.7%（旧情景／新报价）')).toBe(false)
    expect(isPausedScenarioChange(undefined)).toBe(false)
    expect(isPausedScenarioChange('待重估事项已核实，按新假设计算')).toBe(false)
  })

  it('scenariosForCalc blanks paused ok prices; live scenarios stay numeric', () => {
    const calc = scenariosForCalc(sndk)!
    expect(calc.map(s => s.price.status)).toEqual(['missing', 'missing', 'missing'])
    expect(calc[1].price.note).toContain('已暂停')
    expect(sndk[1].price.status).toBe('ok') // 原件不动，三情景表仍可展示存档
    expect(scenariosForCalc(live)?.[1].price).toMatchObject({ status: 'ok', value: 215 })
  })

  it('有效专题笔记与暂停存档恰好同价时仍采用笔记', () => {
    const result = resolvePageScenarios({
      research: sndk,
      note: {
        market: 'us', code: 'SNDK', rating: '观察', scenarios: [1018, 2311, 3277], currency: 'USD',
        bar: null, barText: null, barValue: null, method: null, reason: null, scope: null,
        note: '', noteTitle: null, noteDate: '2026-12-17', sources: [],
      },
    })
    expect(result.source).toBe('note')
    expect(result.researchMatches).toBe(false)
    expect(pickScenarioTriple(result.scenarios).base?.parsed).toMatchObject({ kind: 'point', value: 2311 })
  })

  it('resolvePageScenarios feeds signals/K-line without paused numbers', () => {
    const page = resolvePageScenarios({ research: sndk, researchAsOf: '2026-09-18' })
    expect(page.source).toBe('research')
    expect(page.scenarios?.every(s => s.price.status === 'missing')).toBe(true)
    const triple = pickScenarioTriple(page.scenarios, null, 'USD')
    expect(triple.base?.parsed.kind).toBe('none')
    expect(resolveHeaderScenarioBundle({ price: 92.01, scenarios: sndk }).baseValue).toBeUndefined()
  })
})
