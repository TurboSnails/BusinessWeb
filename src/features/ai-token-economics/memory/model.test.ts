import { describe, expect, it } from 'vitest'
import { memoryFixture, heroOnlyFixture, thinHistoryFixture } from './fixtures'
import {
  FEATURED_IDS, HERO_ID, featuredSeries, findFeatured, heroSentence, indexSeries,
  insightSentence, peakSentence, pickFeatured, sinceStartChange,
} from './model'

describe('内存价格：选品与涨跌', () => {
  it('按固定顺序挑出 AI 相关品类', () => {
    const cards = pickFeatured(memoryFixture)
    expect(cards.map(c => c.id)).toEqual([...FEATURED_IDS])
    expect(findFeatured(cards, HERO_ID)?.avg).toBe(1645)
  })

  it('缺品类时跳过，空数据返回空数组', () => {
    expect(pickFeatured(null)).toEqual([])
    expect(pickFeatured({ ...memoryFixture, items: [] })).toEqual([])
    expect(pickFeatured(heroOnlyFixture).map(c => c.id)).toEqual([HERO_ID])
  })

  it('自数据起点涨跌与倍数', () => {
    const hist: [string, number][] = [['2025-12-22', 447.5], ['2026-11-23', 1645]]
    const c = sinceStartChange(hist)
    expect(c.base).toBe('2025-12-22')
    expect(c.multiple).toBeCloseTo(1645 / 447.5)
    expect(c.pct).toBeCloseTo((1645 / 447.5 - 1) * 100)
    expect(sinceStartChange([['2026-01-01', 10]])).toEqual({ pct: null, multiple: null, base: null, basePrice: null })
    expect(sinceStartChange([])).toEqual({ pct: null, multiple: null, base: null, basePrice: null })
  })

  it('卡片带 1 周 / 1 月 / 今年以来窗口', () => {
    const hero = findFeatured(pickFeatured(memoryFixture), HERO_ID)!
    expect(hero.w1).toBeCloseTo((1645 / 1550 - 1) * 100)
    expect(hero.m1).toBeCloseTo((1645 / 1400 - 1) * 100)
    expect(hero.since.multiple).toBeCloseTo(1645 / 447.5)
  })
})

describe('内存价格：首屏句与解读', () => {
  it('首屏句带现价、自起点倍数、近一月', () => {
    const hero = findFeatured(pickFeatured(memoryFixture), HERO_ID)
    const text = heroSentence(hero)
    expect(text).toContain('$1,645')
    expect(text).toMatch(/的 3\.7 倍/)
    expect(text).not.toMatch(/贵了约/)
    expect(text).toMatch(/最近一个月/)
  })

  it('没有英雄品时不编数字', () => {
    expect(heroSentence(undefined)).toContain('暂时还没有')
    expect(heroSentence(undefined)).not.toMatch(/\$\d/)
  })

  it('DDR5 涨幅远大于 DDR4 时给出对照解读', () => {
    const text = insightSentence(pickFeatured(memoryFixture))
    expect(text).toMatch(/DDR5/)
    expect(text).toMatch(/DDR4/)
    expect(text).toMatch(/更抢手/)
  })

  it('DDR4 已经跌回年初以下时说跌了，不说「只涨了」', () => {
    const fell: typeof memoryFixture = {
      ...memoryFixture,
      items: memoryFixture.items.map(item => item.id === 'dram:ddr4-16gb-2gx8-3200'
        ? { ...item, history: [['2026-01-02', 65.561], ['2026-09-04', 93.5], ['2026-12-28', 64.5]] as [string, number][] } : item),
    }
    const text = insightSentence(pickFeatured(fell))
    expect(text).toMatch(/DDR5 颗粒今年涨了 94\.1%/)
    expect(text).toMatch(/DDR4 反而跌了 1\.6%/)
    expect(text).not.toMatch(/只涨了/)
  })

  it('对照不足或历史太短时不胡说', () => {
    const only = insightSentence(pickFeatured(heroOnlyFixture))
    expect(only).toMatch(/对照品类样本还不够/)
    expect(insightSentence(pickFeatured(thinHistoryFixture))).toBeNull()
  })
})

describe('内存价格：指数化', () => {
  it('按区间首日 = 100，不同品类可同图对比', () => {
    const series = featuredSeries(pickFeatured(memoryFixture), HERO_ID)
    const indexed = indexSeries(series, '2026-01-01')
    const hero = indexed.find(s => s.key === HERO_ID)!
    const firstOn = hero.points.find(p => p.t >= '2026-01-01' && p.v !== null)!
    expect(firstOn.v).toBe(100)
    const last = hero.points.at(-1)!.v!
    expect(last).toBeCloseTo((1645 / 520) * 100) // 区间内首个有值点 2026-01-26 = 520
  })

  it('默认只亮英雄品，其余 hidden', () => {
    const series = featuredSeries(pickFeatured(memoryFixture))
    expect(series.find(s => s.key === HERO_ID)?.hidden).toBe(false)
    expect(series.filter(s => s.hidden).length).toBe(series.length - 1)
  })
})

describe('peakSentence', () => {
  const card = (history: [string, number][]) => ({ item: { history } }) as unknown as Parameters<typeof peakSentence>[0]
  it('从高点明显回落时说出高点日期、价格与回落幅度', () => {
    const text = peakSentence(card([['2026-09-28', 2163.5], ['2026-10-12', 2185], ['2026-10-26', 2165], ['2026-11-02', 2025], ['2026-11-16', 1865], ['2026-11-23', 1645]]))
    expect(text).toMatch(/高点在 10 月 12 日（\$2,185）/)
    expect(text).toMatch(/4 次报价里有 4 次在跌/)
    expect(text).toMatch(/便宜了 24\.7%/)
    expect(text).toMatch(/涨势至少暂时停了/)
  })
  it('从高点跌掉三成以上时直说在跌', () => {
    const text = peakSentence(card([['2026-10-12', 2185], ['2026-11-30', 1565], ['2026-12-14', 1320], ['2026-12-21', 1235]]))
    expect(text).toMatch(/便宜了 43\.5%/)
    expect(text).toMatch(/已经是在跌价/)
    expect(text).not.toMatch(/暂时停了/)
  })
  it('还在高点或回落不到 10% 时不说', () => {
    expect(peakSentence(card([['2026-10-01', 100], ['2026-10-08', 110], ['2026-10-15', 120], ['2026-10-22', 130]]))).toBeNull()
    expect(peakSentence(card([['2026-10-01', 100], ['2026-10-08', 130], ['2026-10-15', 125], ['2026-10-22', 120]]))).toBeNull()
  })
})
