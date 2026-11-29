import assert from 'node:assert/strict'
import test from 'node:test'
import { attachQuotes, buildSnapshot, parseApeWisdom, parseStocktwits, parseYahooTrending } from './us-trending.mjs'

globalThis.fetch = async () => { throw new Error('Network forbidden in offline tests') }

const quote = (symbol, values = {}) => ({
  symbol, quoteType: 'EQUITY', shortName: `${symbol} Inc.`, regularMarketPrice: 10, regularMarketChangePercent: 2.5,
  marketCap: 1e9, regularMarketTime: Date.parse('2026-11-27T21:00:00Z') / 1000, ...values,
})

test('parseYahooTrending drops crypto pairs, futures, indexes and junk', () => {
  const items = parseYahooTrending({ finance: { result: [{ quotes: [
    { symbol: 'BTC-USD' }, { symbol: 'AMAT' }, { symbol: 'ES=F' }, { symbol: '^GSPC' }, { symbol: 'brk-b' }, { symbol: 'test' },
  ] }] } })
  assert.deepEqual(items.map(item => item.symbol), ['AMAT', 'BRK.B', 'TEST'])
  assert.deepEqual(items.map(item => item.rank), [1, 2, 3])
  assert.throws(() => parseYahooTrending({}), /格式异常/)
})

test('parseApeWisdom keeps mention counts and sorts by rank', () => {
  const items = parseApeWisdom({ results: [
    { rank: 2, ticker: 'NVDA', mentions: '50', mentions_24h_ago: 318, rank_24h_ago: 1 },
    { rank: 1, ticker: 'SPY', mentions: 68, mentions_24h_ago: 179, rank_24h_ago: 2 },
    { rank: 3, ticker: '$$$', mentions: 1 },
  ] })
  assert.deepEqual(items, [
    { symbol: 'SPY', rank: 1, mentions: 68, mentions24hAgo: 179, rank24hAgo: 2 },
    { symbol: 'NVDA', rank: 2, mentions: 50, mentions24hAgo: 318, rank24hAgo: 1 },
  ])
})

test('parseStocktwits flags the Cloudflare challenge page as blocked', () => {
  assert.throws(() => parseStocktwits('<!DOCTYPE html><title>Just a moment...</title>'), error => error.blocked === true)
  assert.deepEqual(parseStocktwits(JSON.stringify({ symbols: [{ symbol: 'TSLA' }, { symbol: 'BTC.X' }] })).map(item => item.symbol), ['TSLA', 'BTC.X'])
})

test('attachQuotes keeps stocks/ETFs with a price, renumbers, maps BRK.B ↔ BRK-B and the library', () => {
  const quotes = new Map([
    ['AMAT', quote('AMAT')],
    ['BRK-B', quote('BRK-B', { quoteType: 'EQUITY' })],
    ['SPY', quote('SPY', { quoteType: 'ETF' })],
    ['XRP', quote('XRP', { quoteType: 'CRYPTOCURRENCY' })],
    ['NOPX', quote('NOPX', { regularMarketPrice: undefined })],
  ])
  const library = new Map([['AMAT', { m: 'us' }], ['BRK.B', { m: 'us' }]])
  const rows = attachQuotes([
    { symbol: 'XRP', rank: 1 }, { symbol: 'AMAT', rank: 2, mentions: 9 }, { symbol: 'NOPX', rank: 3 }, { symbol: 'BRK.B', rank: 4 }, { symbol: 'SPY', rank: 5 }, { symbol: 'GONE', rank: 6 },
  ], quotes, library, 2)
  assert.deepEqual(rows.map(row => [row.rank, row.sourceRank, row.symbol, row.lib]), [[1, 2, 'AMAT', 'us'], [2, 4, 'BRK.B', 'us']])
  assert.equal(rows[0].mentions, 9)
  assert.equal(rows[0].quoteTime, '2026-11-27T21:00:00.000Z')
})

test('buildSnapshot: blocked source is not an error; failed source keeps previous rows; asOf is the NY quote date', () => {
  const previous = { sources: { apewisdom: { ok: true, fetchedAt: '2026-11-26T22:00:00Z', rows: [{ symbol: 'OLD', quoteTime: '2026-11-26T21:00:00Z' }] } } }
  const { snapshot, errors } = buildSnapshot({
    previous, fetchedAt: '2026-11-28T01:00:00Z',
    results: {
      yahoo: { rows: [{ symbol: 'AMAT', quoteTime: '2026-11-27T21:00:00.000Z' }] },
      apewisdom: { error: 'HTTP 500' },
      stocktwits: { error: 'Cloudflare', blocked: true },
    },
  })
  assert.deepEqual(errors, ['apewisdom: HTTP 500'])
  assert.equal(snapshot.sources.stocktwits.blocked, true)
  assert.deepEqual(snapshot.sources.stocktwits.rows, [])
  assert.equal(snapshot.sources.apewisdom.ok, false)
  assert.equal(snapshot.sources.apewisdom.rows[0].symbol, 'OLD')
  assert.equal(snapshot.asOf, '2026-11-27')
  assert.equal(snapshot.quoteTime, '2026-11-27T21:00:00.000Z')
})
