import { describe, expect, it } from 'vitest'
import type { PolyEvent, PolyMarket } from './model'
import { answerOf, isSettled, outcomeName, pts, shortAnswer, trendText } from './read'

const m = (label: string, price: number, extra: Partial<PolyMarket> = {}): PolyMarket => ({
  id: label, slug: label, question: label, groupItemTitle: label, label, outcomes: [], price,
  change1d: null, change1w: null, change1m: null, volume: 0, volume24hr: 0, liquidity: 0, endDate: null, ...extra,
})
const ev = (shape: PolyEvent['shape'], markets: PolyMarket[], extra: Partial<PolyEvent> = {}): PolyEvent => ({
  slug: 's', title: 'T', labelZh: null, group: 'macro', url: 'u', kind: shape === 'binary' ? 'binary' : 'multi', shape,
  leadLabel: null, price: null, change1d: null, change1w: null, change1m: null, volume: 0, volume24hr: 0, liquidity: 0,
  endDate: null, markets, ...extra,
})

describe('outcomeName', () => {
  const name = (label: string, shape: PolyEvent['shape'] = 'exclusive', title = 'T', extra: Partial<PolyMarket> = {}) =>
    outcomeName(m(label, 0.1, extra), { shape, title })
  it('译出常见合约标签', () => {
    expect(name('25 bps increase')).toBe('加息 0.25 个百分点')
    expect(name('50+ bps decrease')).toBe('降息 0.5 个百分点及以上')
    expect(name('No change')).toBe('利率不变')
    expect(name('1 (25 bps)')).toBe('1 次（0.25 个百分点）')
    expect(name('0 (0 bps)')).toBe('0 次')
    expect(name('3', 'exclusive', 'How many Fed rate cuts in 2027?')).toBe('3 次')
    expect(name('<$4.00T')).toBe('低于 4 万亿美元')
    expect(name('$4.00-$4.50T')).toBe('4–4.5 万亿美元')
    expect(name('↓ $4,500', 'ladder')).toBe('降至 4,500')
    expect(name(' ↑ 5.25%', 'ladder')).toBe('升至 5.25%')
    expect(name('Above 4.5%', 'ladder')).toBe('高于 4.5%')
    expect(name('5.0%', 'ladder')).toBe('达到 5.0%')
    expect(name('Apple')).toBe('Apple')
  })
  it('期限档按合约自己的截止日写，不依赖不带年份的标签', () => {
    expect(name('June 30', 'deadline', 'T', { endDate: '2027-07-01' })).toBe('2027 年 6 月 30 日前')
    expect(name('December 31', 'deadline', 'T', { endDate: '2027-01-01' })).toBe('2026 年 12 月 31 日前')
    expect(name('March 31, 2027', 'deadline', 'T', { endDate: '2027-04-01' })).toBe('2027 年 3 月 31 日前')
    expect(name('Q3', 'deadline', 'T', { endDate: '2027-10-01' })).toBe('2027 年 9 月 30 日前')
  })
})

describe('answerOf', () => {
  it('是否 / 互斥 / 台阶各有读法', () => {
    expect(answerOf(ev('binary', [m('Yes', 0.335)])).text).toBe('市场认为会发生的概率是 34%。')
    expect(answerOf(ev('exclusive', [m('Apple', 0.435), m('NVIDIA', 0.225), m('Amazon', 0.03)])).text)
      .toBe('最可能的结果：Apple（44%），其次是 NVIDIA（23%）。')
    const ladder = ev('ladder', [m('Above 3%', 0.8), m('Above 4%', 0.45), m('Above 5%', 0.1)])
    expect(answerOf(ladder).text).toBe('最接近五五开的一档：高于 4%，概率 45%。')
    const low = ev('ladder', [m('Above 6%', 0.01), m('Above 8%', 0.004)])
    expect(answerOf(low).text).toBe('这里问的是能否达到所列水平。每个水平的市场估计概率都低于 5%。')
    expect(shortAnswer(low)).toBe('高于 6%：几乎没人押（不到 5%）')
    expect(shortAnswer(ev('ladder', [m('Above 4.5%', 0.007), m('Above 10%', 0.012)]))).toBe('高于 4.5%：几乎没人押（不到 5%）')
    expect(shortAnswer(ev('ladder', [m('Above 6%', 0.99), m('Above 8%', 0.04)]))).not.toContain('几乎没人押')
    expect(shortAnswer(ev('ladder', [m('Above 6%', 0.05)]))).not.toContain('几乎没人押')
  })
})

describe('trendText', () => {
  it('从开盘到现在按三个月、一个月取点', () => {
    const market = m('Yes', 0.0125, { history: [['2025-09-29', 0.44], ['2026-09-14', 0.05], ['2026-11-16', 0.023], ['2026-12-14', 0.0125]] })
    expect(trendText(market, '2026-12-18')).toBe('2025 年 9 月开盘时 44% → 三个月前 5.0% → 一个月前 2.3% → 现在 1.3%')
  })
  it('历史不足两点时不写', () => {
    expect(trendText(m('Yes', 0.3, { history: [['2026-12-14', 0.3]] }), '2026-12-18')).toBeNull()
  })
})

it('pts 与 isSettled', () => {
  expect(pts(0.1)).toBe('+10.0 个百分点')
  expect(pts(-0.023)).toBe('−2.3 个百分点')
  expect(pts(0.0001)).toBe('持平')
  expect(isSettled(ev('exclusive', [m('Apple', 0.98)]))).toBe(true)
  expect(isSettled(ev('binary', [m('Yes', 0.335)]))).toBe(false)
  expect(isSettled(ev('binary', [m('Yes', 0.3)], { nearResolved: true }))).toBe(true)
})
