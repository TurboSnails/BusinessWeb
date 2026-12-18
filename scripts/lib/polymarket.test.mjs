import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  attachHistory, buildPayload, inferShape, isNearResolved, normalizeEvent, normalizeMarket,
  pickMovers, primaryPrice, sortKey, sumYes, weeklyHistory,
} from './polymarket.mjs'

const binaryMarket = {
  id: '1',
  slug: 'us-recession-by-end-of-2026',
  question: 'US recession by end of 2026?',
  outcomes: '["Yes","No"]',
  outcomePrices: '["0.12","0.88"]',
  oneDayPriceChange: 0.02,
  oneWeekPriceChange: -0.01,
  oneMonthPriceChange: 0.05,
  volumeNum: 1_000_000,
  volume24hr: 10_000,
  liquidityNum: 50_000,
  endDate: '2027-01-01T00:00:00Z',
  closed: false,
  active: true,
}

const mk = (over) => ({ ...binaryMarket, ...over })

describe('polymarket normalize', () => {
  it('primaryPrice prefers Yes / Up', () => {
    assert.equal(primaryPrice(binaryMarket), 0.12)
    assert.equal(primaryPrice({ outcomes: '["Up","Down"]', outcomePrices: '["0.6","0.4"]' }), 0.6)
  })

  it('normalizeMarket parses string arrays', () => {
    const m = normalizeMarket(binaryMarket)
    assert.equal(m.price, 0.12)
    assert.equal(m.change1d, 0.02)
    assert.equal(m.outcomes.length, 2)
    assert.equal(m.endDate, '2027-01-01')
  })

  it('binary vs exclusive vs ladder', () => {
    const bin = normalizeEvent({
      slug: 'us-recession-by-end-of-2026',
      title: 'US recession by end of 2026?',
      volume: 1_000_000,
      markets: [binaryMarket],
    }, { group: 'macro', labelZh: '美国衰退', shape: 'binary' })
    assert.equal(bin.kind, 'binary')
    assert.equal(bin.shape, 'binary')
    assert.equal(bin.price, 0.12)

    const exclusive = normalizeEvent({
      slug: 'fed-cuts',
      title: 'How many Fed rate cuts?',
      volume: 50_000_000,
      markets: [
        mk({ id: 'a', slug: 'a', groupItemTitle: '0', outcomePrices: '["0.7","0.3"]', oneDayPriceChange: 0.01, volume24hr: 5_000 }),
        mk({ id: 'b', slug: 'b', groupItemTitle: '1', outcomePrices: '["0.2","0.8"]', oneDayPriceChange: -0.03, volume24hr: 2_000 }),
        mk({ id: 'c', slug: 'c', groupItemTitle: '2', outcomePrices: '["0.1","0.9"]', oneDayPriceChange: 0, volume24hr: 1_000 }),
      ],
    }, { group: 'macro', labelZh: '降息次数', shape: 'exclusive' })
    assert.equal(exclusive.shape, 'exclusive')
    assert.equal(exclusive.leadLabel, '0')
    assert.equal(exclusive.price, 0.7)
    assert.equal(exclusive.change1d, 0.01)

    const ladder = normalizeEvent({
      slug: 'fed-hit',
      title: 'Fed rate hit?',
      volume: 1_000_000,
      markets: [
        mk({ id: 'a', slug: 'a', groupItemTitle: '↓ 0.5%', outcomePrices: '["0.01","0.99"]', volume24hr: 10 }),
        mk({ id: 'b', slug: 'b', groupItemTitle: '↓ 2.0%', outcomePrices: '["0.02","0.98"]', volume24hr: 800 }),
      ],
    }, { group: 'macro', labelZh: '利率触及', shape: 'ladder' })
    assert.equal(ladder.shape, 'ladder')
    assert.equal(ladder.price, null)
    assert.equal(ladder.change1d, null)
    assert.equal(ladder.busyLabel, '↓ 2.0%')
    assert.ok(ladder.markets[0].label.includes('0.5') || ladder.markets[0].label.includes('2.0'))
  })

  it('inferShape uses yes sum', () => {
    assert.equal(inferShape([
      { price: 0.6 }, { price: 0.3 }, { price: 0.1 },
    ]), 'exclusive')
    assert.equal(inferShape([
      { price: 0.02 }, { price: 0.01 },
    ]), 'ladder')
    assert.equal(sumYes([{ price: 0.5 }, { price: 0.5 }]), 1)
  })

  it('sortKey 解析日期与金额', () => {
    assert.ok(sortKey('December 31, 2026') < sortKey('June 30, 2027'))
    assert.ok(sortKey('↓ $6,000') < sortKey('↑ $8,000'))
    assert.ok(sortKey('4.0%') < sortKey('5.0%'))
  })

  it('pickMovers 丢掉薄盘噪声', () => {
    const thick = normalizeEvent({
      slug: 'a', title: 'A', volume: 1,
      markets: [mk({ oneDayPriceChange: -0.08, volume24hr: 2_000, outcomePrices: '["0.4","0.6"]' })],
    }, { group: 'equity', labelZh: '厚盘', shape: 'binary' })
    const thin = normalizeEvent({
      slug: 'b', title: 'B', volume: 1,
      markets: [mk({ id: '2', slug: 'b', oneDayPriceChange: -0.2, volume24hr: 12, outcomePrices: '["0.3","0.7"]' })],
    }, { group: 'equity', labelZh: '薄盘', shape: 'binary' })
    const movers = pickMovers([thick, thin])
    assert.equal(movers.length, 1)
    assert.equal(movers[0].slug, 'a')
  })

  it('nearResolved：极端价或临近截止', () => {
    assert.equal(isNearResolved('binary', 0.95, '2027-06-01', new Date('2026-12-01')), true)
    assert.equal(isNearResolved('ladder', null, '2026-12-20', new Date('2026-12-10')), true)
    assert.equal(isNearResolved('binary', 0.4, '2027-06-01', new Date('2026-12-01')), false)
  })

  it('buildPayload 把未定案的放前面', () => {
    const open = normalizeEvent({
      slug: 'open', title: 'Open', volume: 100, markets: [mk({ volume24hr: 9_000, outcomePrices: '["0.4","0.6"]' })],
    }, { group: 'macro', labelZh: '未定', shape: 'binary' }, new Date('2026-06-01'))
    const done = normalizeEvent({
      slug: 'done', title: 'Done', volume: 9_000_000,
      markets: [mk({ id: '9', slug: 'done', volume24hr: 100, outcomePrices: '["0.97","0.03"]' })],
    }, { group: 'macro', labelZh: '定了', shape: 'binary' }, new Date('2026-06-01'))
    const payload = buildPayload({ fetchedAt: '2026-12-12T12:00:00.000Z', events: [done, open] })
    assert.equal(payload.groups[0].events[0].slug, 'open')
  })

  it('drops closed markets', () => {
    const ev = normalizeEvent({
      slug: 'x', title: 'X', markets: [{ ...binaryMarket, closed: true }],
    })
    assert.equal(ev, null)
  })
})

describe('polymarket 价格历史', () => {
  it('weeklyHistory：每周留最后一个观测，丢掉越界值，四位小数', () => {
    const ts = d => Date.parse(d + 'T00:00:00Z') / 1000
    const rows = [
      { timestamp: ts('2026-12-01'), price: 0.5 }, { timestamp: ts('2026-12-03'), price: 0.41234 },
      { timestamp: ts('2026-12-08'), price: 1.2 }, { timestamp: ts('2026-12-09'), price: 0.3 },
      { timestamp: ts('2026-12-18') + 3600, price: 0.25 },
    ]
    assert.deepEqual(weeklyHistory(rows), [['2026-12-03', 0.4123], ['2026-12-09', 0.3], ['2026-12-18', 0.25]])
    assert.deepEqual(weeklyHistory(null), [])
  })

  it('attachHistory：用 Yes 一侧的 token 取历史，失败留空，写盘前去掉 tokenId', async () => {
    const market = normalizeMarket(mk({ clobTokenIds: '["yes-token","no-token"]' }))
    assert.equal(market.tokenId, 'yes-token')
    const seen = []
    const out = await attachHistory({ slug: 'e', markets: [market, { ...market, id: '2', tokenId: 'bad' }] }, async token => {
      seen.push(token)
      if (token === 'bad') throw new Error('boom')
      return [{ timestamp: Date.parse('2026-12-01T00:00:00Z') / 1000, price: 0.2 }]
    })
    assert.deepEqual(seen, ['yes-token', 'bad'])
    assert.deepEqual(out.markets[0].history, [['2026-12-01', 0.2]])
    assert.deepEqual(out.markets[1].history, [])
    assert.ok(out.markets.every(m => !('tokenId' in m)))
  })

  it('期限档按合约截止日排序，标签不带年份也不乱', () => {
    const dl = (id, label, endDate) => mk({ id, slug: id, question: id, groupItemTitle: label, endDate, outcomePrices: '["0.3","0.7"]' })
    const ev = normalizeEvent({ slug: 'bear', title: 'S&P 500 bear market by...?', markets: [
      dl('a', 'June 30', '2027-06-30T00:00:00Z'), dl('b', 'December 31', '2026-12-31T00:00:00Z'), dl('c', 'March 31', '2027-03-31T00:00:00Z'),
    ] }, { shape: 'deadline' })
    assert.deepEqual(ev.markets.map(m => m.label), ['December 31', 'March 31', 'June 30'])
  })
})
