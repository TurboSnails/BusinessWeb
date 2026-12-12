import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  buildPayload, normalizeEvent, normalizeMarket, pickMovers, primaryPrice,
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

  it('normalizeEvent binary vs multi', () => {
    const bin = normalizeEvent({
      slug: 'us-recession-by-end-of-2026',
      title: 'US recession by end of 2026?',
      volume: 1_000_000,
      markets: [binaryMarket],
    }, { group: 'macro', labelZh: '美国衰退' })
    assert.equal(bin.kind, 'binary')
    assert.equal(bin.labelZh, '美国衰退')
    assert.equal(bin.price, 0.12)

    const multi = normalizeEvent({
      slug: 'fed-cuts',
      title: 'How many Fed rate cuts?',
      volume: 50_000_000,
      markets: [
        { ...binaryMarket, id: 'a', slug: 'a', groupItemTitle: '0', outcomePrices: '["0.7","0.3"]', oneDayPriceChange: 0.01 },
        { ...binaryMarket, id: 'b', slug: 'b', groupItemTitle: '1', outcomePrices: '["0.2","0.8"]', oneDayPriceChange: -0.03 },
        { ...binaryMarket, id: 'c', slug: 'c', groupItemTitle: '2', outcomePrices: '["0.1","0.9"]', oneDayPriceChange: 0 },
      ],
    }, { group: 'macro', labelZh: '降息次数' })
    assert.equal(multi.kind, 'multi')
    assert.equal(multi.markets[0].label, '0')
    assert.equal(multi.price, 0.7)
    assert.equal(multi.change1d, 0.01)
  })

  it('pickMovers ranks by |Δ1d|', () => {
    const payload = buildPayload({
      fetchedAt: '2026-12-12T12:00:00.000Z',
      events: [
        normalizeEvent({ slug: 'a', title: 'A', volume: 1, markets: [binaryMarket] }, { group: 'macro', labelZh: 'A' }),
        normalizeEvent({
          slug: 'b', title: 'B', volume: 1,
          markets: [{ ...binaryMarket, slug: 'b1', oneDayPriceChange: -0.08, outcomePrices: '["0.4","0.6"]' }],
        }, { group: 'equity', labelZh: 'B' }),
      ],
    })
    assert.equal(payload.movers[0].slug, 'b')
    assert.equal(payload.movers[0].change1d, -0.08)
    assert.equal(payload.groups.length, 2)
  })

  it('drops closed markets', () => {
    const ev = normalizeEvent({
      slug: 'x', title: 'X', markets: [{ ...binaryMarket, closed: true }],
    })
    assert.equal(ev, null)
  })
})
