// 第二批数据 E（l093、l042、l098）已写文件的读回检验：结构、对账、净值重读、体积、行情分片都在。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import { readKlineFile, KLINE_DIR } from './lib/envelope.mjs'
import { navStats } from './lib/reconcile.mjs'
import { replay, expectedWeights } from './export-l042.mjs'
import { monthlyReturns } from './export-l098.mjs'

const ENTRIES = {
  'l093-c1': { n: 107, view: 'rotation', stat: {}, cagr: 0.12397153884537104, mdd: -0.2252531524930459 },
  'l042-r2': { n: 384, view: 'rotation', stat: { basis: 'periods', yearDays: 12 }, cagr: 0.06051065338374251, mdd: -0.5311241023321638 },
  'l042-r2-lockbox': { n: 35, view: 'rotation', stat: { basis: 'periods', yearDays: 12 }, cagr: 0.2407921, mdd: -0.09010333032767193, tol: 1e-5 },
  'l098-c2': { n: 13, view: 'rotation', stat: { basis: 'periods', yearDays: 12 }, cagr: 0.08503933184081958, mdd: -0.3305297501982807 },
}

for (const [id, e] of Object.entries(ENTRIES)) {
  test(`${id}：契约字段、对账、净值读回、体积`, () => {
    const t = readKlineFile(`${id}.json`)
    assert.equal(t.entryId, id)
    assert.equal(t.view, e.view)
    assert.equal(t.periods.length, e.n)
    assert.equal(t.reconcile.mode, 'performance')
    assert.ok(t.reconcile.checks.length > 0 && t.reconcile.checks.every(c => c.ok))
    assert.ok(t.summary.current.startsWith('研究窗口末（'))
    assert.match(t.summary.currentAsOf, /^\d{4}-\d{2}-\d{2}$/)
    assert.equal(t.positions, undefined, '目标权重不得写进 positions')
    const s = navStats(t.nav.strategy, e.stat)
    assert.ok(Math.abs(s.cagr - e.cagr) <= (e.tol ?? 1e-6) && Math.abs(s.mdd - e.mdd) <= 1e-6, `${s.cagr} ${s.mdd}`)
    for (const [, v] of t.nav.strategy) assert.ok(v.toPrecision(8) === String(v) || Number(v.toPrecision(8)) === v, '净值至多 8 位有效数字')
    for (const p of t.periods) {
      assert.ok(p.picks.length > 0)
      const w = p.picks.reduce((a, k) => a + k.weight, 0)
      assert.ok(Math.abs(w - 1) < 1e-4, `${p.from} 权重合计 ${w}`)
    }
    const file = path.join(KLINE_DIR, `${id}.json`)
    assert.ok(gzipSync(fs.readFileSync(file)).length <= 100 * 1024)
    for (const sr of t.series) assert.ok(fs.existsSync(path.join(KLINE_DIR, 'bars', `${sr.seriesId}.json`)), sr.seriesId)
  })
}

test('l093：逐期净收益复合等于净值总增长；每期 20 只等权', () => {
  const t = readKlineFile('l093-c1.json')
  const chain = t.periods.reduce((a, p) => a * (1 + p.ret), 1)
  const total = t.nav.strategy.at(-1)[1] / t.nav.strategy[0][1]
  assert.ok(Math.abs(chain / total - 1) < 1e-5)
  assert.ok(t.periods.every(p => p.picks.length === 20 && p.picks.every(k => k.weight === 0.05)))
  assert.equal(t.periods[0].decided, '2017-12-29')
  assert.equal(t.series[0].role, 'benchmark')
})

test('l093 前推：readings-only，cagr/mdd 为 null，不写 0', () => {
  const t = readKlineFile('l093-forward.json')
  assert.equal(t.reconcile.mode, 'readings-only')
  assert.equal(t.reconcile.recomputed.cagr, null)
  assert.equal(t.reconcile.recomputed.mdd, null)
  assert.equal(t.summary.strategy.cagr, null)
  assert.ok(t.reconcile.checks.every(c => c.ok))
  assert.ok(t.summary.currentAsOf)
  assert.equal(t.nav, undefined)
})

test('l042：JS 重放与权重推导函数对手算例相等', () => {
  const w = expectedWeights({ V: 0.1, M: -0.2, P: 0, I: 1, S: -1 })
  assert.deepEqual(w, { 'V+': 0.2, 'V-': 0, 'M+': 0, 'M-': 0.2, 'P+': 0.1, 'P-': 0.1, 'I+': 0.2, 'I-': 0, 'S+': 0, 'S-': 0.2 })
  const legs = Object.keys(w)
  const r = Object.fromEntries(legs.map(c => [c, 0.01]))
  const { net, to } = replay([w, w], [r, r])
  assert.equal(to[0], 1)
  assert.ok(Math.abs(to[1]) < 1e-12)
  assert.ok(Math.abs(net[0] - ((1 + 0.01) * (1 - 0.001) - 1)) < 1e-15)
  assert.ok(Math.abs(net[1] - 0.01) < 1e-12)
})

test('l042：锁箱单列，不与主样本拼接', () => {
  const m = readKlineFile('l042-r2.json'), l = readKlineFile('l042-r2-lockbox.json')
  assert.deepEqual(m.series, [])
  assert.equal(l.segments[0].kind, 'lockbox')
  assert.equal(l.nav.strategy[0][0], '2023-10')
  assert.equal(l.nav.strategy[0][1], 1)
  assert.ok(m.nav.strategy.at(-1)[0] === '2023-10')
})

test('l098：月收益独立重算公式 (P_t + D_t)/P_{t−1} − 1', () => {
  const raw = [['2020-01-15', 10], ['2020-01-31', 11], ['2020-02-28', 12], ['2020-02-20', 99]].sort((a, b) => (a[0] < b[0] ? -1 : 1))
  const r = monthlyReturns(raw.filter(x => x[0] !== '2020-02-20'), [['2020-02-10', 0.3]], ['2020-02'])
  assert.ok(Math.abs(r[0] - ((12 + 0.3) / 11 - 1)) < 1e-15)
})

test('l098：两只 ETF 原价分片与分红 overlays', () => {
  const t = readKlineFile('l098-c2.json')
  assert.deepEqual(t.series.map(s => s.code), ['3110', '2800'])
  assert.equal(t.series[0].role, 'traded')
  assert.equal(t.overlays.length, 2)
  assert.equal(t.overlays[0].points.length, 20)
  assert.equal(t.trades, undefined)
  assert.ok(t.periods.every(p => p.picks.length === 1 && p.picks[0].code === '3110'))
})
