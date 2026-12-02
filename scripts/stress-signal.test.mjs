// 美银临界压力信号复刻（scripts/lib/stress-signal.mjs）的快速单元测试：小规模合成数据，不联网、不读原始文件。
// 与 Python 参考实现的逐日核对见 docs/research/bofa-css-2026-12-01/parity.mjs（本机跑，不进 CI）。
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { envelopeFor } from './lib/dataset-specs.mjs'
import {
  COMPONENTS, SINCE, weeklyHistory, alignToAxis, buildForward, buildPayload, computeStressSignal, episodesOf, expandingStd, expandingZ,
  forwardReturn, forwardViolations, tenMonthTrendOk, parseCboeCsv, parseFredCsv, parseOfrCsv, parseYahooChart, realizedVol, rollingStd, shareSeries,
} from './lib/stress-signal.mjs'
import {
  ESTR_TO_EONIA, ICI_LAG_DAYS, V2_COMPONENTS, buildV2Payload, computeStressSignalV2, moneyFundFlowV2, parseBundesbankCsv, parseEcbCsv,
  parseIciRetail, parseStoxxTxt, shareFromDelta,
} from './lib/stress-signal.mjs'
import { excelSerialToIso, readXls } from './lib/xls-lite.mjs'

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
  // 分项明细：没有原始列时读数为 null，z 与 10 日变化照常给
  assert.deepEqual(['v', 'v10', 'z', 'dz'].map(f => payload.components[0][f]), [null, null, 0, 0])
  const last = res.axis.length - 1
  const cols = res.components.map(() => new Float64Array(res.axis.length).fill(20))
  cols[0][last] = 25.123456
  const z = res.z.map(col => col.slice())
  z[0][last] = 1.2345
  z[0][last - 10] = 0.5
  const withCols = buildPayload({ res: { ...res, cols, z }, generatedAt: '2026-12-01T00:00:00.000Z' })
  assert.deepEqual(['v', 'v10', 'z', 'dz'].map(f => withCols.components[0][f]), [25.1235, 20, 1.23, 0.73])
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
  // 扩充版 v2（L-124，参考读数）：与 v1 同一天、28 项、读数自洽
  assert.ok(body.v2, '缺 v2')
  assert.equal(body.v2.latest.date, body.latest.date)
  assert.equal(body.v2.rule.components, 28)
  assert.equal(body.v2.components.length, 28)
  assert.equal(body.v2.latest.hits, body.v2.latest.hitNames.length)
  assert.ok(body.v2.latest.n >= 8)
  assert.ok(Math.abs(body.v2.latest.share - body.v2.latest.hits / body.v2.latest.n) < 1e-4)
  assert.equal(body.v2.history.at(-1)[0], body.latest.date)
  assert.ok(body.v2.episodes.length >= 40)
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

// ================================================================ 扩充版 v2（L-124）

// ---- FIXTURE START
/** 确定性的合成输入：所有 v1 来源（可选 v2 来源），约 900 个工作日，第 760 天起一段压力冲击 */
function fixtureSrc({ withV2 = false } = {}) {
  const axis = []
  for (let t = Date.parse('1988-01-04T00:00:00Z'); axis.length < 900; t += 864e5) {
    const d = new Date(t)
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) axis.push(d.toISOString().slice(0, 10))
  }
  let seed = 20261201
  const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 - 0.5 }
  const shock = i => (i >= 760 && i < 790 ? (i - 760) / 30 : i >= 790 && i < 820 ? (820 - i) / 30 : 0)
  /** 价格类：几何随机游走，冲击期波动放大、价格下跌 */
  const price = (base, vol, sign = -1) => {
    let p = base
    return { d: axis, v: axis.map((_, i) => { p *= Math.exp(vol * (1 + 4 * shock(i)) * rand() * 2 + sign * 0.004 * shock(i)); return Number(p.toFixed(6)) }) }
  }
  /** 水平类：均值回复，冲击期抬升 */
  const level = (base, amp, up) => ({ d: axis, v: axis.map((_, i) => Number((base + amp * Math.sin(i / 37) + amp * 0.3 * rand() + up * shock(i)).toFixed(6))) })
  const src = {
    yahoo: {
      acwi: price(100, 0.008), n225: price(20000, 0.012), hsi: price(9000, 0.013), ftse: price(1800, 0.009), gdaxi: price(1000, 0.011),
      gold: price(400, 0.009, 1), copper: price(1, 0.012), eem: price(30, 0.014), vwehx: price(7, 0.003), vfitx: price(10, 0.002, 1),
      vix: level(18, 3, 25), vix3m: level(20, 2, 12),
    },
    fred: {
      DGS10: level(8, 0.4, 0.8), DEXJPUS: price(130, 0.006), DEXUSEU: price(1.1, 0.005), DEXUSUK: price(1.6, 0.005), DCOILWTICO: price(18, 0.02),
      BAA10Y: level(2, 0.2, 1.5), AAA10Y: level(1, 0.1, 0.4), TEDRATE: level(0.6, 0.1, 1), DTB3: level(6, 0.3, -1), DCPF3M: level(6.4, 0.3, 0.2),
      DFF: level(6.5, 0.3, 0), DEXUSAL: price(0.7, 0.007), WRMFNS: price(300, 0.004, 1),
    },
    cboe: { VIX: level(18, 3, 25), SKEW: level(120, 4, 10) },
    ofr: level(0, 0.5, 4),
  }
  if (withV2) {
    src.v2 = {
      yahoo: { move: level(100, 10, 60), nkvi: level(22, 3, 20) },
      cboe: { OVX: level(35, 5, 30), GVZ: level(18, 2, 10), VXEEM: level(25, 3, 20), VXFXI: level(28, 3, 20) },
      stoxx: level(22, 3, 25), bbk: level(6, 0.3, 0.6),
      ecb: { yc10all: level(5, 0.3, 1.2), yc10aaa: level(4.5, 0.3, 0.1), yc3maaa: level(3, 0.2, -0.8), eonia: level(3.2, 0.2, 0), estr: null },
      ici: { d: axis.filter((_, i) => i % 5 === 2), v: axis.filter((_, i) => i % 5 === 2).map((_, k) => 2800000 + 1000 * k) },
    }
  }
  return src
}
// ---- FIXTURE END

/** 冻结提交 19a080528 的 v1 代码对 fixtureSrc() 的 buildPayload 输出（JSON.stringify）的 sha256：v1 逐字节不变 */
const V1_GOLDEN_SHA256 = '357757a11f9fab0a5f65ab69944cbf67723bd2052b7a261e05f21c1ecbc27483'
const v1Payload = src => buildPayload({ res: computeStressSignal(src), previous: null, sources: [], generatedAt: '2026-12-01T00:00:00.000Z' })
/** 冻结比对只看原有字段：分项明细（v、v10、z、dz，页面折叠区用）是后加的，先剥掉再算哈希 */
const DETAIL_FIELDS = ['v', 'v10', 'z', 'dz']
const frozenView = obj => (obj?.components ? { ...obj, components: obj.components.map(c => Object.fromEntries(Object.entries(c).filter(([k]) => !DETAIL_FIELDS.includes(k)))) } : obj)
const sha = obj => createHash('sha256').update(JSON.stringify(frozenView(obj))).digest('hex')

test('v2 不动 v1：固定输入上 v1 载荷与冻结版本逐字节相同；有没有 v2 来源都一样', () => {
  assert.equal(sha(v1Payload(fixtureSrc())), V1_GOLDEN_SHA256)
  const src = fixtureSrc({ withV2: true })
  const res = computeStressSignal(src)
  computeStressSignalV2(src, res) // 算 v2 不改 v1 结果对象
  assert.equal(sha(buildPayload({ res, previous: null, sources: [], generatedAt: '2026-12-01T00:00:00.000Z' })), V1_GOLDEN_SHA256)
})

test('v2：28 项，每项一票；隐含波动在 Δ10 层拼接，读数与规则自洽', () => {
  const src = fixtureSrc({ withV2: true })
  const v1 = computeStressSignal(src)
  const v2 = computeStressSignalV2(src, v1)
  assert.equal(V2_COMPONENTS.length, 28)
  assert.equal(v2.items.length, 28)
  const last = v2.axis.length - 1
  const p = buildV2Payload(v2, [{ id: 'stoxx:V2TX', ok: true, last: v2.axis[last] }])
  assert.equal(p.rule.components, 28)
  assert.equal(p.rule.threshold, 0.4)
  assert.equal(p.latest.n, 28) // 合成数据在 1991 年前结束，TED 也有读数
  assert.equal(p.latest.hits, p.latest.hitNames.length)
  assert.ok(Math.abs(p.latest.share - p.latest.hits / p.latest.n) < 1e-4)
  assert.ok(p.history.length > 50 && p.history.every(r => r.length === 3))
  // 拼接：R5 有 VSTOXX 时用它的 Δ10，与直接算的一致
  const r5 = v2.items.find(c => c.id === 'R5')
  assert.equal(r5.usedImplied[last], 1)
  const z = expandingZ(alignToAxis(src.v2.stoxx, v2.axis))
  close(r5.d10[last], z[last] - z[last - 10])
  // 没有隐含波动的分项与 v1 的 Δ10 一致
  const k = v1.components.findIndex(c => c.id === 'R4')
  close(v2.items.find(c => c.id === 'R4').d10[last], v1.z[k][last] - v1.z[k][last - 10])
  // 计数规则与 v1 shareSeries 相同（喂 v1 的 z 时结果一致）
  const viaDelta = shareFromDelta(v1.z.map(col => Float64Array.from(col, (v, i) => (i < 10 ? NaN : v - col[i - 10]))))
  assert.deepEqual(Array.from(viaDelta.n), Array.from(v1.n))
  assert.deepEqual(Array.from(viaDelta.share).map(x => (Number.isNaN(x) ? null : x)), Array.from(v1.share).map(x => (Number.isNaN(x) ? null : x)))
})

test('v2：来源失败只让对应分项缺失（隐含波动失败退回已实现），v1 不受影响', () => {
  const src = fixtureSrc({ withV2: true })
  src.v2.stoxx = null
  src.v2.bbk = null
  src.v2.ecb.yc10all = null
  const v1 = computeStressSignal(src)
  const v2 = computeStressSignalV2(src, v1)
  const last = v2.axis.length - 1
  const r5 = v2.items.find(c => c.id === 'R5')
  assert.equal(r5.usedImplied[last], 0)
  const k = v1.components.findIndex(c => c.id === 'R5')
  close(r5.d10[last], v1.z[k][last] - v1.z[k][last - 10]) // 退回 DAX 已实现波动
  const p = buildV2Payload(v2)
  const byId = Object.fromEntries(p.components.map(c => [c.id, c]))
  assert.equal(byId.R5.status, 'ok')
  assert.equal(byId.R5.implied, false)
  assert.equal(byId.R14.status, 'failed')
  assert.equal(byId.C4.status, 'failed')
  assert.ok(p.latest.missingNames.includes('德债 10 年利率波动'))
  assert.equal(sha(buildPayload({ res: v1, previous: null, sources: [], generatedAt: '2026-12-01T00:00:00.000Z' })), V1_GOLDEN_SHA256)
  // 完全没有 v2 来源：v2 只剩 v1 那些分项与 S4 / S5（都来自 FRED），照样能算
  const bare = fixtureSrc()
  const v2b = computeStressSignalV2(bare, computeStressSignal(bare))
  assert.ok(Number.isFinite(v2b.share[last]))
  assert.equal(buildV2Payload(v2b).components.find(c => c.id === 'S5').status, 'ok')
})

test('v2 解析：ECB csvdata、德国央行、STOXX、ICI 表', () => {
  const ecb = 'KEY,FREQ,TIME_PERIOD,OBS_VALUE,TITLE\nYC.B,B,2026-11-26,3.9,"a, b"\nYC.B,B,2026-11-27,,"x"\nYC.B,B,2026-11-30,3.95,"c"\n'
  assert.deepEqual(parseEcbCsv(ecb), { d: ['2026-11-26', '2026-11-30'], v: [3.9, 3.95] })
  assert.throws(() => parseEcbCsv('<html>'), /ECB/)
  const bbk = '"",BBSIS.D.I.ZST,BBSIS.D.I.ZST_FLAGS\n"",Term structure,\nunit,Prozent,\n2026-11-28,.,No value available\n2026-11-27,2.71,\n2026-11-30,2.74,\n'
  assert.deepEqual(parseBundesbankCsv(bbk), { d: ['2026-11-27', '2026-11-30'], v: [2.71, 2.74] })
  assert.throws(() => parseBundesbankCsv('<html>'), /德国央行/)
  assert.deepEqual(parseStoxxTxt('Date;Symbol;Indexvalue\n27.11.2026;V2TX;19.5\n30.11.2026;V2TX;20.989\n'), { d: ['2026-11-27', '2026-11-30'], v: [19.5, 20.989] })
  const sheets = [{
    name: 'Public Report',
    rows: [
      ['Investment Company Institute'],
      ['DATE', 'TOTAL - ALL MONEY MARKET FUNDS', null, null, 'RETAIL MONEY MARKET FUNDS'],
      [null, '# Classes', 'TNA', null, '# Classes', 'TNA'],
      ['07/15/2026 ', 993, 7883315, null, 472, 3084210],
      [46225, 993, 7860746, null, 472, 3083835],
      ['note', 1, 2, null, 3, 4],
    ],
  }]
  assert.deepEqual(parseIciRetail(sheets), { d: ['2026-07-15', '2026-07-22'], v: [3084210, 3083835] })
  assert.equal(excelSerialToIso(46225), '2026-07-22')
})

test('v2 W1：WRMFNS 4 周变化率晚 7 天已知；其最后观测日之后接 ICI 自身 4 周变化率，晚 2 天已知', () => {
  const wr = { d: ['2026-10-05', '2026-10-12', '2026-10-19', '2026-10-26', '2026-11-02'], v: [100, 101, 102, 103, 104] }
  const ici = { d: ['2026-10-07', '2026-10-14', '2026-10-21', '2026-10-28', '2026-11-04', '2026-11-11'], v: [200, 202, 204, 206, 208, 210] }
  const w = moneyFundFlowV2(wr, ici)
  assert.equal(ICI_LAG_DAYS, 2)
  assert.deepEqual(w.d, ['2026-11-06', '2026-11-09', '2026-11-13'])
  close(w.v[0], (208 / 200 - 1) * 100) // ICI 11-04（晚于 WRMFNS 最后 11-02）+2 天
  close(w.v[1], (104 / 100 - 1) * 100) // WRMFNS 11-02 +7 天
  close(w.v[2], (210 / 202 - 1) * 100)
  assert.deepEqual(moneyFundFlowV2(null, ici).d, ['2026-11-06', '2026-11-13'])
  assert.equal(ESTR_TO_EONIA, 0.085)
})

/** 手搓一个最小 .xls（OLE 复合文档 + BIFF8）：SST 里一个字符串跨 CONTINUE，含 LABELSST / NUMBER / RK / MULRK，流 ≥ 4096 字节走普通 FAT */
function tinyXls() {
  const rec = (type, data) => { const h = Buffer.alloc(4); h.writeUInt16LE(type, 0); h.writeUInt16LE(data.length, 2); return Buffer.concat([h, data]) }
  const u16 = n => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b }
  const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b }
  const f64 = n => { const b = Buffer.alloc(8); b.writeDoubleLE(n); return b }
  const str16 = s => Buffer.concat([u16(s.length), Buffer.from([0]), Buffer.from(s, 'latin1')])
  // SST：'DATE'、'TNA'、'07/15/2026 '、'RETAIL MONEY MARKET FUNDS'（后半段放进 CONTINUE，CONTINUE 开头 1 字节编码标志）
  const long = 'RETAIL MONEY MARKET FUNDS'
  const sstHead = Buffer.concat([u32(4), u32(4), str16('DATE'), str16('TNA'), str16('07/15/2026 '), u16(long.length), Buffer.from([0]), Buffer.from(long.slice(0, 10), 'latin1')])
  const cont = Buffer.concat([Buffer.from([0]), Buffer.from(long.slice(10), 'latin1')])
  const labelsst = (r, c, i) => rec(0x00fd, Buffer.concat([u16(r), u16(c), u16(0), u32(i)]))
  const rkInt = n => (n << 2) | 2
  const sheet = Buffer.concat([
    rec(0x0809, Buffer.alloc(16)),
    labelsst(0, 0, 0), labelsst(0, 2, 3), labelsst(1, 3, 1),
    labelsst(2, 0, 2), rec(0x0203, Buffer.concat([u16(2), u16(3), u16(0), f64(3084210)])),
    rec(0x0203, Buffer.concat([u16(3), u16(0), u16(0), f64(46225)])), rec(0x027e, Buffer.concat([u16(3), u16(3), u16(0), u32(rkInt(3083835))])),
    rec(0x0203, Buffer.concat([u16(4), u16(0), u16(0), f64(46232)])),
    rec(0x00bd, Buffer.concat([u16(4), u16(2), u16(0), u32(rkInt(7)), u16(0), u32(rkInt(3090000)), u16(3)])),
    rec(0x000a, Buffer.alloc(0)),
  ])
  const sheetName = 'Public Report'
  const globalsWithout = pos => Buffer.concat([
    rec(0x0809, Buffer.alloc(16)),
    rec(0x0085, Buffer.concat([u32(pos), Buffer.from([0, 0, sheetName.length, 0]), Buffer.from(sheetName, 'latin1')])),
    rec(0x00fc, sstHead), rec(0x003c, cont),
    rec(0x000a, Buffer.alloc(0)),
  ])
  const globals = globalsWithout(globalsWithout(0).length)
  const pad = rec(0x1234, Buffer.alloc(4500)) // 未知记录：让流超过 4096 字节
  const wb = Buffer.concat([globals, sheet, pad])
  const SEC = 512
  const nWb = Math.ceil(wb.length / SEC)
  const header = Buffer.alloc(SEC, 0)
  Buffer.from('d0cf11e0a1b11ae1', 'hex').copy(header, 0)
  header.writeUInt16LE(0x3e, 0x18); header.writeUInt16LE(3, 0x1a); header.writeUInt16LE(0xfffe, 0x1c)
  header.writeUInt16LE(9, 0x1e); header.writeUInt16LE(6, 0x20)
  header.writeUInt32LE(1, 0x2c); header.writeUInt32LE(1, 0x30); header.writeUInt32LE(4096, 0x38)
  header.writeUInt32LE(0xfffffffe, 0x3c); header.writeUInt32LE(0, 0x40); header.writeUInt32LE(0xfffffffe, 0x44); header.writeUInt32LE(0, 0x48)
  for (let i = 0; i < 109; i += 1) header.writeUInt32LE(i === 0 ? 0 : 0xffffffff, 0x4c + i * 4)
  const fat = Buffer.alloc(SEC, 0xff)
  fat.writeUInt32LE(0xfffffffd, 0); fat.writeUInt32LE(0xfffffffe, 4)
  for (let k = 0; k < nWb; k += 1) fat.writeUInt32LE(k === nWb - 1 ? 0xfffffffe : 3 + k, (2 + k) * 4)
  const dir = Buffer.alloc(SEC, 0)
  const entry = (off, name, type, start, size) => {
    Buffer.from(`${name}\0`, 'utf16le').copy(dir, off)
    dir.writeUInt16LE((name.length + 1) * 2, off + 0x40); dir.writeUInt8(type, off + 0x42)
    dir.writeUInt32LE(0xffffffff, off + 0x44); dir.writeUInt32LE(0xffffffff, off + 0x48); dir.writeUInt32LE(type === 5 ? 1 : 0xffffffff, off + 0x4c)
    dir.writeUInt32LE(start, off + 0x74); dir.writeUInt32LE(size, off + 0x78)
  }
  entry(0, 'Root Entry', 5, 0xfffffffe, 0)
  entry(128, 'Workbook', 2, 2, wb.length)
  const body = Buffer.alloc(nWb * SEC, 0)
  wb.copy(body)
  return Buffer.concat([header, fat, dir, body])
}

test('xls-lite：读 OLE 复合文档里的 BIFF8 工作表（SST 跨 CONTINUE、LABELSST、NUMBER、RK、MULRK）', () => {
  const sheets = readXls(tinyXls())
  assert.equal(sheets.length, 1)
  assert.equal(sheets[0].name, 'Public Report')
  const rows = sheets[0].rows
  assert.equal(rows[0][2], 'RETAIL MONEY MARKET FUNDS')
  assert.equal(rows[1][3], 'TNA')
  assert.deepEqual([rows[2][0], rows[2][3]], ['07/15/2026 ', 3084210])
  assert.deepEqual([rows[3][0], rows[3][3]], [46225, 3083835])
  assert.deepEqual([rows[4][2], rows[4][3]], [7, 3090000])
  assert.deepEqual(parseIciRetail(sheets), { d: ['2026-07-15', '2026-07-22', '2026-07-29'], v: [3084210, 3083835, 3090000] })
  assert.throws(() => readXls(Buffer.from('not an xls file at all, definitely not')), /复合文档/)
})
