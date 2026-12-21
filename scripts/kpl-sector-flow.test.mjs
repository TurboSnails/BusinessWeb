// 板块资金流：成交额反推、字段缺失不当 0、盘中行丢弃、停用分类不计覆盖、当日列表与历史核对、按日期对齐
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  amountOf, buildKind, coverage, dropSpikes, latestDate, nodeNames, parseBoardList, parseBoardRow, parseTrend, recentDates, snapshotMatches,
} from './kpl-sector-flow-lib.mjs'

const row = (over = {}) => ({
  category: 'hangye_ZI65', name: '软件和信息技术服', avg_changeratio: '0.0336', inamount: '82491122541.72', outamount: '58439694366.56',
  netamount: '24051428175.16', ratioamount: '0.162274', ts_symbol: 'bj920953', ts_name: '国子软件', ts_changeratio: '0.2291', ...over,
})
const day = (date, net, ratio, pct = '0.01', over = {}) => ({ opendate: date, netamount: String(net), ratioamount: String(ratio), avg_changeratio: pct, r0_net: '0', r0_ratio: '0', ...over })

test('成交额 = 净流入 ÷ 净流入率；净流入率为 0 时改用主力口径；都不行为 null', () => {
  assert.equal(Math.round(amountOf(24051428175.16, 0.162274) / 1e8), 1482)
  assert.equal(amountOf(0, 0, 5e8, 0.05), 1e10)
  assert.equal(amountOf(null, null), null)
  assert.equal(amountOf(1e8, -0.1), null) // 反推出负成交额不可信
})

test('当日列表行：金额为元、涨跌幅换成 %、领涨股代码去前缀；缺失字段为 null 不当 0', () => {
  const r = parseBoardRow(row())
  assert.equal(r.code, 'hangye_ZI65')
  assert.equal(r.net, 24051428175.16)
  assert.ok(Math.abs(r.pct - 3.36) < 1e-9)
  assert.deepEqual(r.leader, { code: '920953', name: '国子软件', pct: 22.91 })
  const blank = parseBoardRow(row({ inamount: '', netamount: '-', ts_name: '' }))
  assert.equal(blank.inflow, null)
  assert.equal(blank.net, null)
  assert.equal(blank.leader, null)
  assert.throws(() => parseBoardRow(row({ category: '' })), /不完整/)
})

test('整张列表：数量不足、代码重复都报错', () => {
  assert.throws(() => parseBoardList([row()], 'industry'), /数量异常/)
  const many = Array.from({ length: 100 }, (_, i) => row({ category: `hangye_Z${i}` }))
  assert.equal(parseBoardList(many, 'industry').length, 100)
  assert.throws(() => parseBoardList([...many, row({ category: 'hangye_Z0' })], 'industry'), /重复/)
})

test('历史：按日期升序、同日去重；before 当天及以后（盘中）丢弃', () => {
  const days = parseTrend([day('2026-12-22', 1e8, 0.1), day('2026-12-21', 2e8, 0.1), day('2026-12-18', -1e8, -0.05), day('bad', 1, 1)], { before: '2026-12-22' })
  assert.deepEqual(days.map(d => d.date), ['2026-12-18', '2026-12-21'])
  assert.equal(days[0].amount, 2e9)
})

test('节点树取完整名称', () => {
  const names = nodeNames([[['行业', [['软件和信息技术服务业', '', 'hangye_ZI65'], ['股权激励', '', 'gn_gqjl']], 'x']]])
  assert.equal(names.get('hangye_ZI65'), '软件和信息技术服务业')
  assert.equal(names.get('gn_gqjl'), '股权激励')
})

const trendsOf = (entries) => new Map(entries.map(([code, rows]) => [code, parseTrend(rows)]))

test('数据日取最常见的最后日期；停用分类（历史停在多年前）不计入覆盖', () => {
  const trends = trendsOf([
    ['a', [day('2026-12-21', 1e8, 0.1)]], ['b', [day('2026-12-21', 1e8, 0.1)]], ['c', [day('2026-12-18', 1e8, 0.1)]], ['old', [day('2020-06-30', 1e8, 0.1)]],
  ])
  assert.equal(latestDate(trends), '2026-12-21')
  assert.deepEqual(coverage(trends, '2026-12-21'), { active: 3, upToDate: 2 })
})

test('时间轴只取至少一半板块都有的日期', () => {
  const trends = trendsOf([
    ['a', [day('2026-12-18', 1, 0.1), day('2026-12-21', 1, 0.1)]],
    ['b', [day('2026-12-18', 1, 0.1), day('2026-12-21', 1, 0.1), day('2026-12-19', 1, 0.1)]],
    ['c', [day('2026-12-18', 1, 0.1), day('2026-12-21', 1, 0.1)]],
  ])
  assert.deepEqual(recentDates([trends], '2026-12-21'), ['2026-12-18', '2026-12-21'])
})

test('当日列表与历史核对：净流入对不上时不采用流入 / 流出 / 领涨股', () => {
  const rows = [parseBoardRow(row())]
  const same = trendsOf([['hangye_ZI65', [day('2026-12-21', 24051428175.16, 0.162274)]]])
  const other = trendsOf([['hangye_ZI65', [day('2026-12-21', 5e9, 0.05)]]])
  assert.equal(snapshotMatches(rows, same, '2026-12-21'), true)
  assert.equal(snapshotMatches(rows, other, '2026-12-21'), false)
})

test('组装：按日期对齐、缺日为 null、金额换成亿元、没有 asOf 当天数据的板块去掉、按当日净流入排序', () => {
  const rows = [parseBoardRow(row()), parseBoardRow(row({ category: 'hangye_ZC39', name: '计算机' })), parseBoardRow(row({ category: 'hangye_ZC5', name: '电子' }))]
  const trends = trendsOf([
    ['hangye_ZI65', [day('2026-12-18', -4.137e9, -0.0357, '-0.0128'), day('2026-12-21', 2.4051e10, 0.162274, '0.0336')]],
    ['hangye_ZC39', [day('2026-12-21', 3e10, 0.1)]],
    ['hangye_ZC5', [day('2020-06-30', 1e8, 0.1)]],
  ])
  const names = new Map([['hangye_ZI65', '软件和信息技术服务业']])
  const out = buildKind(rows, trends, names, ['2026-12-18', '2026-12-21'], '2026-12-21', true)
  assert.deepEqual(out.map(b => b.code), ['hangye_ZC39', 'hangye_ZI65'])
  const soft = out[1]
  assert.equal(soft.name, '软件和信息技术服务业')
  assert.deepEqual(soft.net, [-41.37, 240.51])
  assert.deepEqual(soft.pct, [-1.28, 3.36])
  assert.equal(soft.in, 824.91)
  assert.deepEqual(out[0].net, [null, 300])
  assert.equal(buildKind(rows, trends, names, ['2026-12-21'], '2026-12-21', false)[0].leader, null)
})

test('成交额异常放大的日子置空净流入与成交额；全无成交的板块去掉', () => {
  const s = [1, 1.2, 0.9, 1.1, 1, 300].map((a, i) => ({ date: `2026-12-1${i}`, net: a / 10, amount: a, pct: 1 }))
  const out = dropSpikes(s)
  assert.deepEqual(out.map(d => d.amount), [1, 1.2, 0.9, 1.1, 1, null])
  assert.equal(out[5].net, null)
  assert.equal(out[5].pct, 1)
  const rows = [parseBoardRow(row({ category: 'hangye_ZQ85', name: '社会工作', netamount: '0', ratioamount: '0' }))]
  const trends = trendsOf([['hangye_ZQ85', [day('2026-12-21', 0, 0)]]])
  assert.deepEqual(buildKind(rows, trends, new Map(), ['2026-12-21'], '2026-12-21', true), [])
})
