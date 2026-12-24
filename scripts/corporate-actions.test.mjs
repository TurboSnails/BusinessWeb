// 分红与拆股：Yahoo 事件解析（当地日期、送转股）、东财备用解析与回退、条目裁剪、到期挑选、拆股系数、生产脚本端到端（假 fetch）。
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  SOURCE_EASTMONEY,
  SOURCE_YAHOO,
  adjustDividendsForSplits,
  buildEntry,
  coverage,
  diffCorporateActions,
  localDate,
  parseBonusPlan,
  parseEastmoneyBonus,
  parseYahooEvents,
  pickDue,
  recentSplits,
  splitFactor,
} from './lib/corporate-actions.mjs'
import { eastmoneyBonusCode, loadUniverse, resolveEvents, run } from './corporate-actions.mjs'
import { corporateActionFor, readCorporateActions } from './lib/corporate-actions-reader.mjs'

const body = ({ currency = 'USD', gmtoffset = -18000, splits = {}, dividends = {} } = {}) => ({ chart: { result: [{ meta: { currency, gmtoffset }, events: { splits, dividends } }], error: null } })
const emBonus = (rows) => ({ fhyx: rows, lnfhrz: [], zfmx: [], pgmx: [] })
const emRow = (plan, ex, progress = '实施方案') => ({
  IMPL_PLAN_PROFILE: plan,
  ASSIGN_PROGRESS: progress,
  EX_DIVIDEND_DATE: ex ? `${ex} 00:00:00` : null,
  EQUITY_RECORD_DATE: ex,
  PAY_CASH_DATE: ex,
})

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

test('条目：拆股全留，分红只留 5 年，ttm 只算近 365 天已除息的；可标 source / warning', () => {
  const parsed = { ccy: 'HKD', splits: [['2014-05-15', 5, 1]], dividends: [['2019-05-17', 1], ['2025-05-16', 4.5], ['2026-05-15', 5.3], ['2026-12-20', 9]] }
  const e = buildEntry(parsed, '2026-11-30', { source: SOURCE_YAHOO, warning: '仅备用：x' })
  assert.deepEqual(e.s, [['2014-05-15', 5, 1]])
  assert.deepEqual(e.d.map(d => d[0]), ['2025-05-16', '2026-05-15', '2026-12-20'])
  assert.equal(e.ttm, 5.3)
  assert.equal(e.checkedAt, '2026-11-30')
  assert.equal(e.source, SOURCE_YAHOO)
  assert.equal(e.warning, '仅备用：x')
})

test('东财方案文案：派息 / 送转；不分配返回 null', () => {
  assert.deepEqual(parseBonusPlan('10派0.4元'), { base: 10, cash: 0.4, bonus: 0, transfer: 0 })
  assert.deepEqual(parseBonusPlan('10送8转12派39.74元'), { base: 10, cash: 39.74, bonus: 8, transfer: 12 })
  assert.deepEqual(parseBonusPlan('10转8派25.2元'), { base: 10, cash: 25.2, bonus: 0, transfer: 8 })
  assert.equal(parseBonusPlan('不分配不转增'), null)
})

test('东财分红解析：实施方案才计入；送转→拆股；分红按当日及之后拆股折算', () => {
  const p = parseEastmoneyBonus(emBonus([
    emRow('不分配不转增', null, '董事会预案'),
    emRow('10派30.9777元', '2024-07-29'),
    emRow('10送8转12派39.74元', '2025-07-29'),
    emRow('10派3.58元', '2026-07-31'),
    emRow('10派999元', null, '董事会预案'),
  ]))
  assert.equal(p.ccy, 'CNY')
  assert.deepEqual(p.splits, [['2025-07-29', 30, 10]])
  // 2024 派息 3.09777 ÷ 之后 3 倍 = 1.03259；同日 39.74/10 ÷ 3 = 1.324667
  assert.deepEqual(p.dividends, [
    ['2024-07-29', 1.03259],
    ['2025-07-29', 1.324667],
    ['2026-07-31', 0.358],
  ])
  assert.deepEqual(adjustDividendsForSplits([['2024-07-29', 3.09777]], [['2025-07-29', 3, 1]]), [['2024-07-29', 1.03259]])
})

test('两源差异：拆股按比值比（3/1 ≡ 30/10）；分红金额差过容差才告警', () => {
  const yahoo = { splits: [['2025-07-29', 3, 1]], dividends: [['2025-07-29', 1.32466], ['2026-07-31', 0.358]] }
  const emOk = { splits: [['2025-07-29', 30, 10]], dividends: [['2025-07-29', 1.324667], ['2026-07-31', 0.358]] }
  const emBad = { splits: [['2025-07-29', 30, 10]], dividends: [['2025-07-29', 3.974], ['2026-07-31', 0.358]] }
  assert.equal(diffCorporateActions(yahoo, emOk), null)
  assert.match(diffCorporateActions(yahoo, emBad), /分红 2025-07-29/)
  assert.equal(eastmoneyBonusCode('CN.SH.601059'), 'SH601059')
  assert.equal(eastmoneyBonusCode('CN.SZ.000001'), 'SZ000001')
  assert.equal(eastmoneyBonusCode('HK.00700'), null)
})

test('回退：Yahoo 无数据时用东财；两源都有时 Yahoo 优先并可能带 warning', async () => {
  const yahooFail = async url => {
    if (String(url).includes('eastmoney')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify(emBonus([
          emRow('10派0.4元', '2026-07-28'),
          emRow('10派0.47元', '2025-10-27'),
        ])),
      }
    }
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ chart: { result: null, error: { description: 'No data found, symbol may be delisted' } } }),
    }
  }
  const fallback = await resolveEvents(yahooFail, 'CN.SH.601059', '601059.SS', async () => {})
  assert.equal(fallback.source, SOURCE_EASTMONEY)
  assert.deepEqual(fallback.parsed.dividends.map(d => d[0]), ['2025-10-27', '2026-07-28'])
  assert.equal(fallback.parsed.dividends.at(-1)[1], 0.04)
  assert.match(fallback.warning, /Yahoo 失败/)

  const both = async url => {
    if (String(url).includes('eastmoney')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify(emBonus([emRow('10派0.4元', '2026-07-28')])),
      }
    }
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify(body({
        currency: 'CNY',
        gmtoffset: 28800,
        dividends: { x: { date: 1785226200, amount: 0.04 } }, // 2026-07-28 09:30 +08
      })),
    }
  }
  const primary = await resolveEvents(both, 'CN.SH.601059', '601059.SS', async () => {})
  assert.equal(primary.source, SOURCE_YAHOO)
  assert.equal(primary.parsed.ccy, 'CNY')
  assert.equal(primary.warning, null)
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

test('生产脚本：写带外壳的文件；失败保留上次事件并记 err；退出主数据的证券被移除；A 股 Yahoo 失败走东财', async () => {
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
    assert.equal(env.securities['US.NVDA'].source, SOURCE_YAHOO)
    assert.deepEqual(env.coverage, { universe: 2, covered: 2, withSplits: 2, withDividends: 1, errors: 0, oldestCheck: '2026-11-30' })
    assert.equal(env.source.some(s => s.id === 'eastmoney-bonus-financing'), true)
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

    const outCn = join(dir, 'backup', 'corporate-actions.json')
    const fetchCn = async url => {
      if (String(url).includes('eastmoney')) {
        return { ok: true, status: 200, text: async () => JSON.stringify(emBonus([emRow('10派0.4元', '2026-07-28')])) }
      }
      return { ok: true, status: 200, text: async () => JSON.stringify({ chart: { result: null, error: { description: 'No data found, symbol may be delisted' } } }) }
    }
    const rCn = await run({
      fetchImpl: fetchCn,
      now: new Date('2026-12-02T22:00:00Z'),
      out: outCn,
      log: () => {},
      sleep: async () => {},
      universe: new Map([['CN.SH.601059', '601059.SS']]),
      all: true,
    })
    assert.equal(rCn.backupUsed, 1)
    assert.equal(rCn.status, 'complete')
    const envCn = JSON.parse(readFileSync(outCn, 'utf8'))
    assert.equal(envCn.securities['CN.SH.601059'].source, SOURCE_EASTMONEY)
    assert.equal(envCn.securities['CN.SH.601059'].ccy, 'CNY')
    assert.deepEqual(envCn.securities['CN.SH.601059'].d, [['2026-07-28', 0.04]])
    assert.match(envCn.securities['CN.SH.601059'].warning, /Yahoo 失败/)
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

test('近期拆股小表：A 股送转与美股整数、3:2 拆股保留；分拆出新公司和更早的拆股剔除', () => {
  const s = rows => ({ s: rows })
  assert.deepEqual(recentSplits({
    'US.SNDK': s([['2024-01-02', 2, 1], ['2026-11-20', 8, 1]]),
    'US.CTVA': s([['2026-10-01', 6665, 1000]]),
    'US.AAA': s([['2026-10-02', 3, 2]]),
    'US.BBB': s([['2026-10-02', 1, 10]]),
    'CN.SH.603596': s([['2026-05-11', 1.48, 1], ['2026-11-10', 1.42, 1]]),
    'HK.00001': s([]),
  }), { 'us:SNDK': [['2026-11-20', 8]], 'us:AAA': [['2026-10-02', 1.5]], 'us:BBB': [['2026-10-02', 0.1]], 'cn:603596': [['2026-11-10', 1.42]] })
})
