import test from 'node:test'
import assert from 'node:assert/strict'
import { weightedPe, medianOf } from './indexes.mjs'

test('加权 PE 是调和平均：总市值 ÷ 总盈利', () => {
  const rows = [{ mcap: 100, fwd: 10 }, { mcap: 100, fwd: 20 }]
  assert.ok(Math.abs(weightedPe(rows, 'fwd').pe - 200 / 15) < 1e-9)
})
test('亏损股按负盈利计入，缺失值不计入；覆盖率按市值算', () => {
  const rows = [{ mcap: 300, fwd: 15 }, { mcap: 100, fwd: null }, { mcap: 100, fwd: -5 }]
  const r = weightedPe(rows, 'fwd')
  // 总市值 400 ÷ 总盈利 (20 − 20) → 盈利为 0，无意义
  assert.equal(r, null)
  const r2 = weightedPe([{ mcap: 300, fwd: 10 }, { mcap: 100, fwd: -10 }, { mcap: 100, fwd: null }], 'fwd')
  // 400 ÷ (30 − 10) = 20，比剔除亏损股的 10 高
  assert.equal(r2.pe, 20); assert.equal(r2.count, 2); assert.equal(r2.losers, 1); assert.equal(r2.covered, 0.8)
})
test('没有可用 PE 返回 null；中位数忽略亏损股', () => {
  assert.equal(weightedPe([{ mcap: 1, fwd: null }], 'fwd'), null)
  assert.equal(medianOf([{ fwd: 10 }, { fwd: 30 }, { fwd: -1 }, { fwd: 20 }], 'fwd'), 20)
})

import { setRef } from './indexes.mjs'
test('导入长历史：按日期排序、丢弃无效行，并标记为手动导入', () => {
  const snap = { indexes: { hsi: { ref: { source: 'old', points: [] } } } }
  const rows = Array.from({ length: 30 }, (_, i) => [`2010-${String((i % 12) + 1).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`.slice(0, 10), String(10 + i)])
  rows.push(['垃圾', 'x'], ['2020-01-01', '-3'])
  setRef(snap, 'hsi', rows, '某来源', 'trailing')
  const r = snap.indexes.hsi.ref
  assert.equal(r.points.length, 30); assert.equal(r.manual, true); assert.equal(r.kind, 'trailing')
  assert.ok(r.points.every((p, i, a) => !i || a[i - 1][0] <= p[0]))
})
test('导入数据不足 24 行时报错', () => {
  assert.throws(() => setRef({ indexes: { hsi: {} } }, 'hsi', [['2020-01-01', '10']], 's'), /不足 24/)
})

import { weeklyPoints, parseHomOwnBody, fetchHistoryOfMarket, scrubWeeklyJumps } from './indexes.mjs'
test('日度 PE 按周压缩：每周留最后一个交易日', () => {
  const rows = [['2026-09-28', 10], ['2026-09-29', 11], ['2026-10-02', 12], ['2026-10-05', 13]]
  assert.deepEqual(weeklyPoints(rows), [['2026-10-02', 12], ['2026-10-05', 13]])
})
test('周度跳变：单周大跌次周反弹则丢掉尖刺周', () => {
  const { points, warnings } = scrubWeeklyJumps([
    ['2026-11-13', 18.09],
    ['2026-11-20', 15.98],
    ['2026-11-27', 17.43],
  ])
  assert.deepEqual(points.map(p => p[0]), ['2026-11-13', '2026-11-27'])
  assert.match(warnings[0], /2026-11-20/)
})
test('forwardOwn 按周取末值并记录许可证例外；不再拉取授权 forward', async () => {
  const daily = Array.from({ length: 20 }, (_, i) => ({ date: `2026-08-${String(5 + i).padStart(2, '0')}`, value: 20 - i * 0.05 }))
  const own = parseHomOwnBody({
    forwardOwn: daily,
    forward: [{ date: '1990-06-29', value: 14 }],
    _license: 'Data: CC BY 4.0',
    _license_exceptions: { forward: 'Licensed terminal series: display only' },
    source: { forwardOwnMethod: 'FY1/FY2 blend' },
    updated: '2026-11-28',
  }, { pickOwn: d => d.forwardOwn, cap: 60 })
  assert.ok(own.points.length >= 2)
  assert.equal(own.from, '2026-08-05')
  assert.match(own.licenseException, /display only/)
  assert.equal(own.method, 'FY1/FY2 blend')
  await assert.rejects(() => fetchHistoryOfMarket('spx'), /停发/)
})

import { dedupeShareClasses, setFpe, yahooSymbol } from './indexes.mjs'
test('多类股只留主类，其余记在 alsoListed', () => {
  const rows = [{ code: 'GOOG', mcap: 3349 }, { code: 'AAPL', mcap: 4000 }, { code: 'GOOGL', mcap: 3380 }, { code: 'NWS', mcap: 15 }]
  const out = dedupeShareClasses(rows)
  assert.deepEqual(out.map(r => r.code), ['AAPL', 'GOOGL', 'NWS'])
  assert.deepEqual(out.find(r => r.code === 'GOOGL').alsoListed, ['GOOG'])
  assert.equal(out.find(r => r.code === 'NWS').alsoListed, undefined)
})
test('雅虎代码：多类股点号换连字符，A 股港股不动', () => {
  assert.equal(yahooSymbol('BRK.B'), 'BRK-B')
  assert.equal(yahooSymbol('BF.B'), 'BF-B')
  assert.equal(yahooSymbol('600519.SS'), '600519.SS')
  assert.equal(yahooSymbol('0700.HK'), '0700.HK')
  assert.equal(yahooSymbol('AAPL'), 'AAPL')
})
test('有成分股名单的指数不接受手动 Forward PE，自动汇总标记来源', () => {
  const snap = { indexes: { spx: { name: '标普 500', fpe: [] }, hsi: { name: '恒生指数', fpe: [] } } }
  assert.throws(() => setFpe(snap, 'spx', 22, '2026-11-15'), /不接受手动录入/)
  setFpe(snap, 'spx', 21.5, '2026-11-15', 'members')
  assert.deepEqual(snap.indexes.spx.fpe, [['2026-11-01', 21.5]]); assert.equal(snap.indexes.spx.fpeSource, 'members')
  setFpe(snap, 'hsi', 11, '2026-11-15')
  assert.equal(snap.indexes.hsi.fpeSource, 'manual')
})
