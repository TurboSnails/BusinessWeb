import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { OUTSIDE_REVIEWS } from './outsideReviews'
import { byGap, findReviewed, gapText, nearCheap, nearRough, parseReviewedGates, parseRoughGates, refKeysOf, roughLine } from './reviewedGates'
import { listedName, NearCheapCard, NewerReview, pricedOn, RoughNearCard } from './ReviewNotes'

const q = (price: number, currency = 'CNY', extra = {}) => ({ price, priceDate: '2026-12-23', currency, ...extra })
const items = {
  'cn:601899': { n: '紫金矿业', r: '条件关注（好公司，当前价赔率不足）', w: { d: '2026-12-24', g: 23.67 }, q: q(24.86) },
  'cn:300308': { n: '中际旭创', r: '条件关注（好公司，当前价赔率不足）', w: { d: '2026-12-24', g: 348.13 }, q: q(375.83) },
  'cn:601600': { n: '中国铝业', r: '观察', w: { d: '2026-12-24', g: 7.7 }, q: q(7.74) },
  'hk:09999': { n: '网易', r: '条件关注', w: { d: '2026-12-24', g: 170 }, q: q(176, 'HKD') },
  'adr:NTES': { n: '网易', r: '条件关注', w: { d: '2026-12-24', g: 108 }, q: q(110.7, 'USD') },
  'us:OLD': { n: '旧结论', r: '条件关注', w: { d: '2026-08-01', g: 99 }, q: q(100, 'USD') },
  'us:FAR': { n: '还很贵', r: '条件关注', w: { d: '2026-12-24', g: 50 }, q: q(100, 'USD') },
  'us:HALT': { n: '停牌', r: '条件关注', w: { d: '2026-12-24', g: 50 }, q: q(40, 'USD', { tradability: 'unverified' }) },
  'us:NOPE': { n: '没重看过', r: '条件关注', q: q(100, 'USD') },
}
const list = parseReviewedGates({ items })

afterEach(() => vi.unstubAllGlobals())

describe('还没细看过的公司，电脑粗算的便宜价', () => {
  const x = (g: number) => ({ d: '2026-09-30', g })
  const body = { items: {
    'cn:000027': { n: '深圳能源', r: '观察', x: x(5.447), q: q(6.13) }, 'us:AVY': { n: '艾利丹尼森', r: '观察', x: x(142.4), q: q(176.04, 'USD') },
    'cn:000728': { n: '国元证券', r: '观察', x: x(7.306), q: q(6.55) }, 'cn:600519': { n: '细看过的', r: '观察', w: { d: '2026-12-24', g: 9 }, q: q(10) }, 'cn:1': { n: '还差很多', r: '观察', x: x(5), q: q(10) },
  } }
  const rough = parseRoughGates(body)

  it('只取没细看过的，按差多少从近到远，差两成以上的不列，可按市场分', () => {
    expect(nearRough(rough).map(r => r.key)).toEqual(['cn:000728', 'cn:000027', 'us:AVY'])
    expect(nearRough(rough, { market: 'us' }).map(r => r.key)).toEqual(['us:AVY'])
    expect(nearRough(rough, { limit: 1 })).toHaveLength(1)
  })

  it('搜索结果写明没细看过、是粗算', () => {
    expect(roughLine(rough, 'cn:000027')).toBe('没细看过，粗算再跌约 11% 才便宜')
    expect(roughLine(rough, 'cn:000728')).toBe('没细看过，粗算看着便宜，要先查原因')
    expect(roughLine(rough, 'cn:600519')).toBeUndefined()
    expect(roughLine(null, 'cn:000027')).toBeUndefined()
  })

  it('机会雷达的名单：先说别买、写清误差', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body))))
    render(<MemoryRouter><RoughNearCard /></MemoryRouter>)
    const card = await screen.findByTestId('rough-near')
    expect(card.textContent).toMatch(/先别买。.*误差常有两成/)
    expect(card.textContent).toContain('深圳能源再跌约 11%（约 5.45 元）')
    expect(card.textContent).toContain('国元证券看着已经到了（约 7.31 元）')
    expect(screen.getByRole('link', { name: '深圳能源' }).getAttribute('href')).toBe('/research-notes/cn/000027')
  })
})

describe('重看过的公司离便宜价还有多远', () => {
  it('只列好公司、结论还新、差 10% 以内的；同一家公司的两种股票只列差得少的', () => {
    expect(list).toHaveLength(8)
    expect(nearCheap(list).map(r => r.key)).toEqual(['adr:NTES', 'cn:601899', 'cn:300308'])
    expect(nearCheap(list, { limit: 1 })).toHaveLength(1)
    expect(parseReviewedGates({ items: [] })).toEqual([])
  })

  it('公司库列表：离便宜近的在前，没有便宜价或没有报价的跟在后面、保持原来先后', () => {
    const rows = ['us:NOPE', 'us:FAR', 'us:HALT', 'cn:601899', 'adr:NTES']
    expect(byGap(rows, key => list.find(r => r.key === key))).toEqual(['adr:NTES', 'cn:601899', 'us:FAR', 'us:NOPE', 'us:HALT'])
    expect(rows[0]).toBe('us:NOPE')
    const zijin = findReviewed(list, '601899')!
    expect([gapText(zijin), gapText({ ...zijin, gap: 0 }), gapText({ ...zijin, gap: undefined })]).toEqual(['再跌 5% 才便宜', '到便宜价了', undefined])
  })

  it('按两地上市的股票代码标市场，同名的不同公司不加', () => {
    const company = list[0]
    expect(listedName({ ...company, market: 'hk', code: '09901', name: '新东方' })).toBe('新东方（港股）')
    expect(listedName({ ...company, market: 'cn', code: '600050', name: '中国联通' })).toBe('中国联通')
  })

  it('主题研究的代码能对上公司库', () => {
    expect(refKeysOf('300750 / 3750.HK')).toEqual(['cn:300750', 'hk:03750'])
    expect(refKeysOf('0700.HK')).toEqual(['hk:00700'])
    expect(refKeysOf('9988.HK / BABA')).toEqual(['hk:09988', 'us:BABA', 'ndx:BABA', 'adr:BABA'])
    expect(findReviewed(list, '9999.HK')?.key).toBe('hk:09999')
    expect(findReviewed(list, '600519')).toBeUndefined()
  })

  it('旧名单提示新结论：没到价、到价、回避各说各的；比旧名单还早的不提示', () => {
    const show = (review: ReturnType<typeof findReviewed>, after = '2026-10-09') => render(<MemoryRouter><NewerReview review={review} after={after} /></MemoryRouter>).container.textContent
    const zijin = findReviewed(list, '601899')!
    expect(show(zijin)).toBe('12 月 24 日新结论：先不买，约 23.67 元才算便宜')
    expect(show({ ...zijin, gap: -0.02 })).toContain('已经到便宜价（23.67 元）')
    expect(show({ ...zijin, rating: '回避' })).toContain('先不碰')
    expect(show(zijin, '2026-12-24')).toBe('')
    expect(show(undefined)).toBe('')
  })

  it('不在公司库的新结论：链接指到研究报告，不指到不存在的公司页', () => {
    render(<MemoryRouter><NewerReview review={OUTSIDE_REVIEWS[0]} after="2026-12-18" /></MemoryRouter>)
    expect(screen.getByRole('link', { name: '12 月 25 日新结论' }).getAttribute('href')).toContain('/research/event-refresh-2026-12-25/index.html#adr-LEGN')
  })

  it('卡片：没有到价时说最近的是谁，点名字进公司页', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ version: 1, items }))))
    render(<MemoryRouter><NearCheapCard list={list} /></MemoryRouter>)
    expect(await screen.findByText('各市场已复核的公司中，网易（美股）最接近便宜价')).toBeTruthy()
    expect(screen.getByRole('link', { name: '看逐笔金额表' }).getAttribute('href')).toBe('/invest/my-rules#ip-owner-plan-domestic-title')
    expect(screen.getByTestId('near-cheap').textContent).toContain('等的只是个股')
    expect(screen.getByTestId('near-cheap').textContent).toContain('再跌 5%（到 23.67 元）')
    expect(screen.getByRole('link', { name: '中际旭创（A 股）' }).getAttribute('href')).toBe('/research-notes/cn/300308')
    expect(screen.getByTestId('near-cheap').textContent).toContain('股价截至 12 月 23 日')
  })
  it('A 股和美股、港股收盘日不同时分开写日期', () => {
    const [cn, us] = [{ market: 'cn', priceDate: '2026-12-25' }, { market: 'us', priceDate: '2026-12-24' }] as const
    expect(pricedOn([cn, us])).toBe('股价：A 股截至 12 月 25 日，其他截至 12 月 24 日')
    expect(pricedOn([us])).toBe('股价截至 12 月 24 日')
    expect(pricedOn([{ market: 'us' }])).toBe('股价截至 最近一天')
  })
})
