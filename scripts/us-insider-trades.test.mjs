import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildSnapshot, markClusters, observedDate, parseClusterRows, parseMoney, parseTradeRows, screenerUrl,
} from './us-insider-trades.mjs'
import { libraryFromIndex } from './lib/us-daily-common.mjs'

globalThis.fetch = async () => { throw new Error('Network forbidden in offline tests') }

const tip = ticker => `onmouseover="Tip('<img src=\\'https://example.test/c.ashx?chart=${ticker}\\' alt=\\'\\' width=\\'360px\\'>', DELAY, 1)" onmouseout="UnTip()"`
const tradeTable = rows => `<html><table class="tinytable"><thead><tr>
<th><h3>X</h3></th><th><h3>Filing&nbsp;Date</h3></th><th><h3>Trade&nbsp;Date</h3></th><th><h3>Ticker</h3></th>
<th><h3>Company&nbsp;Name</h3></th><th><h3>Insider&nbsp;Name</h3></th><th><h3>Title</h3></th>
<th><h3>Trade&nbsp;Type&nbsp;&nbsp;</h3></th><th><h3>Price</h3></th><th><h3>Qty</h3></th><th><h3>Owned</h3></th>
<th><h3>&Delta;Own</h3></th><th><h3>Value</h3></th><th><h3>1d</h3></th></tr></thead><tbody>
${rows.join('\n')}
</tbody></table></html>`
const tradeRow = ({ x = '', filed = '2026-11-27 17:40:03', trade = '2026-11-24', ticker = 'AAA', company = 'Aaa Inc.', insider = 'Doe John', title = 'CEO', type = 'P - Purchase', price = '$10.50', qty = '+1,000', owned = '5,000', d = '+25%', value = '+$10,500' } = {}) =>
  `<tr style="background:#e4ffe4"><td align=right>${x}</td><td align=right><div><a href="http://www.sec.gov/Archives/edgar/data/1/2/form4.xml" title="SEC Form 4" target="_blank">${filed}</a></div></td><td align=right><div>${trade}</div></td><td><b> <a href="/${ticker}" ${tip(ticker)}>${ticker}</a></b></td><td><a href="/${ticker}">${company}</a></td><td><a href="/insider/x/1" title="1 indirect shares
Somewhere, NY">${insider}</a></td><td>${title}</td><td>${type}</td><td align=right>${price}</td><td align=right>${qty}</td><td align=right>${owned}</td><td align=right>${d}</td><td align=right>${value}</td><td align=right></td></tr>`

const clusterTable = rows => `<table class="tinytable"><thead><tr>
<th><h3>X</h3></th><th><h3>Filing&nbsp;Date</h3></th><th><h3>Trade&nbsp;Date</h3></th><th><h3>Ticker</h3></th>
<th><h3>Company&nbsp;Name</h3></th><th><h3>Industry</h3></th><th><h3>Ins</h3></th><th><h3>Trade&nbsp;Type&nbsp;&nbsp;</h3></th>
<th><h3>Price</h3></th><th><h3>Qty</h3></th><th><h3>Owned</h3></th><th><h3>&Delta;Own</h3></th><th><h3>Value</h3></th></tr></thead><tbody>
${rows.join('\n')}</tbody></table>`
const clusterRow = (ticker, trade, ins = 3) => `<tr><td align=right>M</td><td align=right><div><a href="/${ticker}">2026-11-25 18:36:35</a></div></td><td align=right><div>${trade}</div></td><td><b> <a href="/${ticker}" ${tip(ticker)}>${ticker}</a></b></td><td><a href="/${ticker}">${ticker} Corp &amp; Co</a></td><td><a href="/industry/x/1">Banks</a></td><td>${ins}</td><td>P - Purchase</td><td align=right>$4.32</td><td align=right>+273,484</td><td align=right>648,971</td><td align=right>New</td><td align=right>+$1,180,461</td></tr>`

const library = libraryFromIndex({ items: [{ c: 'AAA', m: 'us', n: 'A 公司' }, { c: 'BRK.B', m: 'us' }, { c: 'AAA', m: 'adr' }, { c: 'TSM', m: 'adr' }, { c: '00700', m: 'hk' }] })

test('parseMoney keeps sign and rejects junk', () => {
  assert.equal(parseMoney('+$1,180,461'), 1180461)
  assert.equal(parseMoney('-$9,865,788'), -9865788)
  assert.equal(parseMoney('$0.59'), 0.59)
  assert.equal(parseMoney(''), null)
  assert.equal(parseMoney('New'), null)
})

test('library map prefers 标普 500 over 非标普 and ignores 港股/A 股', () => {
  assert.equal(library.get('AAA').m, 'us')
  assert.equal(library.get('TSM').m, 'adr')
  assert.equal(library.has('00700'), false)
})

test('parseTradeRows reads columns by header, survives tooltip markup, links library tickers', () => {
  const rows = parseTradeRows(tradeTable([
    tradeRow({ x: 'M' }),
    tradeRow({ ticker: 'BRK.B', company: 'Berkshire Hathaway &amp; Co', type: 'S - Sale+OE', qty: '-2,000', d: '-100%', value: '-$900,000', insider: 'Roe Jane', title: 'Dir, 10%' }),
  ]), library)
  assert.equal(rows.length, 2)
  assert.deepEqual(rows[0], {
    filed: '2026-11-27 17:40:03', tradeDate: '2026-11-24', ticker: 'AAA', company: 'Aaa Inc.', type: 'buy', typeText: 'P - Purchase',
    price: 10.5, qty: 1000, owned: 5000, deltaOwn: '+25%', value: 10500, flags: 'M', lib: 'us',
    insider: 'Doe John', title: 'CEO', formUrl: 'http://www.sec.gov/Archives/edgar/data/1/2/form4.xml',
  })
  assert.equal(rows[1].type, 'sell')
  assert.equal(rows[1].company, 'Berkshire Hathaway & Co')
  assert.equal(rows[1].value, -900000)
  assert.equal(rows[1].lib, 'us')
})

test('parseClusterRows reads insider count and industry; page without table throws', () => {
  const rows = parseClusterRows(clusterTable([clusterRow('TMS', '2026-11-23')]), library)
  assert.equal(rows[0].insiders, 3)
  assert.equal(rows[0].industry, 'Banks')
  assert.equal(rows[0].deltaOwn, 'New')
  assert.equal(rows[0].company, 'TMS Corp & Co')
  assert.equal(rows[0].lib, null)
  assert.throws(() => parseTradeRows('<html>Access denied</html>'), /tinytable/)
})

test('markClusters: ≥2 distinct insiders within window, or listed on the cluster page', () => {
  const buys = [
    { ticker: 'AAA', tradeDate: '2026-11-20', insider: 'A' },
    { ticker: 'AAA', tradeDate: '2026-11-25', insider: 'B' },
    { ticker: 'BBB', tradeDate: '2026-11-01', insider: 'C' },
    { ticker: 'BBB', tradeDate: '2026-11-25', insider: 'D' }, // 相隔 24 天，不算
    { ticker: 'CCC', tradeDate: '2026-11-25', insider: 'E' },
    { ticker: 'DDD', tradeDate: '2026-11-25', insider: 'F' },
    { ticker: 'DDD', tradeDate: '2026-11-24', insider: 'f' }, // 同一人大小写不同，不算两人
  ]
  const marked = markClusters(buys, [{ ticker: 'CCC', tradeDate: '2026-11-21' }], 10)
  assert.deepEqual(marked.map(row => row.cluster), [true, true, false, false, true, false, false])
})

test('buildSnapshot: failed section keeps previous rows with ok:false; asOf is the latest filing date', () => {
  const previous = { sections: { sells: { ok: true, fetchedAt: '2026-11-26T21:00:00Z', url: 'u', rows: [{ filed: '2026-11-26 18:00:00', ticker: 'OLD' }] } } }
  const { snapshot, errors } = buildSnapshot({
    fetchedAt: '2026-11-27T21:30:00Z',
    previous,
    results: {
      clusters: { url: 'c', rows: [{ filed: '2026-11-25 18:36:35', ticker: 'AAA', tradeDate: '2026-11-23' }] },
      buys: { url: 'b', rows: [{ filed: '2026-11-27 17:40:03', ticker: 'AAA', tradeDate: '2026-11-24', insider: 'x' }] },
      sells: { url: 's', error: 'HTTP 503' },
    },
  })
  assert.equal(errors.length, 1)
  assert.equal(snapshot.sections.sells.ok, false)
  assert.equal(snapshot.sections.sells.fetchedAt, '2026-11-26T21:00:00Z')
  assert.equal(snapshot.sections.sells.rows[0].ticker, 'OLD')
  assert.equal(snapshot.sections.buys.rows[0].cluster, true)
  assert.equal(snapshot.asOf, '2026-11-27')
  assert.equal(observedDate({ a: { rows: [] } }), null)
})

test('screener URLs ask only for buys ≥ $100k (14 days) or sells ≥ $1M (7 days)', () => {
  const buys = new URL(screenerUrl('buys'))
  assert.equal(buys.searchParams.get('xp'), '1')
  assert.equal(buys.searchParams.get('vl'), '100')
  assert.equal(buys.searchParams.get('fd'), '14')
  const sells = new URL(screenerUrl('sells'))
  assert.equal(sells.searchParams.get('xs'), '1')
  assert.equal(sells.searchParams.get('xp'), null)
  assert.equal(sells.searchParams.get('vl'), '1000')
})
