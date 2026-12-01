// 美银临界压力信号复刻（scripts/lib/stress-signal.mjs）的快速单元测试：小规模合成数据，不联网、不读原始文件。
// 与 Python 参考实现的逐日核对见 docs/research/bofa-css-2026-12-01/parity.mjs（本机跑，不进 CI）。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { envelopeFor } from './lib/dataset-specs.mjs'
import {
  COMPONENTS, SINCE, weeklyHistory, alignToAxis, buildForward, buildPayload, computeStressSignal, episodesOf, expandingStd, expandingZ,
  forwardReturn, forwardViolations, tenMonthTrendOk, parseCboeCsv, parseFredCsv, parseOfrCsv, parseYahooChart, realizedVol, rollingStd, shareSeries,
} from './lib/stress-signal.mjs'

const close = (a, b, eps = 1e-12) => assert.ok(Math.abs(a - b) <= eps, `${a} ≠ ${b}`)

/** 从 start 起连续 n 个工作日 */
function weekdays(start, n) {
  const out = []
  let t = Date.parse(`${start}T00:00:00Z`)
  while (out.length < n) {
    const d = new Date(t)
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) out.push(d.toISOString().slice(0, 10))
    t += 864e5
  }
  return out
}

test('解析：FRED 跳过 "." 与空值；CBOE 按列名取值、找不到取最后一列；OFR 取总指数', () => {
  assert.deepEqual(parseFredCsv('observation_date,DGS10\n2026-11-25,4.01\n2026-11-26,.\n2026-11-27,\n2026-11-30,4.05\n'), { d: ['2026-11-25', '2026-11-30'], v: [4.01, 4.05] })
  assert.throws(() => parseFredCsv('<html>'), /表头/)
  assert.deepEqual(parseCboeCsv('DATE,OPEN,HIGH,LOW,CLOSE\n11/25/2026,1,2,0.5,17.5\n11/27/2026,1,2,0.5,16\n'), { d: ['2026-11-25', '2026-11-27'], v: [17.5, 16] })
  assert.deepEqual(parseCboeCsv('DATE,SKEW\n11/27/2026,145.9\n', 'SKEW'), { d: ['2026-11-27'], v: [145.9] })
  assert.deepEqual(parseCboeCsv('DATE,X\n11/27/2026,3\n', 'NOPE').v, [3])
  assert.deepEqual(parseOfrCsv('Date,OFR FSI,Credit\n2026-11-25,-1.1,0.2\n2026-11-26,-1.126,0.1\n'), { d: ['2026-11-25', '2026-11-26'], v: [-1.1, -1.126] })
})

test('Yahoo：按交易所时区取日期，跳过 null 与周末，同日取后者；给 now 时丢掉当地 17 点前的当天 K 线', () => {
  const ts = iso => Date.parse(iso) / 1000
  const body = {
    chart: {
      result: [{
        meta: { exchangeTimezoneName: 'America/New_York' },
        timestamp: [ts('2026-11-25T05:00:00Z'), ts('2026-11-27T14:30:00Z'), ts('2026-11-29T05:00:00Z'), ts('2026-11-30T05:00:00Z'), ts('2026-11-30T20:00:00Z'), ts('2026-12-01T15:00:00Z')],
        indicators: { quote: [{ close: [1, 2, 9, 3, 4, 5] }], adjclose: [{ adjclose: [0.5, null, 9, 1.5, 2, 2.5] }] },
      }],
    },
  }
  assert.deepEqual(parseYahooChart(body), { d: ['2026-11-25', '2026-11-27', '2026-11-30', '2026-12-01'], v: [1, 2, 4, 5] })
  assert.deepEqual(parseYahooChart(body, { adj: true }).v, [0.5, 2, 2.5])
  // 纽约 12-01 16:00：当天未收盘，丢掉；17 点后保留
  assert.deepEqual(parseYahooChart(body, { now: new Date('2026-12-01T21:00:00Z') }).d.at(-1), '2026-11-30')
  assert.deepEqual(parseYahooChart(body, { now: new Date('2026-12-01T22:30:00Z') }).d.at(-1), '2026-12-01')
})

test('滚动标准差与已实现波动：窗口内全为有效值才给值，样本标准差', () => {
  const s = rollingStd([NaN, 1, 2, 3, 4], 3)
  assert.ok(Number.isNaN(s[2]))
  close(s[3], 1)
  close(s[4], 1)
  const px = { d: weekdays('2026-01-01', 23), v: Array.from({ length: 23 }, (_, i) => 100 * Math.exp(0.01 * i * (i % 2 ? 1 : -1))) }
  const rv = realizedVol(px)
  assert.equal(rv.d.length, 2) // 前 21 个（含首日无收益）没有值
  const r = px.v.map((v, i) => (i ? Math.log(v) - Math.log(px.v[i - 1]) : NaN)).slice(1, 22)
  const m = r.reduce((a, b) => a + b, 0) / 21
  close(rv.v[0], Math.sqrt(r.reduce((a, b) => a + (b - m) ** 2, 0) / 20) * Math.sqrt(252) * 100, 1e-9)
})

test('对齐：沿用最近读数最多 5 个主轴交易日；源日期不在主轴上时按下一主轴日起算', () => {
  const axis = weekdays('2026-11-02', 10) // 11-02 … 11-13
  const s = { d: ['2026-11-01', '2026-11-03'], v: [1, 2] } // 11-01 是周日
  const a = alignToAxis(s, axis)
  assert.equal(a[0], 1)
  assert.deepEqual(Array.from(a.slice(1, 7)), [2, 2, 2, 2, 2, 2]) // 11-03 起，到第 5 个主轴日后（11-10）仍有
  assert.ok(Number.isNaN(a[7])) // 11-11：离 11-03 已 6 个主轴日
  const late = alignToAxis({ d: ['2026-11-07'], v: [5] }, axis) // 周六的读数从 11-09 起算
  assert.ok(Number.isNaN(late[4]))
  assert.equal(late[9], 5) // 11-13 距 11-09 4 个主轴日
  assert.ok(alignToAxis({ d: ['2026-11-20'], v: [1] }, axis).every(Number.isNaN))
})

test('扩张 z 分数：满 minObs 个有效读数才给值，均值与样本标准差含当天；缺值行为 NaN', () => {
  const col = Float64Array.from([1, 2, NaN, 3, 4])
  const z = expandingZ(col, 3)
  assert.ok(Number.isNaN(z[1]) && Number.isNaN(z[2]))
  close(z[3], (3 - 2) / 1)
  const m = 2.5
  close(z[4], (4 - m) / Math.sqrt(((1 - m) ** 2 + (2 - m) ** 2 + (3 - m) ** 2 + (4 - m) ** 2) / 3))
  const sd = expandingStd(Float64Array.from([1, NaN, 3]), 2)
  assert.ok(Number.isNaN(sd[0]))
  assert.ok(Number.isNaN(sd[1])) // 只有 1 个有效值
  close(sd[2], Math.SQRT2)
})

test('计数：Δ10 > 0.5 计命中，share = 命中 ÷ 有读数的分项，少于 8 个分项不给读数', () => {
  const len = 12
  const mk = (z0, z11) => { const a = new Float64Array(len).fill(NaN); a[1] = z0; a[11] = z11; return a }
  const cols = [mk(0, 0.6), mk(0, 0.5), mk(0, 1), mk(1, 0), mk(0, 0), mk(0, 0), mk(0, 0), mk(0, 0), mk(NaN, 3)]
  const { share, n, hit } = shareSeries(cols)
  assert.equal(n[11], 8)
  close(share[11], 2 / 8) // 0.6、1 命中；0.5 不算（严格大于）
  assert.equal(hit[0][11], 1)
  assert.equal(hit[1][11], 0)
  const few = shareSeries(cols.slice(0, 7))
  assert.ok(Number.isNaN(few.share[11]))
  assert.equal(few.n[11], 7)
})

test('信号区间：过去 10 天内触发过算开启，最短 10 天；数据末仍开启时结束为 null', () => {
  const trig = new Array(40).fill(false)
  trig[2] = true
  trig[8] = true // 同一区间内再触发，顺延
  trig[35] = true
  const { on, eps } = episodesOf(trig)
  assert.deepEqual(eps, [[2, 17], [35, null]])
  assert.equal(on[17], 1)
  assert.equal(on[18], 0)
})

/** 合成主计算结果：axis、acwi、share、trig、eps 足够给 buildForward / buildPayload 用 */
function fakeRes({ days = 120, from = '2026-10-01', trigAt = [] } = {}) {
  const axis = weekdays(from, days)
  const share = new Float64Array(days).fill(0.1)
  const trig = new Array(days).fill(false)
  for (const d of trigAt) { const i = axis.indexOf(d); share[i] = 0.45; trig[i] = true }
  const { on, eps } = episodesOf(trig)
  const k = COMPONENTS.length
  return {
    axis, acwi: axis.map((_, i) => 100 + i), share, trig, on, eps,
    n: new Int32Array(days).fill(21),
    hit: Array.from({ length: k }, (_, j) => Uint8Array.from(axis, (_, i) => (trig[i] && j < 9 ? 1 : 0))),
    z: Array.from({ length: k }, () => new Float64Array(days).fill(0)),
    components: COMPONENTS.map(c => ({ ...c, series: { d: axis, v: [] } })),
    ofr: null,
  }
}

test('前推记录：起点后的新信号首见即记，满 21 / 63 日后补收益；已有记录不重复、不改写', () => {
  const before = fakeRes({ trigAt: ['2026-11-10', '2026-12-04'], days: 70 })
  const rows = buildForward([], before, '2026-12-23')
  assert.equal(rows.length, 1) // 11-10 在起点前，不记
  assert.equal(rows[0].start, '2026-12-04')
  assert.equal(rows[0].seenOn, '2026-12-23')
  assert.equal(rows[0].entry, '2026-12-07')
  assert.equal(rows[0].hits.length, 9)
  assert.equal(rows[0].r63, null)
  const i = before.axis.indexOf('2026-12-04')
  assert.equal(rows[0].r21, Number(forwardReturn(before.acwi, i, 21).toFixed(6)))

  // 之后重算时信号开始日前移一天（数据更新）：落在已有记录附近，不重复记；收益满期后补上，旧字段不变
  const later = fakeRes({ trigAt: ['2026-12-03', '2026-12-04'], days: 120 })
  const next = buildForward(rows, later, '2027-03-15')
  assert.equal(next.length, 1)
  assert.equal(next[0].seenOn, '2026-12-23')
  assert.ok(next[0].r63 !== null)
  assert.deepEqual(forwardViolations(rows, next), [])
  assert.deepEqual(forwardViolations(rows, []), ['forward 2026-12-04 被删除'])
  assert.deepEqual(forwardViolations(next, [{ ...next[0], r21: 0.5 }]), ['forward 2026-12-04.r21'])
  assert.equal(SINCE, '2026-12-01')
})

test('载荷：最新读数、上次触发、近一年读数与外壳（来源失败标 partial）', () => {
  const res = fakeRes({ trigAt: ['2026-10-15'], days: 300, from: '2025-12-01' })
  const payload = buildPayload({ res, previous: null, generatedAt: '2026-12-01T00:00:00.000Z', sources: [{ id: 'fred:DGS10', ok: true, last: '2026-11-27' }] })
  assert.equal(payload.latest.date, res.axis.at(-1))
  assert.equal(payload.latest.share, 0.1)
  assert.equal(payload.latest.on, false)
  assert.deepEqual(payload.lastTrigger, { date: '2026-10-15', start: '2026-10-15', share: 0.45 })
  assert.equal(payload.recent.length, 260)
  assert.deepEqual(payload.episodes, [['2026-10-15', res.axis[res.axis.indexOf('2026-10-15') + 9]]])
  const env = envelopeFor('public/data/stress-signal.json', payload)
  assert.deepEqual([env.asOf, env.calendar, env.frequency, env.expectedLagDays, env.status], [res.axis.at(-1), 'us', 'daily', 3, 'complete'])
  const partial = envelopeFor('public/data/stress-signal.json', { ...payload, sources: [{ id: 'fred:DGS10', ok: false, last: null, error: 'HTTP 500' }] })
  assert.equal(partial.status, 'partial')
})

test('周度长历史：按自然周取周内最高 share、周末 ACWI 收盘、周内是否开启过', () => {
  const res = fakeRes({ trigAt: ['2026-10-14'], days: 15, from: '2026-10-05' })
  const rows = weeklyHistory(res, '2026-10-01')
  assert.deepEqual(rows.map(r => r[0]), ['2026-10-09', '2026-10-16', '2026-10-23'])
  assert.deepEqual(rows.map(r => r[1]), [0.1, 0.45, 0.1])
  assert.deepEqual(rows.map(r => r[2]), [104, 109, 114])
  assert.deepEqual(rows.map(r => r[3]), [0, 1, 1])
  assert.deepEqual(weeklyHistory(res, '2026-10-12')[0][0], '2026-10-16')
})

test('主计算：缺 ACWI 直接报错；缺某个来源时相关分项记 failed，其余照常', () => {
  assert.throws(() => computeStressSignal({ yahoo: {}, fred: {}, cboe: {}, ofr: null }), /ACWI/)
  const axis = weekdays('1988-01-04', 700)
  const series = (seed) => ({ d: axis, v: axis.map((_, i) => 100 + 10 * Math.sin(i / (7 + seed)) + i * 0.01) })
  const res = computeStressSignal({ yahoo: { acwi: series(0), vix: series(1), vix3m: series(2) }, fred: {}, cboe: { VIX: series(3), SKEW: series(4) }, ofr: null })
  const byId = Object.fromEntries(res.components.map(c => [c.id, c]))
  assert.equal(byId.R2.series, null)
  assert.deepEqual(byId.C2.missingSources, ['fred:BAA10Y', 'fred:AAA10Y'])
  assert.ok(byId.S2.series && byId.R1.series)
  // 只有 3 个分项有读数：不足 8 个，全部为 NaN
  assert.ok(Array.from(res.share).every(Number.isNaN))
  assert.equal(res.ofr, null)
})

test('仓库里的 stress-signal.json：外壳合规，读数与规则自洽，不进评分', () => {
  const body = JSON.parse(readFileSync(new URL('../public/data/stress-signal.json', import.meta.url), 'utf8'))
  assert.equal(body.asOf, body.latest.date)
  assert.equal(body.rule.threshold, 0.4)
  assert.equal(body.latest.on, body.recent.at(-1)[2] === 1)
  assert.equal(body.latest.hits, body.latest.hitNames.length)
  assert.ok(body.latest.n >= 8)
  assert.ok(Math.abs(body.latest.share - body.latest.hits / body.latest.n) < 1e-4)
  assert.ok(body.episodes.length >= 40)
  assert.ok(body.history.length > 1800 && body.history[0][0] >= '1990-01-01')
  assert.equal(body.history.at(-1)[0], body.latest.date)
  assert.ok(body.forward.every(r => r.start >= body.since))
})

test('L-121 V2 十个月均线：上月月均价对最近 10 个完整月平均；不足 10 个月为 null', () => {
  const axis = weekdays('2025-01-01', 290) // 约 13 个多月
  const rising = axis.map((_, i) => 100 + i)
  const falling = axis.map((_, i) => 400 - i)
  const last = axis.length - 1
  assert.equal(tenMonthTrendOk(axis, rising, last), true)
  assert.equal(tenMonthTrendOk(axis, falling, last), false)
  assert.equal(tenMonthTrendOk(axis, rising, 150), null) // 2025-08 只有 7 个完整月
  // 同月内不同日结果相同（只看完整月）
  const lastMonth = axis[last].slice(0, 7)
  const first = axis.findIndex(d => d.startsWith(lastMonth))
  assert.equal(tenMonthTrendOk(axis, falling, first), tenMonthTrendOk(axis, falling, last))
})

test('forward 行带 trendOk，冻结后被改写会报', () => {
  const prev = [{ start: '2027-01-05', seenOn: '2027-01-05', share: 0.41, n: 21, hits: [], entry: '2027-01-06', trendOk: true, r21: null, r63: null }]
  const next = [{ ...prev[0], trendOk: false }]
  assert.deepEqual(forwardViolations(prev, next), ['forward 2027-01-05.trendOk'])
})
