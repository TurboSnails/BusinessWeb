import test from 'node:test'
import assert from 'node:assert/strict'
import { siblisMonthEnd, indexClosedDay, settleMonthly, weightedPe, medianOf, parseMonthly, parseHomTrailingBody, parseHomYearEndBody } from './indexes.mjs'
import { yahooBarDate } from '../scripts/lib/yahoo-bar-date.mjs'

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

import { weeklyPoints, parseHomOwnBody, fetchHistoryOfMarket, scrubWeeklyJumps, sharedWeeklyJumpDates } from './indexes.mjs'
test('日度 PE 按周压缩：每周留最后一个交易日', () => {
  const rows = [['2026-09-28', 10], ['2026-09-29', 11], ['2026-10-02', 12], ['2026-10-05', 13]]
  assert.deepEqual(weeklyPoints(rows), [['2026-10-02', 12], ['2026-10-05', 13]])
})
test('周度跳变：缺省剔除全部候选；onlyDates 限制时只丢交集日', () => {
  const spike = [
    ['2026-11-13', 18.09],
    ['2026-11-20', 15.98],
    ['2026-11-27', 17.43],
  ]
  const all = scrubWeeklyJumps(spike)
  assert.deepEqual(all.points.map(p => p[0]), ['2026-11-13', '2026-11-27'])
  assert.match(all.warnings[0], /2026-11-20/)
  const keep = scrubWeeklyJumps(spike, { onlyDates: new Set() })
  assert.deepEqual(keep.points.map(p => p[0]), ['2026-11-13', '2026-11-20', '2026-11-27'])
  assert.equal(keep.warnings.length, 0)
})
test('三指数齐跳才进共享剔除集；sox 独跳 11-06 不进', () => {
  const spx = [['2026-10-30', 18.19], ['2026-11-06', 17.52], ['2026-11-13', 18.09], ['2026-11-20', 15.98], ['2026-11-27', 17.43]]
  const ndx = [['2026-10-30', 19.48], ['2026-11-06', 18.07], ['2026-11-13', 18.86], ['2026-11-20', 16.42], ['2026-11-27', 18.08]]
  const sox = [['2026-10-30', 15.76], ['2026-11-06', 13.22], ['2026-11-13', 14.4], ['2026-11-20', 11.69], ['2026-11-27', 12.86]]
  const shared = sharedWeeklyJumpDates([spx, ndx, sox])
  assert.deepEqual([...shared].sort(), ['2026-11-20'])
  const scrubbed = scrubWeeklyJumps(sox, { onlyDates: shared })
  assert.deepEqual(scrubbed.points.map(p => p[0]), ['2026-10-30', '2026-11-06', '2026-11-13', '2026-11-27'])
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

// 雅虎月线时间戳 = 交易所当地当月 1 日 00:00（下面的时间戳取自 2026-12-01 实际返回）
const chart = (meta, timestamp, close) => ({ chart: { result: [{ meta, timestamp, indicators: { quote: [{ close }] } }] } })
test('月线日期按交易所当地时间：恒指 00:00 HKT 的 1 日不再标成上月月末', () => {
  const hk = { symbol: '^HSI', gmtoffset: 28800, exchangeTimezoneName: 'Asia/Hong_Kong', regularMarketTime: 1796026118 }
  // 1790784000 = 2026-09-30T16:00Z = 2026-10-01 00:00 HKT；1793462400 = 2026-11-01 00:00 HKT；最后一根 12 月尚无收盘
  const r = parseMonthly(chart(hk, [1790784000, 1793462400, 1796054400], [23294.419921875, 22694.76953125, null]))
  assert.deepEqual(r.rows, [['2026-10-01', 23294.42], ['2026-11-01', 22694.77]])
  assert.equal(r.latestDate, '2026-11-30')
  // 只有 gmtoffset、没有时区名时按偏移换算
  assert.deepEqual(parseMonthly(chart({ gmtoffset: 28800 }, [1793462400], [1])).rows, [['2026-11-01', 1]])
})
test('月线日期按交易所当地时间：美股 00:00 纽约（夏令时与冬令时）及末尾当日最新价', () => {
  const us = { symbol: '^GSPC', gmtoffset: -18000, exchangeTimezoneName: 'America/New_York', regularMarketTime: 1796074890 }
  // 1790827200 = 2026-10-01T04:00Z（EDT）；1793505600 = 2026-11-01T04:00Z；1796074890 = 2026-11-30 16:41 EST（当日最新价）
  const r = parseMonthly(chart(us, [1790827200, 1793505600, 1796074890], [7580.06982421875, 7297.490234375, 7344.72998046875]))
  assert.deepEqual(r.rows, [['2026-10-01', 7580.07], ['2026-11-01', 7297.49], ['2026-11-30', 7344.73]])
  assert.equal(r.latestDate, '2026-11-30')
  // 1764565200 = 2025-12-01T05:00Z（EST）
  assert.deepEqual(parseMonthly(chart(us, [1764565200], [6845.5])).rows, [['2025-12-01', 6845.5]])
})
test('yahooBarDate：外汇按伦敦夏令时取日期；没有 meta 时按 UTC；未知时区退回 gmtoffset', () => {
  // HKD=X 日线 1783897200 = 2026-07-12T23:00Z = 伦敦 2026-07-13 00:00（BST）
  assert.equal(yahooBarDate(1783897200, { gmtoffset: 0, exchangeTimezoneName: 'Europe/London' }), '2026-07-13')
  assert.equal(yahooBarDate(1783897200, undefined), '2026-07-12')
  assert.equal(yahooBarDate(1783897200, { exchangeTimezoneName: 'Not/AZone', gmtoffset: 3600 }), '2026-07-13')
})

test('HoM 纳指滚动 PE：按周取末值、丢弃无效行，覆盖率换成比例', () => {
  const days = ['2026-05-11', '2026-05-15', '2026-05-18', '2026-05-22', '2026-05-26', '2026-06-01', '2026-06-05']
  const body = { updated: '2026-06-05', current: { trailingCoverage: 87.98 },
    trailing: [...days.map((date, i) => ({ date, value: 30 + i })), { date: 'bad', value: 1 }, { date: '2026-06-02', value: -3 }] }
  const r = parseHomTrailingBody(body)
  assert.deepEqual(r.points, [['2026-05-15', 31], ['2026-05-22', 33], ['2026-05-26', 34], ['2026-06-05', 36]])
  assert.equal(r.coverage, 0.88)
  assert.throws(() => parseHomTrailingBody({ trailing: [] }), /不足/)
})

test('HoM 纳指年末远期 PE：年份标在 12-31，样本过少报错', () => {
  const series = Array.from({ length: 12 }, (_, i) => ({ year: 2014 + i, endingPE: 15 + i }))
  const r = parseHomYearEndBody({ series: [...series, { year: 2026, endingPE: null }] })
  assert.equal(r.points.length, 12)
  assert.deepEqual(r.points[0], ['2014-12-31', 15])
  assert.throws(() => parseHomYearEndBody({ series: series.slice(0, 5) }), /不足/)
})

test('盘中取数：指数只用已收盘的价，A 股、港股、美股各按自己的收盘时间', () => {
  const morning = new Date('2026-12-23T02:40:00Z') // 北京 10:40，A 股港股盘中，美东 22 日晚
  assert.equal(indexClosedDay('000300.SS', morning), '2026-12-22')
  assert.equal(indexClosedDay('^HSI', morning), '2026-12-22')
  assert.equal(indexClosedDay('^GSPC', morning), '2026-12-22')
  assert.equal(indexClosedDay('000300.SS', new Date('2026-12-23T07:40:00Z')), '2026-12-23')
})
test('月线末行是盘中价时换成最近收盘；已收盘的原样保留', () => {
  const rows = [['2026-11-30', 4114.32], ['2026-12-23', 3964.47]]
  const daily = [['2026-12-21', 3990], ['2026-12-22', 3956.55], ['2026-12-23', 3964.47]]
  assert.deepEqual(settleMonthly(rows, null, '2026-12-22', daily), { rows: [['2026-11-30', 4114.32], ['2026-12-22', 3956.55]], latest: { date: '2026-12-22', value: 3956.55 } })
  assert.deepEqual(settleMonthly(rows, null, '2026-12-23', []), { rows, latest: { date: '2026-12-23', value: 3964.47 } })
  // 新月第一个交易日盘中：不写新月，最新收盘是上月最后一天
  assert.deepEqual(settleMonthly([['2026-12-31', 4000], ['2027-01-04', 4050]], null, '2026-12-31', [['2026-12-31', 4000], ['2027-01-04', 4050]]), { rows: [['2026-12-31', 4000]], latest: { date: '2026-12-31', value: 4000 } })
  // 来源漏了 12-22：上次存过就沿用，没存过退到 12-21；上次存的若是当天盘中价则不用
  assert.equal(settleMonthly(rows, null, '2026-12-22', daily.slice(0, 1), { date: '2026-12-22', value: 3956.55 }).latest.value, 3956.55)
  assert.equal(settleMonthly(rows, null, '2026-12-22', daily.slice(0, 1), { date: '2026-12-23', value: 3964.47 }).latest.value, 3990)
  assert.throws(() => settleMonthly(rows, null, '2026-12-22', []), /找不到最近一个收盘价/)
})

test('Siblis 取同月预测列，拒绝日期不符或列缺失', () => {
  const row = (name, fwd) => `<tr><th><em>${name}</em></th><td class="n now"><span>99</span></td><td class="n now sep"><span>${fwd}</span></td></tr>`
  const html = `"temporalCoverage":"1980-01-31/2026-11-30"<table><thead>Trailing P/E Forward P/E<th class="n sep">Nov 2026</th></thead>${row('Hang Seng Index', 9.55)}${row('SSE Composite Index', 12.46)}</table>`
  assert.deepEqual(siblisMonthEnd(html), { hsi: ['2026-11-30', 9.55], sse: ['2026-11-30', 12.46] })
  assert.throws(() => siblisMonthEnd(html.replace('Nov 2026', 'Nov 2025')))
  assert.throws(() => siblisMonthEnd(html.replace('9.55', '—')))
})
