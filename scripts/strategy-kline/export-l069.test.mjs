import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildL069, parseSlvCsv, parseYahoo, replaySilver, stats } from './export-l069.mjs'
import { readKlineFile } from './lib/envelope.mjs'

test('parseSlvCsv 校验表头并读出复权收盘', () => {
  const m = parseSlvCsv('date,adj_close\n2008-01-02,10.5\n2008-01-03,11\n')
  assert.equal(m.get('2008-01-03'), 11)
  assert.throws(() => parseSlvCsv('d,v\n1,2'))
})

test('parseYahoo 按纽约日取日期并丢弃缺字段的日子', () => {
  const raw = JSON.stringify({ chart: { result: [{
    timestamp: [1200000000, 1200086400, 1200172800],
    indicators: { quote: [{ open: [1, 2, null], high: [2, 3, 3], low: [1, 1, 1], close: [2, 2, 2] }], adjclose: [{ adjclose: [1.5, 1.8, 1.9] }] },
  }] } })
  const rows = parseYahoo(raw)
  assert.equal(rows.length, 2)
  assert.equal(rows[0].d, '2008-01-10')
})

test('replaySilver：切换日当日收益归旧仓，卖旧买新各扣 0.1%，净值等于 SPY × 相对收益连乘', () => {
  const days = ['2020-01-01', '2020-01-02', '2020-01-03', '2020-01-06', '2020-01-07']
  const spy = new Map(days.map((d, i) => [d, 100 + i]))
  const slv = new Map(days.map((d, i) => [d, 10 * 1.1 ** i]))
  const ev = [{ signal: '2020-01-01', buy: '2020-01-02', exits: { fixed: {
    sell: '2020-01-06', sessions: 2,
    slv: { return: (slv.get('2020-01-06') / slv.get('2020-01-02') * 0.999 ** 2 - 1) * 100 },
    spy: { return: (spy.get('2020-01-06') / spy.get('2020-01-02') * 0.999 ** 2 - 1) * 100 },
  } } }]
  const r = replaySilver({ days, spy, slv, events: ev, start: days[0], end: days.at(-1) })
  assert.ok(r.identity)
  assert.ok(r.eventChecks.every(c => c.ok))
  assert.equal(r.finalHolding, false)
  // 01-02 当日收益归 SPY（旧仓），收盘换仓扣 0.2%
  assert.ok(Math.abs(r.nav[1] - (101 / 100) * 0.999 ** 2) < 1e-12)
  assert.deepEqual(r.held, [false, true, true, false, false])
  assert.throws(() => replaySilver({ days, spy, slv, events: ev, start: '2019-12-31', end: days.at(-1) }))
})

test('stats：回撤按逐日峰谷，年化按 365.25 日', () => {
  const s = stats([1, 2, 1, 1.5], '2020-01-01', '2021-01-01')
  assert.ok(Math.abs(s.mdd + 0.5) < 1e-12)
  assert.ok(Math.abs(s.cagr - (1.5 ** (365.25 / 366) - 1)) < 1e-9)
})

test('buildL069：对账 12.59%/−48.68%，SPY 10.74%/−55.19%，12 笔 24 次切换', () => {
  const { track, forward, bars } = buildL069()
  const { reconcile: r, summary: s } = track
  assert.ok(Math.abs(r.recomputed.cagr - 0.1259) < 1e-4 && Math.abs(r.recomputed.mdd + 0.4868) < 1e-4)
  assert.ok(Math.abs(s.benchmark.cagr - 0.1074) < 1e-4 && Math.abs(s.benchmark.mdd + 0.5519) < 1e-4)
  assert.equal(r.recomputed.firstDay, '2005-09-22')
  assert.equal(r.recomputed.lastDay, '2026-11-25')
  assert.ok(r.checks.every(c => c.ok))
  assert.equal(track.view, 'events')
  assert.equal(track.trades.length, 24)
  assert.equal(s.tradeCount, 12)
  const [buy, sell] = track.trades
  assert.deepEqual([buy.signal, buy.exec, buy.execAt, sell.exec, sell.execAt], ['2008-09-16', '2008-09-17', 'close', '2008-11-17', 'close'])
  assert.equal(buy.effective, '2008-09-18')
  assert.ok(Math.abs(sell.ret + 0.23011346) < 1e-6)
  assert.equal(track.positions.at(-1)[1], 0)
  assert.equal(track.nav.strategy.length, track.nav.benchmark.length)
  const [spy, slv] = bars
  assert.equal(spy.shape, 'ohlc')
  assert.equal(slv.shape, 'close')
  assert.ok(spy.bars.every(b => b.length === 5 && b[2] >= Math.max(b[1], b[4]) && b[3] <= Math.min(b[1], b[4])))
  assert.deepEqual(track.series.map(x => x.seriesId), [slv.seriesId, spy.seriesId])
  // 前推：14 读数、0 笔，单列
  assert.equal(forward.entryId, 'l069-forward')
  assert.equal(forward.trades.length, 0)
  assert.ok(forward.overlays[0].points.length >= 14)
  assert.equal(forward.reconcile.mode, 'readings-only')
  assert.deepEqual([forward.reconcile.expected.cagr, forward.reconcile.recomputed.mdd], [null, null])
  assert.ok(forward.reconcile.checks.every(c => c.ok))
  assert.equal(forward.summary.currentAsOf, forward.reconcile.recomputed.lastDay)
  assert.equal(track.summary.currentAsOf, '2026-11-25')
  assert.deepEqual(forward.summary.strategy, { cagr: null, mdd: null })
})

test('已写出的 l069-silver.json 与重算一致', () => {
  const { track } = buildL069()
  const disk = readKlineFile('l069-silver.json')
  assert.deepEqual(disk.reconcile.recomputed, track.reconcile.recomputed)
  assert.equal(disk.nav.strategy.at(-1)[1], track.nav.strategy.at(-1)[1])
})
