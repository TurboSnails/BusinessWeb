import assert from 'node:assert/strict'
import test from 'node:test'
import { MAX_ITEMS, buildFile, mergeNews, parseRss, parseSearchNews } from './us-market-news.mjs'

globalThis.fetch = async () => { throw new Error('Network forbidden in offline tests') }

const NOW = new Date('2026-11-29T12:00:00Z')
const sec = iso => Date.parse(iso) / 1000

test('parseSearchNews keeps valid items, normalises tickers and drops broken rows', () => {
  const items = parseSearchNews({ news: [
    { uuid: 'a', title: '  S&P 500   ends week higher ', link: 'https://finance.yahoo.com/a.html', publisher: 'Reuters', providerPublishTime: sec('2026-11-29T10:00:00Z'), relatedTickers: ['spy', '^GSPC', 'bad ticker!', 'SPY'] },
    { uuid: 'b', title: 'No link', providerPublishTime: sec('2026-11-29T10:00:00Z') },
    { uuid: 'c', title: 'Script link', link: 'javascript:alert(1)', providerPublishTime: sec('2026-11-29T10:00:00Z') },
    { uuid: 'd', title: 'No time', link: 'https://x.test/d' },
  ] })
  assert.deepEqual(items, [{ id: 'a', title: 'S&P 500 ends week higher', url: 'https://finance.yahoo.com/a.html', publisher: 'Reuters', time: '2026-11-29T10:00:00.000Z', tickers: ['SPY', '^GSPC'] }])
  assert.deepEqual(parseSearchNews(null), [])
})

test('parseRss reads Yahoo headline RSS items with entities decoded', () => {
  const xml = `<rss><channel><item><description>d</description><guid isPermaLink="false">g-1</guid><link>https://x.test/1?a=1&amp;b=2</link><pubDate>Sun, 29 Nov 2026 04:23:00 +0000</pubDate><title>Apple &amp; Nvidia rally</title></item>
  <item><title>No date</title><link>https://x.test/2</link></item></channel></rss>`
  assert.deepEqual(parseRss(xml), [{ id: 'g-1', title: 'Apple & Nvidia rally', url: 'https://x.test/1?a=1&b=2', publisher: null, time: '2026-11-29T04:23:00.000Z', tickers: [] }])
})

test('mergeNews dedupes by id and title, unions tickers, sorts newest first and applies the time window', () => {
  const item = (id, time, tickers = [], title = `title ${id}`) => ({ id, title, url: `https://x.test/${id}`, publisher: 'P', time, tickers })
  const merged = mergeNews([
    [item('a', '2026-11-29T10:00:00Z', ['SPY'])],
    [item('a', '2026-11-29T10:00:00Z', ['QQQ']), item('b', '2026-11-29T11:00:00Z')],
    [item('rss-guid', '2026-11-29T11:00:00Z', [], 'TITLE B'), item('old', '2026-11-20T00:00:00Z'), item('future', '2026-11-30T00:00:00Z')],
  ], { now: NOW })
  assert.deepEqual(merged.map(x => x.id), ['b', 'a'])
  assert.deepEqual(merged[1].tickers, ['SPY', 'QQQ'])
})

test('buildFile merges previous items, caps the list and refuses to write when every source failed', () => {
  const many = Array.from({ length: MAX_ITEMS + 20 }, (_, i) => ({ id: `n${i}`, title: `t${i}`, url: `https://x.test/${i}`, publisher: null, time: new Date(NOW.getTime() - i * 60_000).toISOString(), tickers: [] }))
  const file = buildFile({ previous: { items: [{ id: 'kept', title: 'kept', url: 'https://x.test/k', publisher: null, time: '2026-11-29T11:59:30Z', tickers: ['AAPL'] }] }, search: [many.slice(0, 50)], failed: ['^DJI: HTTP 429'], rss: many.slice(50), rssError: null, now: NOW })
  assert.equal(file.items.length, MAX_ITEMS)
  assert.equal(file.items[1].id, 'kept')
  assert.deepEqual(file.status.searchFailed, ['^DJI: HTTP 429'])
  assert.throws(() => buildFile({ previous: null, search: [[]], failed: ['SPY: HTTP 429'], rss: [], rssError: 'HTTP 500', now: NOW }), /所有新闻来源都失败/)
})
