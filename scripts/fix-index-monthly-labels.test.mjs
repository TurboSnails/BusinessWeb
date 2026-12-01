import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isShiftedYahooMonthly, relabelMonthly, relabelShiftedMonthly, verifyAgainstDaily } from './fix-index-monthly-labels.mjs'
import { assertIndexSnapshot, keepRegressedMonthly } from './lib/index-snapshot-validation.mjs'

// 取自 main 上 2026-11-30 的 index-history.json：hsi 的 10-31 其实是 11 月 K 线（= 11-27 收盘）
const shiftedHsi = () => ({
  name: '恒生指数', priceSource: 'Yahoo Finance 指数月线（不含分红）', latest: { date: '2026-11-30', value: 22694.77 }, fpe: [],
  monthly: [['2026-07-31', 25566.99], ['2026-08-31', 24613.27], ['2026-09-30', 23294.42], ['2026-10-31', 22694.77]],
  daily: [['2026-08-31', 25566.99], ['2026-09-30', 24613.27], ['2026-10-29', 23100], ['2026-10-30', 23294.42], ['2026-11-27', 22694.77]],
})
const us = () => ({ name: '标普 500', priceSource: 'Yahoo Finance 指数月线（不含分红）', latest: { date: '2026-11-30', value: 7344.73 }, fpe: [], monthly: [['2026-10-01', 7580.07], ['2026-11-01', 7297.49], ['2026-11-30', 7344.73]] })
const tencent = () => ({ name: '沪深 300', priceSource: '腾讯证券指数月线（不含分红）', latest: { date: '2026-11-30', value: 4114.32 }, fpe: [], monthly: [['2026-09-30', 4357.62], ['2026-10-30', 3985.5], ['2026-11-30', 4114.32]] })

test('只认出东八区雅虎月线：美股雅虎（1 日）与腾讯（最后交易日）不动', () => {
  assert.equal(isShiftedYahooMonthly(shiftedHsi()), true)
  assert.equal(isShiftedYahooMonthly(us()), false)
  assert.equal(isShiftedYahooMonthly(tencent()), false)
})

test('月末标签挪到次日（当月 1 日），数值不变，并与日线逐月对上', () => {
  const { snapshot, changes } = relabelShiftedMonthly({ indexes: { hsi: shiftedHsi(), spx: us(), csi300: tencent() } })
  assert.deepEqual(snapshot.indexes.hsi.monthly, [['2026-08-01', 25566.99], ['2026-09-01', 24613.27], ['2026-10-01', 23294.42], ['2026-11-01', 22694.77]])
  assert.deepEqual(changes.map(c => c.key), ['hsi'])
  assert.deepEqual(changes[0].last, [['2026-10-31', 22694.77], ['2026-11-01', 22694.77]])
  assert.deepEqual(snapshot.indexes.spx, us())
  assert.deepEqual(snapshot.indexes.csi300, tencent())
  const v = verifyAgainstDaily(snapshot.indexes.hsi)
  assert.equal(v.checked, 2); assert.deepEqual(v.mismatched, [])
  // 修正前的标签对不上日线
  assert.equal(verifyAgainstDaily(shiftedHsi()).mismatched.length, 1)
})

test('幂等：再跑一次不再改动；输入对象不被修改', () => {
  const input = { indexes: { hsi: shiftedHsi() } }
  const once = relabelShiftedMonthly(input).snapshot
  assert.deepEqual(input.indexes.hsi.monthly, shiftedHsi().monthly)
  const twice = relabelShiftedMonthly(once)
  assert.equal(twice.changes.length, 0)
  assert.equal(twice.snapshot, once)
  assert.deepEqual(relabelShiftedMonthly(null), { snapshot: null, changes: [] })
})

test('末尾当日最新价（与日线同日同值）保留原日期', () => {
  assert.deepEqual(relabelMonthly([['2026-09-30', 1], ['2026-10-31', 2], ['2026-11-30', 3]], [['2026-11-30', 3]]), [['2026-10-01', 1], ['2026-11-01', 2], ['2026-11-30', 3]])
  assert.deepEqual(relabelMonthly([['2026-09-30', 1], ['2026-10-31', 2], ['2026-11-30', 3]], []), [['2026-10-01', 1], ['2026-11-01', 2], ['2026-12-01', 3]])
})

test('修正后的上一版与修好的解析结果合并：不被当成改写历史，也通过发布门禁', () => {
  const previous = relabelShiftedMonthly({ indexes: { hsi: shiftedHsi() } }).snapshot
  // 修好的 parseMonthly 在 12 月拉到的序列：11 月定稿、12 月新开
  const fresh = { ...previous.indexes.hsi, monthly: [...previous.indexes.hsi.monthly.slice(0, -1), ['2026-11-01', 22800], ['2026-12-01', 23000]], latest: { date: '2026-12-01', value: 23000 } }
  const next = { generatedAt: '2026-12-01', indexes: { hsi: fresh } }
  assert.deepEqual(keepRegressedMonthly(next, previous), [])
  assert.equal(next.indexes.hsi, fresh)
  assert.doesNotThrow(() => assertIndexSnapshot(next, previous, '2026-12-01'))
  // 没修正的旧文件会让新序列被判为改写、整条沿用旧月线——这正是 index-snapshot 读上一版时先修正的原因
  const stale = { indexes: { hsi: shiftedHsi() } }
  assert.equal(keepRegressedMonthly({ generatedAt: '2026-12-01', indexes: { hsi: { ...fresh } } }, stale).length, 1)
})
