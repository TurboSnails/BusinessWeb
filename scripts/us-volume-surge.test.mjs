import assert from 'node:assert/strict'
import test from 'node:test'
import { THRESHOLDS, buildDocument, computeStats, parseChartBars, screenerSymbols, selectLists } from './us-volume-surge.mjs'
import { libraryIndex, nyDate } from './lib/us-scan-common.mjs'

globalThis.fetch = async () => { throw new Error('Network forbidden in offline tests') }

// 纽约时间 16:00 收盘时刻（EST，UTC-5）对应的 Unix 秒
const closeTs = date => Date.parse(`${date}T21:00:00Z`) / 1000
const sessions = n => Array.from({ length: n }, (_, i) => new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10))
const bars = (dates, volume = () => 1_000_000, close = () => 10) => dates.map((date, i) => ({ date, close: close(i), adjclose: close(i), volume: volume(i) }))

test('nyDate converts to the New York calendar date', () => {
  assert.equal(nyDate(Date.parse('2026-11-28T03:00:00Z') / 1000), '2026-11-27')
  assert.equal(nyDate(null), null)
})

test('parseChartBars keeps valid bars, uses adjclose and dedupes by NY date', () => {
  const body = { chart: { result: [{
    meta: { symbol: 'ABC', longName: 'ABC Corp' },
    timestamp: [closeTs('2026-11-24'), closeTs('2026-11-25'), closeTs('2026-11-25') + 60, closeTs('2026-11-26')],
    indicators: { quote: [{ close: [10, 11, 11.5, null], volume: [100, 200, 300, 400] }], adjclose: [{ adjclose: [9, 10.5, 11, null] }] },
  }] } }
  const { bars: parsed, name } = parseChartBars(body, 'ABC')
  assert.equal(name, 'ABC Corp')
  assert.deepEqual(parsed, [
    { date: '2026-11-24', close: 10, adjclose: 9, volume: 100 },
    { date: '2026-11-25', close: 11.5, adjclose: 11, volume: 300 },
  ])
  assert.throws(() => parseChartBars(body, 'XYZ'), /identity/)
})

test('computeStats: volume ratio uses the prior 20 sessions only; returns use adjusted closes', () => {
  const dates = sessions(26)
  const session = dates.at(-1)
  const series = bars(dates, i => (i === 25 ? 5_000_000 : 1_000_000), i => (i === 25 ? 12 : i === 24 ? 10 : i === 20 ? 8 : 9))
  const stats = computeStats(series, session)
  assert.equal(stats.volumeRatio, 5)
  assert.equal(stats.avgVolume20, 1_000_000)
  assert.equal(stats.change1d, 20)
  assert.equal(stats.change5d, 50)
  assert.equal(stats.close, 12)
})

test('computeStats ignores bars after the session and rejects stale or short histories', () => {
  const dates = sessions(25)
  assert.equal(computeStats(bars(dates.slice(0, 20)), dates[19]), null, 'needs 21 bars')
  assert.equal(computeStats(bars(dates.slice(0, 24)), dates[24]), null, 'last bar is not the session (halted)')
  const withToday = bars(dates, i => (i === 24 ? 9_000_000 : 1_000_000))
  assert.equal(computeStats(withToday, dates[23]).volumeRatio, 1, 'partial bar after session is ignored')
})

test('selectLists applies thresholds, liquidity floors, sorting and limit', () => {
  const row = (symbol, extra) => ({ symbol, close: 20, volume: 1_000_000, volumeRatio: 1, change1d: 0, change5d: 0, ...extra })
  const rows = [
    row('A', { volumeRatio: 3 }), row('B', { volumeRatio: 6 }), row('C', { volumeRatio: 2.99 }),
    row('D', { change1d: -12 }), row('E', { change1d: 9 }), row('F', { change1d: 7.9 }),
    row('G', { change5d: 25 }), row('H', { change5d: -30 }), row('I', { change5d: null }),
    row('CHEAP', { close: 1.5, volumeRatio: 10 }), row('THIN', { volume: 50_000, change1d: 30 }),
  ]
  const lists = selectLists(rows)
  assert.deepEqual(lists.volume.map(r => r.symbol), ['B', 'A'])
  assert.deepEqual(lists.move1d.map(r => r.symbol), ['D', 'E'])
  assert.deepEqual(lists.move5d.map(r => r.symbol), ['H', 'G'])
  const many = Array.from({ length: 60 }, (_, i) => row(`S${i}`, { volumeRatio: 3 + i }))
  assert.equal(selectLists(many).volume.length, THRESHOLDS.limit)
  assert.equal(selectLists(many).volume[0].symbol, 'S59')
})

test('screenerSymbols keeps listed equities above the cap and price floors', () => {
  const quotes = [
    { symbol: 'good', quoteType: 'EQUITY', marketCap: 1e9, regularMarketPrice: 10 },
    { symbol: 'SMALL', marketCap: 1e8, regularMarketPrice: 10 },
    { symbol: 'PENNY', marketCap: 1e9, regularMarketPrice: 1 },
    { symbol: 'OTCX', marketCap: 1e9, regularMarketPrice: 10, fullExchangeName: 'OTC Markets' },
    { symbol: 'ETF', quoteType: 'ETF' },
    { symbol: 'BAD.SYM' },
  ]
  assert.deepEqual([...screenerSymbols([{ finance: { result: [{ quotes }] } }, null])], ['GOOD'])
})

test('libraryIndex maps US-listed library companies, preferring the us market entry', () => {
  const index = libraryIndex({ items: [
    { c: 'TSM', n: '台积电', m: 'adr' }, { c: 'MSFT', n: '微软', m: 'us' }, { c: 'MSFT', n: '微软', m: 'ndx' },
    { c: '600519', n: '贵州茅台', m: 'cn' }, { c: 'BRK.B', n: '伯克希尔', m: 'us' },
  ] })
  assert.deepEqual(index.get('MSFT'), { market: 'us', code: 'MSFT', name: '微软' })
  assert.equal(index.get('TSM').market, 'adr')
  assert.equal(index.get('BRK-B').code, 'BRK.B')
  assert.equal(index.has('600519'), false)
})

test('buildDocument decorates rows with library names, market links and market cap', () => {
  const r = { symbol: 'MSFT', name: 'Microsoft Corporation', close: 400, change1d: 9, change5d: 10, volume: 1, avgVolume20: 1, volumeRatio: 3.2 }
  const doc = buildDocument({
    session: '2026-11-27', rows: [r], lists: { volume: [r], move1d: [r], move5d: [] },
    details: new Map([['MSFT', { marketCap: 3e12, name: 'Microsoft' }]]),
    library: new Map([['MSFT', { market: 'us', code: 'MSFT', name: '微软' }]]),
    universe: { total: 1 }, issues: [], now: new Date('2026-11-27T23:00:00Z'),
  })
  assert.equal(doc.asOf, '2026-11-27')
  assert.equal(doc.universe.scanned, 1)
  assert.deepEqual(doc.lists.volume[0], { symbol: 'MSFT', name: '微软', market: 'us', code: 'MSFT', close: 400, change1d: 9, change5d: 10, volume: 1, avgVolume20: 1, volumeRatio: 3.2, marketCap: 3e12 })
})
