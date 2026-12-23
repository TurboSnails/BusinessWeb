import assert from 'node:assert/strict'
import test from 'node:test'
import { THRESHOLDS, buildUniverse, parseChain, pickExpirations, rankActivity, summarizeTicker } from './us-options-activity.mjs'
import { NDX_SNAPSHOT, SP100_SNAPSHOT, latestUsSession } from './lib/us-scan-common.mjs'

globalThis.fetch = async () => { throw new Error('Network forbidden in offline tests') }

const SESSION = '2026-11-27'
const onSession = Date.parse('2026-11-27T20:30:00Z') / 1000
const before = Date.parse('2026-11-25T20:30:00Z') / 1000
const expiry = Date.parse('2026-12-04T00:00:00Z') / 1000
const contract = (extra = {}) => ({
  contractSymbol: 'ABC261204C00100000', strike: 100, lastPrice: 2, volume: 100, openInterest: 1000,
  contractSize: 'REGULAR', expiration: expiry, lastTradeDate: onSession, impliedVolatility: 0.35, ...extra,
})

test('universe: S&P 100 ∪ Nasdaq-100 without GOOG, sized for rate limits', () => {
  const universe = buildUniverse(SP100_SNAPSHOT.symbols, NDX_SNAPSHOT.symbols)
  assert.ok(universe.length >= 150 && universe.length <= 200, `size ${universe.length}`)
  assert.ok(universe.includes('GOOGL') && !universe.includes('GOOG'))
  assert.equal(new Set(universe).size, universe.length)
  assert.deepEqual(buildUniverse(['B', 'A', 'GOOG'], ['A', 'C']), ['A', 'B', 'C'])
})

test('pickExpirations keeps expiries from the session within the window, capped', () => {
  const day = d => Date.parse(`${d}T00:00:00Z`) / 1000
  const all = ['2026-11-26', '2026-11-27', '2026-11-28', '2026-12-04', '2026-12-11', '2026-12-18', '2026-12-24', '2027-01-08', '2027-01-15'].map(day)
  assert.deepEqual(pickExpirations(all, SESSION).map(ts => new Date(ts * 1000).toISOString().slice(0, 10)),
    ['2026-11-27', '2026-11-28', '2026-12-04', '2026-12-11', '2026-12-18', '2026-12-24'])
  assert.deepEqual(pickExpirations(all, SESSION, { windowDays: 10, maxExpirations: 6 }).length, 3)
})

test('parseChain checks the underlying and reads the quote date in New York time', () => {
  const body = { optionChain: { result: [{ underlyingSymbol: 'ABC', expirationDates: [expiry], options: [{ expirationDate: expiry, calls: [], puts: [] }],
    quote: { longName: 'ABC Inc', regularMarketPrice: 101, regularMarketChangePercent: 1.234, regularMarketTime: Date.parse('2026-11-28T00:30:00Z') / 1000 } }] } }
  const chain = parseChain(body, 'ABC')
  assert.equal(chain.quote.marketDate, '2026-11-27')
  assert.equal(chain.quote.price, 101)
  assert.throws(() => parseChain(body, 'XYZ'), /identity/)
})

test('summarizeTicker counts only same-session regular contracts and flags volume ≥ 5× OI and ≥ 1000', () => {
  const chains = [{ expirationDate: expiry,
    calls: [
      contract({ contractSymbol: 'HOT', volume: 5000, openInterest: 1000, lastPrice: 1.5 }), // 5× → 异常
      contract({ contractSymbol: 'NEW', volume: 1200, openInterest: 0, lastPrice: 0.5 }), // 持仓为 0 → 异常
      contract({ contractSymbol: 'SMALL', volume: 900, openInterest: 10 }), // 不足 1000 张
      contract({ contractSymbol: 'OLD', volume: 8000, openInterest: 100, lastTradeDate: before }), // 非当日成交
      contract({ contractSymbol: 'MINI', volume: 9000, openInterest: 1, contractSize: 'MINI' }),
    ],
    puts: [
      contract({ contractSymbol: 'P1', volume: 3000, openInterest: 1000, lastPrice: 4 }), // 3× → 不异常
    ] }]
  const s = summarizeTicker('ABC', chains, SESSION)
  assert.equal(s.callVolume, 5000 + 1200 + 900)
  assert.equal(s.putVolume, 3000)
  assert.equal(s.openInterest, 1000 + 0 + 10 + 100 + 1000)
  assert.equal(s.putCallRatio, round2(3000 / 7100))
  assert.equal(s.volOi, round2(10100 / 2110))
  assert.equal(s.callPremium, 5000 * 1.5 * 100 + 1200 * 0.5 * 100 + 900 * 2 * 100)
  assert.equal(s.putPremium, 3000 * 4 * 100)
  assert.deepEqual(s.unusual.map(c => c.contract), ['HOT', 'NEW'])
  assert.equal(s.unusual[0].volOi, 5)
  assert.equal(s.unusual[1].volOi, null)
  assert.equal(s.unusual[0].expiry, '2026-12-04')
  assert.equal(s.unusual[0].iv, 35)
  assert.equal(s.unusualVolume, 6200)
  assert.equal(summarizeTicker('ABC', [{ calls: [contract({ lastTradeDate: before })], puts: [] }], SESSION), null)
})

function round2(v) { return Math.round(v * 100) / 100 }

test('rankActivity: unusual ranking, premium ranking, contract list and totals', () => {
  const summary = (symbol, unusualCount, unusualVolume, premium, callVolume = 10, putVolume = 5) => ({
    symbol, callVolume, putVolume, premium, unusualCount, unusualVolume,
    unusual: Array.from({ length: unusualCount }, (_, i) => ({ symbol, contract: `${symbol}${i}`, volume: unusualVolume / unusualCount - i, premium: 1 })),
  })
  const r = rankActivity([summary('A', 1, 5000, 10), summary('B', 3, 6000, 30), summary('C', 3, 9000, 20), summary('D', 0, 0, 99)])
  assert.deepEqual(r.byUnusual.map(s => s.symbol), ['C', 'B', 'A'])
  assert.equal(r.byUnusual[0].topContract.contract, 'C0')
  assert.equal('unusual' in r.byUnusual[0], false)
  assert.deepEqual(r.byPremium.map(s => s.symbol), ['D', 'B', 'C', 'A'])
  assert.equal(r.byPremium[0].topContract, null)
  assert.deepEqual(r.contracts.map(c => c.contract).slice(0, 2), ['A0', 'C0'])
  assert.deepEqual(r.totals, { callVolume: 40, putVolume: 20, putCallRatio: 0.5, unusualContracts: 7 })
  assert.equal(THRESHOLDS.minContractVolume, 1000)
  assert.equal(THRESHOLDS.volOiMultiple, 5)
})

test('最近收盘日按交易日历判断，不依赖行情源那天有没有数据', () => {
  assert.equal(latestUsSession(new Date('2026-12-23T18:05:00Z')), '2026-12-22') // 纽约 13:05，盘中
  assert.equal(latestUsSession(new Date('2026-12-23T22:00:00Z')), '2026-12-23') // 纽约 17:00，已收盘
  assert.equal(latestUsSession(new Date('2027-01-04T11:30:00Z')), '2026-12-31') // 元旦休市加周末
})
