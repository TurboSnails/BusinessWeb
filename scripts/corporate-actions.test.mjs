// 分红与拆股：Yahoo 事件解析（当地日期、送转股）、条目裁剪、到期挑选、拆股系数、生产脚本端到端（假 fetch）。
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { buildEntry, coverage, localDate, parseYahooEvents, pickDue, splitFactor } from './lib/corporate-actions.mjs'
import { loadUniverse, run } from './corporate-actions.mjs'
import { corporateActionFor, readCorporateActions } from './lib/corporate-actions-reader.mjs'

const body = ({ currency = 'USD', gmtoffset = -18000, splits = {}, dividends = {} } = {}) => ({ chart: { result: [{ meta: { currency, gmtoffset }, events: { splits, dividends } }], error: null } })

test('事件日期按交易所当地时区换算（Yahoo 时间戳是开盘时刻的 UTC）', () => {
  // 2024-06-10 09:30 纽约 = 13:30 UTC
  assert.equal(localDate(1718026200, -14400), '2024-06-10')
  // 上交所 09:30 北京 = 01:30 UTC，换成当地仍是当天
  assert.equal(localDate(1766107800, 28800), '2025-12-19')
})

test('解析：拆股（含 A 股送转 11:10）与分红按日期升序；分子等于分母的无效拆股丢弃', () => {
  const p = parseYahooEvents(body({
    splits: { a: { date: 1718026200, numerator: 10, denominator: 1 }, b: { date: 1626787800, numerator: 4, denominator: 1 }, c: { date: 1600000000, numerator: 1, denominator: 1 } },
    dividends: { x: { date: 1789047000, amount: 0.25 }, y: { date: 1780579800, amount: 0.25 } },
  }))
  assert.equal(p.ccy, 'USD')
  assert.deepEqual(p.splits.map(s => s.slice(1)), [[4, 1], [10, 1]])
  assert.ok(p.dividends[0][0] < p.dividends[1][0])
  assert.throws(() => parseYahooEvents({ chart: { result: null, error: { description: 'No data found, symbol may be delisted' } } }), /^Error: Yahoo：No data found/)
})

test('条目：拆股全留，分红只留 5 年，ttm 只算近 365 天已除息的', () => {
  const parsed = { ccy: 'HKD', splits: [['2014-05-15', 5, 1]], dividends: [['2019-05-17', 1], ['2025-05-16', 4.5], ['2026-05-15', 5.3], ['2026-12-20', 9]] }
  const e = buildEntry(parsed, '2026-11-30')
  assert.deepEqual(e.s, [['2014-05-15', 5, 1]])
  assert.deepEqual(e.d.map(d => d[0]), ['2025-05-16', '2026-05-15', '2026-12-20'])
  assert.equal(e.ttm, 5.3)
  assert.equal(e.checkedAt, '2026-11-30')
})

test('到期挑选：没条目的最先，其次最久没核对的；5 天内核对过的不刷新；受额度限制', () => {
  const prev = { A: { checkedAt: '2026-11-20' }, B: { checkedAt: '2026-11-29' }, C: { checkedAt: '2026-11-10' } }
  assert.deepEqual(pickDue(['A', 'B', 'C', 'D'], prev, '2026-11-30'), ['D', 'C', 'A'])
  assert.deepEqual(pickDue(['A', 'B', 'C', 'D'], prev, '2026-11-30', { budget: 2 }), ['D', 'C'])
})

test('拆股系数：只算记录日之后（不含）到截止日（含）的拆股', () => {
  const e = { s: [['2021-07-20', 4, 1], ['2024-06-10', 10, 1]] }
  assert.equal(splitFactor(e, '2024-06-01'), 10)
  assert.equal(splitFactor(e, '2020-01-01'), 40)
  assert.equal(splitFactor(e, '2024-06-10'), 1)
  assert.equal(splitFactor(e, '2020-01-01', '2022-01-01'), 4)
  assert.equal(splitFactor(null, '2020-01-01'), 1)
})

test('证券主数据里在用的股票都有 Yahoo 代码，退市的不进名单', () => {
  const u = loadUniverse()
  assert.ok(u.size > 1600)
  assert.equal(u.get('HK.00700'), '0700.HK')
  assert.equal(u.get('CN.SH.600519'), '600519.SS')
  assert.equal(u.has('US.BK'), false)
})

test('生产脚本：写带外壳的文件；失败保留上次事件并记 err；退出主数据的证券被移除', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ca-'))
  try {
    const out = join(dir, 'corporate-actions.json')
    const universe = new Map([['US.NVDA', 'NVDA'], ['HK.00700', '0700.HK']])
    const fetchOk = async url => ({ ok: true, status: 200, text: async () => JSON.stringify(String(url).includes('0700') ? body({ currency: 'HKD', gmtoffset: 28800, splits: { a: { date: 1400117400, numerator: 5, denominator: 1 } } }) : body({ splits: { a: { date: 1718026200, numerator: 10, denominator: 1 } }, dividends: { x: { date: 1789047000, amount: 0.25 } } })) })
    const r = await run({ fetchImpl: fetchOk, now: new Date('2026-11-30T22:00:00Z'), out, log: () => {}, sleep: async () => {}, universe, all: true })
    assert.equal(r.status, 'complete')
    const env = JSON.parse(readFileSync(out, 'utf8'))
    assert.deepEqual([env.asOf, env.calendar, env.expectedLagDays], ['2026-11-30', 'days', 10])
    assert.deepEqual(env.securities['US.NVDA'].s, [['2024-06-10', 10, 1]])
    assert.deepEqual(env.coverage, { universe: 2, covered: 2, withSplits: 2, withDividends: 1, errors: 0, oldestCheck: '2026-11-30' })
    const table = readCorporateActions(out)
    assert.equal(table.meta.asOf, '2026-11-30')
    assert.equal(corporateActionFor(table, { market: 'ndx', code: 'NVDA' }), table.securities['US.NVDA'])
    assert.equal(corporateActionFor(table, { market: 'hk', code: '700' }), table.securities['HK.00700'])
    assert.equal(splitFactor(corporateActionFor(table, { market: 'us', code: 'NVDA' }), '2024-06-09'), 10)

    const fetchFail = async () => ({ ok: false, status: 500, text: async () => '' })
    const universe2 = new Map([['US.NVDA', 'NVDA']])
    await run({ fetchImpl: fetchFail, now: new Date('2026-12-08T22:00:00Z'), out, log: () => {}, sleep: async () => {}, universe: universe2 })
    const env2 = JSON.parse(readFileSync(out, 'utf8'))
    assert.deepEqual(Object.keys(env2.securities), ['US.NVDA'])
    assert.deepEqual(env2.securities['US.NVDA'].s, [['2024-06-10', 10, 1]])
    assert.equal(env2.securities['US.NVDA'].err, 'HTTP 500')
    assert.equal(env2.securities['US.NVDA'].lastSuccessfulAt, '2026-11-30')
    assert.equal(env2.securities['US.NVDA'].checkedAt, '2026-11-30')
    assert.equal(env2.securities['US.NVDA'].attemptedAt, '2026-12-08')
    assert.equal(env2.status, 'partial')
    assert.equal(coverage(env2.securities, ['US.NVDA']).errors, 1)
    // asOf / oldestCheck 只看成功日，失败不得推进
    assert.equal(env2.asOf, '2026-11-30')
    assert.equal(env2.coverage.oldestCheck, '2026-11-30')
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('最旧条目失败：coverage.oldestCheck 只看 lastSuccessfulAt，attemptedAt 再新也不算', () => {
  const data = {
    'US.OLD': {
      ccy: 'USD', s: [], d: [], ttm: 0,
      lastSuccessfulAt: '2026-11-10', checkedAt: '2026-11-10', attemptedAt: '2026-11-30', err: 'HTTP 500',
    },
    'US.NEW': {
      ccy: 'USD', s: [], d: [], ttm: 0,
      lastSuccessfulAt: '2026-11-28', checkedAt: '2026-11-28', attemptedAt: '2026-11-28',
    },
  }
  assert.equal(coverage(data, ['US.OLD', 'US.NEW']).oldestCheck, '2026-11-10')
  assert.equal(coverage(data, ['US.OLD', 'US.NEW']).errors, 1)
})
