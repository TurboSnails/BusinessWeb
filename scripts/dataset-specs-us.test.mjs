// 美股 / 财报 / 组合价格 / 标普成分 / 因子实验室文件的外壳规则（scripts/lib/dataset-specs/us.mjs）。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { isDatasetEnvelope, unwrapDataset } from './lib/dataset-envelope.mjs'
import { envelopeFor, specFor } from './lib/dataset-specs.mjs'
import { exact, patterns } from './lib/dataset-specs/us.mjs'
import { sameExceptFetchedAt } from './lib/finra-universe.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const read = rel => JSON.parse(readFileSync(`${ROOT}public/data/${rel}`, 'utf8'))

test('已登记文件都带合规外壳，数据日不晚于生成日 + 1', () => {
  for (const rel of [...Object.keys(exact), 'portfolio-prices/AAPL.json', 'portfolio-prices/BRK-B.json']) {
    const body = read(rel)
    assert.ok(isDatasetEnvelope(body), `${rel} 没有外壳`)
    const { meta } = unwrapDataset(body)
    assert.match(meta.asOf, /^\d{4}-\d{2}-\d{2}$/, rel)
    const next = new Date(Date.parse(meta.generatedAt) + 86_400_000).toISOString().slice(0, 10)
    assert.ok(meta.asOf <= next, `${rel}：asOf ${meta.asOf} 晚于生成日`)
    assert.equal(meta.frequency, specFor(rel).frequency)
  }
})

test('组合价格：单只代码走模式规则，index.json 走精确规则', () => {
  assert.equal(specFor('portfolio-prices/AAPL.json').rename.source, 'sourceDetail')
  assert.equal(specFor('portfolio-prices/index.json').rename, undefined)
  assert.ok(!patterns[0][0].test('portfolio-prices/index.json'))
  // 顶层同名文件不受子目录规则影响
  assert.equal(specFor('index.json'), null)
})

test('旧格式载荷：字符串 source / 抓取 status / data 清单改名，外壳字段不覆盖原值', () => {
  const ratings = envelopeFor('us-analyst-ratings.json', {
    schemaVersion: 1, source: 'Yahoo 评级', sourceUrl: 'https://finance.yahoo.com/', fetchedAt: '2026-11-29T10:12:05.951Z', asOf: '2026-11-27',
    universe: { count: 100, failed: 20 }, rows: [],
  })
  assert.equal(ratings.sourceNote, 'Yahoo 评级')
  assert.equal(ratings.source[0].fetchedAt, '2026-11-29T10:12:05.951Z')
  assert.equal(ratings.generatedAt, '2026-11-29T10:12:05.951Z')
  assert.equal(ratings.status, 'partial') // 失败 20% > 10%

  const news = envelopeFor('us-market-news.json', {
    schemaVersion: 1, fetchedAt: '2026-11-30T02:43:07.453Z', source: 'Yahoo 新闻', queries: ['a', 'b'],
    status: { searchOk: 2, searchFailed: [], rssOk: false }, items: [{ time: '2026-11-30T02:33:15.000Z' }, { time: '2026-11-29T20:00:00Z' }],
  })
  assert.deepEqual(news.fetchStatus, { searchOk: 2, searchFailed: [], rssOk: false })
  assert.equal(news.status, 'partial') // RSS 失败
  assert.equal(news.asOf, '2026-11-30')

  const lab = envelopeFor('factorlab.json', { generatedAt: '2026-11-28T04:38:24+00:00', data: [{ market: 'cn', downloadedAt: '2026-11-26' }], rounds: [] })
  assert.deepEqual(lab.datasets, [{ market: 'cn', downloadedAt: '2026-11-26' }])
  assert.equal('data' in lab, false)
  assert.equal(lab.asOf, '2026-11-26')
  assert.equal(lab.status, 'complete')

  const members = envelopeFor('sp500-members.json', { schemaVersion: 1, asOf: '2026-11-07', checkedAt: '2026-11-07T10:38:40.462Z', status: 'public-list-proxy-verified', source: 'https://github.com/datasets/s-and-p-500-companies', symbols: ['A'] })
  assert.equal(members.verification, 'public-list-proxy-verified')
  assert.equal(members.status, 'complete')

  const series = envelopeFor('portfolio-prices/AAPL.json', { schemaVersion: 1, symbol: 'AAPL', currency: 'USD', asOf: '2026-11-27', fetchedAt: '2026-11-28T04:16:11.620Z', source: { prices: 'p', crossCheck: 'c' }, status: 'ok', dates: [], adjClose: [] })
  assert.deepEqual(series.sourceDetail, { prices: 'p', crossCheck: 'c' })
  assert.equal(series.seriesStatus, 'ok')
})

test('因子实验室外壳区分本机数据与沿用数据，并标出缺件和审计异常', () => {
  const fresh = { market: 'cn', downloadedAt: '2026-12-17' }
  const retained = { market: 'hk', downloadedAt: '2026-12-22', retained: true }
  const body = {
    datasets: [fresh], missingDatasets: [], guard: { confirmations: [{ status: 'pending' }] },
    multipleTesting: { markets: [] },
  }
  const lab = overrides => envelopeFor('factorlab.json', { ...body, ...overrides })
  assert.equal(lab().status, 'complete')
  assert.equal(lab({ datasets: [fresh, retained] }).asOf, fresh.downloadedAt)
  assert.equal(lab({ datasets: [fresh, retained] }).status, 'partial')
  assert.equal(lab({ datasets: [retained] }).asOf, null)
  assert.equal(lab({ datasets: [fresh, { market: 'hk', downloadedAt: '2026-11-31' }] }).status, 'partial')
  assert.equal(lab({ datasets: [], missingDatasets: undefined }).status, 'partial')
  assert.equal(lab({ missingDatasets: ['hk'] }).status, 'partial')
  assert.equal(lab({ guard: { confirmationsUnavailable: true, confirmations: [] } }).status, 'partial')
  assert.equal(lab({ guard: { confirmations: [{ status: 'invalid' }] } }).status, 'partial')
  assert.equal(lab({ guard: {} }).status, 'partial')
  assert.equal(lab({ multipleTesting: { unavailable: true } }).status, 'partial')
  assert.equal(lab({ multipleTesting: { partial: true } }).status, 'partial')
  assert.equal(lab({ multipleTesting: undefined }).status, 'partial')
})

test('partial 只在生产脚本自己标出失败时出现', () => {
  const insider = sections => envelopeFor('us-insider-trades.json', { asOf: '2026-11-27', sections }).status
  assert.equal(insider({ buys: { ok: true, rows: [] } }), 'complete')
  assert.equal(insider({ buys: { ok: false, rows: [] } }), 'partial')
  const trending = sources => envelopeFor('us-trending.json', { asOf: '2026-11-27', sources }).status
  assert.equal(trending({ yahoo: { ok: true, rows: [] }, stocktwits: { ok: false, blocked: true, rows: [] } }), 'complete')
  assert.equal(trending({ yahoo: { ok: false, rows: [] } }), 'partial')
  const breadth = envelopeFor('us-market-breadth.json', { breadth: { spx: { date: '2026-11-27' }, ndx: { date: '2026-11-26' } } })
  assert.equal(breadth.asOf, '2026-11-27')
  assert.equal(breadth.status, 'partial')
  assert.equal(envelopeFor('us-market-slices.json', { generatedAt: '2026-11-30T18:21:56.487Z', slices: [{ history: [['2026-11-27', 1]] }], warnings: [], fundWarnings: [] }).status, 'complete')
  assert.equal(envelopeFor('earnings-calendar.json', { sources: { yahoo: { ok: true, fetchedAt: '2026-11-29T23:43:45Z' }, hkex: { ok: false, fetchedAt: '2026-11-20T00:00:00Z' } } }).status, 'partial')
  // 巡检测试用的极简夹具也要能加外壳
  for (const rel of Object.keys(exact)) assert.doesNotThrow(() => envelopeFor(rel, {}), rel)
})

test('FINRA 写盘比较忽略外壳的生成时间与取数时间', () => {
  const doc = fetchedAt => envelopeFor('finra-short-volume.json', { schemaVersion: 1, asOf: '2026-11-27', source: 'FINRA', fetchedAt, universe: { covered: 10, missingToday: 0 }, rows: [1] })
  const a = doc('2026-11-29T10:00:00.000Z')
  const b = doc('2026-11-30T10:00:00.000Z')
  assert.notEqual(a.generatedAt, b.generatedAt)
  assert.ok(sameExceptFetchedAt(a, b))
  assert.ok(!sameExceptFetchedAt(a, { ...b, rows: [2] }))
})

test('财经热点保留独立载荷，以北京时间的最新发布日期标注完整度', () => {
  const file = 'finance-news/week.json'
  const payload = {
    schemaVersion: 1, fetchedAt: '2026-12-18T00:00:00Z',
    items: [{ publishedAt: '2026-12-17T17:00:00Z' }, { publishedAt: '2026-12-16T11:30:00Z' }],
    sourceStatus: { articles: 'ok', hot: 'carried', lives: 'ok', errors: ['热榜不可用'] },
  }
  const { meta, data } = unwrapDataset(envelopeFor(file, payload))
  assert.deepEqual(data, payload)
  assert.equal(meta.asOf, '2026-12-18')
  assert.equal(meta.status, 'partial')
  assert.equal(meta.calendar, 'days')
  assert.equal(meta.frequency, 'intraday')
  assert.equal(meta.expectedLagDays, 2)
  assert.equal(envelopeFor(file, { ...payload, sourceStatus: { articles: 'ok', hot: 'ok', lives: 'ok', errors: [] } }).status, 'complete')
})

test('宏观数据日历以北京时间的抓取日作 asOf，有段落沿用上次数据时标 partial', () => {
  const file = 'macro-calendar.json'
  const payload = { fetchedAt: '2026-12-18T17:00:00Z', window: { from: '2026-12-12', to: '2027-01-23' }, status: 'partial', errors: ['x'], items: [] }
  const { meta, data } = unwrapDataset(envelopeFor(file, payload))
  assert.deepEqual(data, payload)
  assert.equal(meta.asOf, '2026-12-19')
  assert.equal(meta.status, 'partial')
  assert.equal(envelopeFor(file, { ...payload, status: 'ok' }).status, 'complete')
})
