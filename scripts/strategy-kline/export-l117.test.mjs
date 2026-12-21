import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'
import { INPUTS, WEIGHT, buildL117, buildTiers, compound, prevMonth } from './export-l117.mjs'
import { readKlineFile } from './lib/envelope.mjs'

test('compound：年化 = 期末净值^(12/n) − 1，回撤含起点，峰谷标签用月末', () => {
  const c = compound(['2020-01', '2020-02', '2020-03'], { '2020-01': 0.1, '2020-02': -0.5, '2020-03': 0.2 })
  assert.ok(Math.abs(c.nav[2] - 0.55) < 1e-12)
  assert.ok(Math.abs(c.mdd + 0.5) < 1e-12)
  assert.deepEqual([c.peak, c.trough], ['2020-01', '2020-02'])
  assert.throws(() => compound(['2020-01'], {}))
  assert.equal(prevMonth('2020-01'), '2019-12')
})

test('buildTiers：只记权重比例变化的月份，逐票写明有利/不利；与发布 f 不一致即抛错', () => {
  const months = ['2020-01', '2020-02', '2020-03']
  const tick = (u, f) => ({ signal: 'x', unfavorable: { V: u, T: 0, L: 0, G: 0 }, f })
  const votes = { A: { '2020-01': tick(0, 1), '2020-02': tick(0, 1), '2020-03': tick(1, 0.75) } }
  const t = buildTiers('A', months, votes, { A: { '2020-01': 1, '2020-02': 1, '2020-03': 0.75 } })
  assert.equal(t.length, 2)
  assert.equal(t[0].from, null)
  assert.equal(t[1].equityShare, 0.75)
  assert.match(t[1].reason, /估值票不利/)
  assert.throws(() => buildTiers('A', months, votes, { A: { '2020-01': 1, '2020-02': 1, '2020-03': 1 } }), /不一致/)
})

const hasPython = fs.existsSync(INPUTS.python)

test('buildL117：C1 6.81034%/−45.25401%，基准 6.63895%/−58.19788%，235 月，A/H 各一条阶梯', { skip: !hasPython }, () => {
  const { entries, forward, bars } = buildL117()
  const [a, h] = entries
  const r = a.reconcile
  assert.ok(Math.abs(r.recomputed.cagr - 0.0681034) < 1e-7 && Math.abs(r.recomputed.mdd + 0.4525401) < 1e-7)
  assert.ok(Math.abs(a.summary.benchmark.cagr - 0.0663895) < 1e-7 && Math.abs(a.summary.benchmark.mdd + 0.5819788) < 1e-7)
  assert.equal(r.recomputed.lastDay, '2026-10')
  assert.equal(a.nav.strategy.length, 236)
  assert.ok(r.checks.every(c => c.ok))
  assert.equal(a.view, 'tiers')
  assert.deepEqual([a.entryId, h.entryId], ['l117-c1-a', 'l117-c1-h'])
  assert.equal(a.tiers[0].date, '2007-04')
  assert.equal(a.tiers[0].equityShare, 0.75)
  assert.equal(a.trades, undefined)
  assert.equal(a.positions, undefined)
  assert.equal(a.tiers[0].portfolioWeight, 0.27)
  assert.equal(h.tiers[0].portfolioWeight, 0.21)
  assert.ok(a.tiers.every(t => Math.abs(t.portfolioWeight - t.equityShare * WEIGHT.A) < 1e-9))
  assert.match(a.summary.current, /^研究窗口末（2026-10）/)
  assert.equal(a.summary.currentAsOf, '2026-10-30')
  assert.ok(a.notes.some(n => n.includes('43%')))
  assert.ok(bars.every(b => b.freq === 'M' && b.shape === 'close' && /^\d{4}-\d{2}$/.test(b.bars[0][0])))
  // 前推：冻结行与当前估计分开，冻结行为空
  assert.equal(forward.reconcile.mode, 'readings-only')
  assert.deepEqual([forward.reconcile.expected.cagr, forward.reconcile.recomputed.mdd], [null, null])
  assert.ok(forward.reconcile.recomputed.firstDay <= forward.reconcile.recomputed.lastDay)
  assert.ok(forward.summary.currentAsOf >= '2026-12-01')
  // 分段不重叠：gap 与 forward 的月份不交叠，forward 起于首个记录月的下一月
  const [gap, fw] = forward.segments
  assert.ok(gap.to < fw.from)
  assert.equal(fw.from, '2027-01')
  assert.match(forward.summary.current, /当前估计（未冻结/)
  assert.match(forward.summary.current, /港股缺读数/)
})

test('已写出的 l117-c1-a.json 与对账一致', () => {
  const disk = readKlineFile('l117-c1-a.json')
  assert.equal(disk.reconcile.recomputed.lastDay, '2026-10')
  assert.ok(Math.abs(disk.reconcile.recomputed.cagr - 0.0681034) < 1e-7)
})
