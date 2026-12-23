import assert from 'node:assert/strict'
import { test } from 'node:test'
import { RANK_MIN, addTwoMonths, buildRecord, frozenViolations, gsrRanks, parseCloses } from './lib/gsr-silver-forward.mjs'

// 构造工作日序列
function weekdays(from, count) {
  const out = []
  for (let t = Date.parse(`${from}T00:00:00Z`); out.length < count; t += 86_400_000) {
    const d = new Date(t)
    if (d.getUTCDay() % 6) out.push(d.toISOString().slice(0, 10))
  }
  return out
}

// 金价恒定，银价恒定（金银比 = 50），在 spikes 指定的日子银价下跌让金银比创新高；VIX 默认 20，vixOn 日为 40
function makePrices({ spikes = [], vixOn = [], days = weekdays('2021-01-04', RANK_MIN + 160) } = {}) {
  const spike = new Set(spikes)
  const on = new Set(vixOn)
  const series = (fn) => new Map(days.map((d, i) => [d, fn(d, i)]))
  return {
    days,
    prices: {
      spy: series((_, i) => 100 + i * 0.01),
      slv: series((_, i) => 20 + i * 0.01),
      gold: series(() => 2000),
      silver: series(d => (spike.has(d) ? 20 : 40)),
      vix: series(d => (on.has(d) ? 40 : 20)),
    },
  }
}

test('addTwoMonths 无对应日期时取月末', () => {
  assert.equal(addTwoMonths('2026-12-31'), '2027-02-28')
  assert.equal(addTwoMonths('2027-12-31'), '2028-02-29')
  assert.equal(addTwoMonths('2026-11-15'), '2027-01-15')
})

test('gsrRanks 至少 1,260 个读数才给分位，分位为含当天窗口中 ≤ 当天的占比', () => {
  const days = weekdays('2020-01-01', RANK_MIN + 2)
  const gold = new Map(days.map(d => [d, 100]))
  const silver = new Map(days.map((d, i) => [d, i === days.length - 1 ? 1 : 2]))
  const ranks = gsrRanks(gold, silver)
  assert.equal(ranks.has(days[RANK_MIN - 2]), false)
  assert.equal(ranks.get(days[RANK_MIN - 1]).rank, 1)
  assert.equal(ranks.get(days.at(-1)).rank, 1)
  assert.equal(ranks.get(days.at(-1)).ratio, 100)
})

test('信号首次成立：次日收盘买入，两个月后的首个交易日收盘卖出；持仓中的新信号跳过', () => {
  const days = weekdays('2021-01-04', RANK_MIN + 160)
  const signal = days[RANK_MIN + 5]
  const repeat = days[RANK_MIN + 20]
  const { prices } = makePrices({ days, spikes: [signal, repeat], vixOn: [signal, repeat] })
  const record = buildRecord({ previous: null, prices, generatedAt: 'now', since: days[RANK_MIN] })
  assert.equal(record.trades.length, 1)
  const [trade] = record.trades
  assert.equal(trade.signal, signal)
  assert.equal(trade.buy, days[RANK_MIN + 6])
  assert.equal(trade.status, 'closed')
  assert.equal(trade.sell, days.find(d => d >= addTwoMonths(trade.buy)))
  assert.deepEqual(trade.skipped, [repeat])
  const expected = (prices.slv.get(trade.sell) / prices.slv.get(trade.buy)) * 0.999 ** 2 - 1
  assert.ok(Math.abs(trade.slvReturn - expected) < 1e-6)
  assert.equal(record.readings.filter(r => r[5]).length, 2)
})

test('起点前已经成立的信号不算新信号；未到期的交易只给浮动收益', () => {
  const days = weekdays('2021-01-04', RANK_MIN + 30)
  const before = days[RANK_MIN + 3]
  const start = days[RANK_MIN + 4]
  const later = days[RANK_MIN + 10]
  const { prices } = makePrices({ days, spikes: [before, start, later], vixOn: [before, start, later] })
  const record = buildRecord({ previous: null, prices, generatedAt: 'now', since: start })
  assert.equal(record.trades.length, 1)
  assert.equal(record.trades[0].signal, later)
  assert.equal(record.trades[0].status, 'open')
  assert.equal(record.trades[0].mark.date, days.at(-1))
})

test('增量运行：已写入的读数与已结算交易保持不变，改写会被检出', () => {
  const days = weekdays('2021-01-04', RANK_MIN + 160)
  const signal = days[RANK_MIN + 5]
  const full = makePrices({ days, spikes: [signal], vixOn: [signal] }).prices
  const cut = Object.fromEntries(Object.entries(full).map(([k, m]) => [k, new Map([...m].slice(0, RANK_MIN + 50))]))
  const first = buildRecord({ previous: null, prices: cut, generatedAt: 'a', since: days[RANK_MIN] })
  assert.equal(first.trades[0].status, 'open')
  const second = buildRecord({ previous: first, prices: full, generatedAt: 'b', since: days[RANK_MIN] })
  assert.deepEqual(second.readings.slice(0, first.readings.length), first.readings)
  assert.equal(second.trades[0].status, 'closed')
  assert.deepEqual(frozenViolations(first, second), [])
  const tampered = structuredClone(second)
  tampered.readings[0][1] = 99
  tampered.trades[0].slvReturn = 1
  assert.deepEqual(frozenViolations(second, tampered), [`读数 ${second.readings[0][0]}`, `交易 ${signal}`])
})

test('parseCloses 按纽约日期取收盘，纽约 17 点前不收当天 K 线', () => {
  const ts = [Date.parse('2026-11-25T14:30:00Z') / 1000, Date.parse('2026-11-27T14:30:00Z') / 1000]
  const body = { chart: { result: [{ meta: { symbol: '^VIX' }, timestamp: ts, indicators: { quote: [{ close: [28.29, 23.81] }] } }] } }
  assert.deepEqual(parseCloses(body, '^VIX', new Date('2026-11-27T20:00:00Z')), [['2026-11-25', 28.29]])
  assert.deepEqual(parseCloses(body, '^VIX', new Date('2026-11-27T23:00:00Z')), [['2026-11-25', 28.29], ['2026-11-27', 23.81]])
  assert.throws(() => parseCloses(body, 'SPY'), /品种不符/)
})

test('雅虎漏记的分红补进复权价；来源已调整或没到除息日时不动', () => {
  const body = (adj, days = ['2026-12-18', '2026-12-21', '2026-12-22', '2026-12-23']) => ({ chart: { result: [{
    meta: { symbol: 'KMLM' }, timestamp: days.map(d => Date.parse(`${d}T14:30:00Z`) / 1000),
    indicators: { quote: [{ close: [29.56, 29.56, null, 28.1].slice(0, days.length) }], adjclose: [{ adjclose: adj }] },
  }] } })
  const now = new Date('2026-12-24T12:00:00Z')
  const missing = parseCloses(body([29.56, 29.56, null, 28.1]), 'KMLM', now)
  assert.deepEqual(missing.map(([d]) => d), ['2026-12-18', '2026-12-21', '2026-12-23'])
  assert.ok(Math.abs(missing[1][1] - 28.1105) < 1e-9 && Math.abs(missing[0][1] - 28.1105) < 1e-9)
  assert.equal(missing[2][1], 28.1)
  // 雅虎补上分红后：前面的价已下调，不重复补
  assert.deepEqual(parseCloses(body([28.1105, 28.1105, null, 28.1]), 'KMLM', now).map(r => r[1]), [28.1105, 28.1105, 28.1])
  // 之后又有分红时整段同比缩小，照样认得出 12-22 那笔还没算
  const later = parseCloses(body([14.78, 14.78, null, 14.05]), 'KMLM', now)
  assert.ok(Math.abs(later[1][1] / later[2][1] - 28.1105 / 28.1) < 1e-9)
  // 序列还没到除息日
  assert.deepEqual(parseCloses(body([29.56, 29.56], ['2026-12-18', '2026-12-21']), 'KMLM', now).map(r => r[1]), [29.56, 29.56])
})
