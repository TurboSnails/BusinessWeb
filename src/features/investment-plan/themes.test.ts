import { describe, expect, it } from 'vitest'
import { parseCapInput, readThemeCaps, THEME_CAPS_KEY, writeThemeCaps } from './themeCaps'
import { selectThemeView, UNTAGGED } from './themes'
import { createEmptyPlan, type Allocation, type PlanDocument, type ResearchPosition } from './types'
import { annualizedVolatility, priceSymbolOf, readingFromSeries, volTier, VOL_MIN_RETURNS } from './volatility'

const NOW = '2026-11-14T12:00:00.000Z'
const mark = (amount: string | null) =>
  amount
    ? { value: { currency: 'CNY' as const, amount }, asOf: '2026-11-01', source: 'manual' as const, verifiedAt: NOW }
    : { value: null, asOf: null, source: 'manual' as const, verifiedAt: null }
const r = (id: string, tags: string[], amount: string | null): ResearchPosition => ({
  id,
  label: id,
  mark: mark(amount),
  instrument: null,
  candidateRef: null,
  riskTags: tags,
  exposure: { currency: null, market: null, sector: null },
  holding: null,
})
const core = (id: string, amount: string | null): Allocation => ({
  id,
  label: id,
  targetBps: null,
  relativeBandBps: null,
  mark: mark(amount),
  riskTags: [],
  exposure: { currency: null, market: null, sector: null },
  holding: null,
})
const plan = (over: Partial<PlanDocument>): PlanDocument => ({ ...createEmptyPlan(NOW, 'p'), ...over })

describe('selectThemeView', () => {
  it('按主题汇总条数、金额、占研究持仓与占投资资产', () => {
    const doc = plan({
      core: [core('bond', '6000.00')],
      research: [r('a', ['AI'], '2000.00'), r('b', ['AI', '芯片'], '1000.00'), r('c', ['防守'], '1000.00'), r('d', [], null)],
    })
    const v = selectThemeView(doc)
    expect(v.researchFen).toBe(400000n)
    expect(v.investFen).toBe(1000000n)
    expect(v.multiTagged).toBe(true)
    expect(v.missingResearch).toEqual(['d'])
    const by = Object.fromEntries(v.themes.map(t => [t.tag, t]))
    expect(by.AI).toMatchObject({ count: 2, fen: 300000n, bpsOfResearch: 7500, bpsOfInvest: 3000, missing: 0 })
    expect(by['芯片']).toMatchObject({ count: 1, fen: 100000n, bpsOfResearch: 2500, bpsOfInvest: 1000 })
    expect(by['防守']).toMatchObject({ count: 1, bpsOfInvest: 1000 })
    expect(by[UNTAGGED]).toMatchObject({ count: 1, fen: 0n, missing: 1 })
    // 金额大的在前，未标主题最后
    expect(v.themes.map(t => t.tag)).toEqual(['AI', '防守', '芯片', UNTAGGED])
    expect(v.positions.find(p => p.id === 'a')?.bpsOfInvest).toBe(2000)
  })

  it('上限按占投资资产比较，超过才标记；未标主题不比较', () => {
    const doc = plan({ core: [core('bond', '8000.00')], research: [r('a', ['AI'], '1500.00'), r('b', ['防守'], '500.00')] })
    const v = selectThemeView(doc, { AI: 1000, 防守: 500 })
    const by = Object.fromEntries(v.themes.map(t => [t.tag, t]))
    expect(by.AI).toMatchObject({ bpsOfInvest: 1500, capBps: 1000, over: true })
    // 等于上限不算超
    expect(by['防守']).toMatchObject({ bpsOfInvest: 500, capBps: 500, over: false })
  })

  it('没填任何金额：只有条数，占比为空', () => {
    const v = selectThemeView(plan({ research: [r('a', ['AI'], null)] }), { AI: 100 })
    expect(v.investFen).toBe(0n)
    expect(v.themes[0]).toMatchObject({ count: 1, bpsOfInvest: null, bpsOfResearch: null, over: false })
  })

  it('配置类别只记合计也算进投资资产；有没填金额的类别时标记不全', () => {
    const v1 = selectThemeView(plan({ coreTotalOnly: mark('9000.00'), research: [r('a', ['AI'], '1000.00')] }))
    expect(v1.themes[0].bpsOfInvest).toBe(1000)
    const v2 = selectThemeView(plan({ core: [core('x', null)], research: [r('a', ['AI'], '1000.00')] }))
    expect(v2.coreIncomplete).toBe(true)
  })

  it('研究持仓只记了合计：拆不出主题', () => {
    const v = selectThemeView(plan({ researchTotalOnly: mark('1000.00') }))
    expect(v.researchTotalOnly).toBe(true)
    expect(v.themes).toEqual([])
  })
})

describe('themeCaps（本机存储）', () => {
  const mem = () => {
    const m = new Map<string, string>()
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m }
  }
  it('读写往返，非法值丢弃', () => {
    const s = mem()
    expect(writeThemeCaps({ AI: 1500 }, s)).toBe(true)
    expect(readThemeCaps(s)).toEqual({ AI: 1500 })
    s.setItem(THEME_CAPS_KEY, JSON.stringify({ AI: 1500, bad: -1, frac: 1.5, big: 20000, '': 100 }))
    expect(readThemeCaps(s)).toEqual({ AI: 1500 })
    s.setItem(THEME_CAPS_KEY, 'not json')
    expect(readThemeCaps(s)).toEqual({})
    expect(readThemeCaps(null)).toEqual({})
  })
  it('输入解析：百分数最多两位小数，空串清除', () => {
    expect(parseCapInput('15')).toEqual({ ok: true, bps: 1500 })
    expect(parseCapInput('12.5%')).toEqual({ ok: true, bps: 1250 })
    expect(parseCapInput('')).toEqual({ ok: true, bps: null })
    expect(parseCapInput('0').ok).toBe(false)
    expect(parseCapInput('101').ok).toBe(false)
    expect(parseCapInput('1.234').ok).toBe(false)
    expect(parseCapInput('abc').ok).toBe(false)
  })
})

describe('volatility', () => {
  // 交替 +1% / −1% 的日收益：年化约 1% × √252 ≈ 15.9%
  const series = (n: number, step = 0.01): number[] => {
    const out = [100]
    for (let i = 1; i <= n; i++) out.push(out[i - 1] * (i % 2 ? 1 + step : 1 - step))
    return out
  }
  it('年化波动与分档', () => {
    const v = annualizedVolatility(series(300))
    expect(v?.returns).toBe(252)
    expect(v!.vol).toBeGreaterThan(0.15)
    expect(v!.vol).toBeLessThan(0.17)
    expect(volTier(0.1)).toBe('low')
    expect(volTier(0.25)).toBe('mid')
    expect(volTier(0.49)).toBe('mid')
    expect(volTier(0.5)).toBe('high')
    const wild = annualizedVolatility(series(300, 0.04))
    expect(volTier(wild!.vol)).toBe('high')
  })
  it('数据太短 → 暂无', () => {
    expect(annualizedVolatility(series(VOL_MIN_RETURNS - 1))).toBeNull()
    expect(readingFromSeries(undefined)).toEqual({ state: 'none' })
    const dates = Array.from({ length: 301 }, (_, i) => `2026-01-${String((i % 28) + 1).padStart(2, '0')}`)
    const ok = readingFromSeries({ dates, adjClose: series(300) })
    expect(ok).toMatchObject({ state: 'ok', tier: 'low', asOf: dates[300] })
  })
  it('只有美股能对上价格文件；类别股用连字符', () => {
    expect(priceSymbolOf({ instrument: { market: 'us', code: 'BRK.B' }, candidateRef: null })).toBe('BRK-B')
    expect(priceSymbolOf({ instrument: null, candidateRef: { market: 'ndx', code: 'msft' } })).toBe('MSFT')
    expect(priceSymbolOf({ instrument: { market: 'hk', code: '00700' }, candidateRef: null })).toBeNull()
    expect(priceSymbolOf({ instrument: null, candidateRef: null })).toBeNull()
  })
})
