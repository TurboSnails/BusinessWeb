// 影子运行数据源：东财解析（身份校验、字段顺序、丢弃坏行）、比例复权合成（L-095 修复）、腾讯分段与连续性
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  EM_KLINE_HOSTS, TENCENT_MAX_ROWS, alignBars, archiveCloses, assertContinuous, assertSegmentComplete, assertShadowPatchable, commonAsOf, eastmoneyUrl, emMarket,
  isComplete, mergeShadowPatch, needsProportional, parseEastmoney, preciseClosingRow, tencentSegmentUrl, proportionalAdjust, proportionalFromPair, shouldOverwrite, snapshotExitCode, tencentSegments,
} from './research/etf-strategy-oos/sources.mjs'

test('交易所：5/6 开头上交所，其余深交所', () => {
  assert.equal(emMarket('510300'), 1)
  assert.equal(emMarket('588000'), 1)
  assert.equal(emMarket('159915'), 0)
  assert.equal(emMarket('161716'), 0)
})

test('URL 默认前复权、日线、截到给定日期；fqt=0 取不复权', () => {
  const u = eastmoneyUrl('159915', '2026-11-17')
  assert.match(u, /secid=0\.159915/)
  assert.match(u, /fqt=1/)
  assert.match(u, /klt=101/)
  assert.match(u, /end=20261117/)
  const raw = eastmoneyUrl('159915', '2026-11-17', EM_KLINE_HOSTS[1], 0)
  assert.match(raw, /fqt=0/)
  assert.equal(raw.replace('fqt=0', 'fqt=1'), eastmoneyUrl('159915', '2026-11-17', EM_KLINE_HOSTS[1]))
})

test('解析日期、开、收、高、低，丢弃坏行', () => {
  const j = { rc: 0, data: { code: '510300', market: 1, klines: ['2026-11-16,4.1,4.2,4.3,4.0,1', 'bad', '2026-11-17,4.2,4.15,4.25,4.1,1'] } }
  assert.deepEqual(parseEastmoney(j, '510300'), [
    { date: '2026-11-16', open: 4.1, close: 4.2, high: 4.3, low: 4.0 },
    { date: '2026-11-17', open: 4.2, close: 4.15, high: 4.25, low: 4.1 },
  ])
})

test('代码或交易所不符、rc 非 0 时报错，不串号', () => {
  const ok = { rc: 0, data: { code: '510300', market: 1, klines: [] } }
  assert.throws(() => parseEastmoney({ ...ok, rc: 102 }, '510300'))
  assert.throws(() => parseEastmoney(ok, '510880'))
  assert.throws(() => parseEastmoney({ rc: 0, data: { ...ok.data, market: 0 } }, '510300'))
  assert.throws(() => parseEastmoney({ rc: 0, data: null }, '510300'))
})

// ---------------------------------------------------------------- 快照日期与完整性（2026-11-16 / 11-23 / 11-26 不完整快照的根因修复）
const day = (d, close = 1) => ({ date: d, open: close, close, high: close, low: close })
const series = (dates) => dates.map((d) => day(d))
const many = (last, n = 160) => {
  const out = []
  for (let i = n - 1; i >= 0; i--) out.push(day(new Date(Date.parse(`${last}T00:00:00Z`) - i * 86_400_000).toISOString().slice(0, 10)))
  return out
}

test('东财备用域名：主域名在前，URL 换域名其余不变', () => {
  assert.equal(EM_KLINE_HOSTS[0], 'https://push2his.eastmoney.com')
  assert.ok(EM_KLINE_HOSTS.length >= 3)
  const a = eastmoneyUrl('510300', '2026-11-27')
  const b = eastmoneyUrl('510300', '2026-11-27', EM_KLINE_HOSTS[1])
  assert.equal(a.replace(EM_KLINE_HOSTS[0], ''), b.replace(EM_KLINE_HOSTS[1], ''))
})

test('asOf 取三只基准最后日期中最早的一个（11-24 早场：510880 缺当天时整份记 11-23，不混用）', () => {
  assert.equal(commonAsOf([series(['2026-11-23', '2026-11-24']), series(['2026-11-23']), series(['2026-11-24'])]), '2026-11-23')
  assert.equal(commonAsOf([series(['2026-11-27']), series(['2026-11-27']), series(['2026-11-27'])]), '2026-11-27')
})

test('单只日线截到 asOf；最后一根不是 asOf 的算失败，不把别的日子的状态记成这一天', () => {
  const b = many('2026-11-24')
  const cut = alignBars(b, '2026-11-23')
  assert.equal(cut.at(-1).date, '2026-11-23')
  assert.ok(cut.every((x) => x.date <= '2026-11-23'))
  assert.throws(() => alignBars(many('2026-11-25'), '2026-11-26'), /日线只到 2026-11-25，缺 2026-11-26/)
  assert.throws(() => alignBars(many('2026-11-27', 100), null), /too few 100/)
  assert.equal(alignBars(b, null), b)
})

test('同一日期重跑：已完整的冻结不改；不完整的只被不少于它的结果覆盖', () => {
  const complete = { summary: { n: 76 }, missing: [] }
  const partial = { summary: { n: 51 }, missing: Array(25).fill({ code: 'x' }) }
  assert.equal(shouldOverwrite(null, partial), true)
  assert.equal(shouldOverwrite(complete, { ...complete }), false)
  assert.equal(shouldOverwrite(complete, partial), false)
  assert.equal(shouldOverwrite(partial, complete), true)
  assert.equal(shouldOverwrite(partial, { summary: { n: 42 }, missing: Array(34).fill({}) }), false)
  assert.equal(shouldOverwrite(partial, { summary: { n: 51 }, missing: Array(25).fill({}) }), true)
})

test('退出码：完整 0，不完整 3（工作流提交后据此失败）', () => {
  assert.equal(isComplete({ missing: [] }), true)
  assert.equal(isComplete({ missing: [{ code: '1' }] }), false)
  assert.equal(isComplete({}), false)
  assert.equal(snapshotExitCode({ missing: [] }), 0)
  assert.equal(snapshotExitCode({ missing: [{ code: '1' }] }), 3)
})

test('影子运行工作流：退出码 3 先提交、最后一步失败；有晚间兜底排程', () => {
  const yml = readFileSync(new URL('../.github/workflows/etf-timing-shadow.yml', import.meta.url), 'utf8')
  assert.match(yml, /cron: '30 12 \* \* 1-5'/)
  const steps = yml.split('\n      - name: ').slice(1).map((b) => ({ name: b.split('\n')[0], body: b }))
  const rec = steps.findIndex((x) => x.name === 'Record daily snapshot')
  const commit = steps.findIndex((x) => x.name === 'Commit if changed')
  const deploy = steps.findIndex((x) => x.name === 'Deploy GitHub Pages')
  const fail = steps.findIndex((x) => x.name === 'Fail if the snapshot is incomplete')
  assert.ok(rec >= 0 && rec < commit && commit < deploy && deploy < fail && fail === steps.length - 1)
  assert.match(steps[deploy].body, /if: steps\.commit\.outputs\.changed == 'true'/)
  assert.match(steps[deploy].body, /gh workflow run pages\.yml --ref main/)
  assert.match(steps[rec].body, /SKIP_IF_COMPLETE: '1'/)
  assert.match(steps[rec].body, /\[ "\$code" -ne 3 \]; then exit "\$code"/)
  assert.match(steps[fail].body, /if: steps\.snapshot\.outputs\.code == '3'/)
})

// ---------------------------------------------------------------- 比例复权合成（L-095：前复权是减法复权）
const r3 = (x) => Math.round(x * 1000) / 1000
const isoDay = (i) => new Date(Date.UTC(2020, 0, 1) + i * 86_400_000).toISOString().slice(0, 10)
/**
 * 造一对「不复权 + 前复权」日线与真实比例复权日收益。divs：{ 下标: 每份分红 }；splits：{ 下标: k（1 拆 k） }。
 * 前复权按交易所写法：F·q_t = C_t − A_t（F = 之后拆分比例之积，A = 之后累计分红，按当时份额计），四舍五入到 0.001。
 */
function makePair({ n = 160, divs = {}, splits = {}, start = 2 } = {}) {
  const raw = []
  let p = start
  for (let t = 0; t < n; t++) {
    if (t) p *= 1 + 0.012 * Math.sin(t * 0.7) + 0.004 * Math.cos(t * 1.3) + 0.001
    if (splits[t]) p /= splits[t]
    if (divs[t]) p -= divs[t]
    raw.push({ date: isoDay(t), open: r3(p * 0.998), close: r3(p), high: r3(p * 1.01), low: r3(p * 0.99) })
  }
  const qfq = new Array(n)
  let F = 1, A = 0
  for (let t = n - 1; t >= 0; t--) {
    const adj = (x) => r3((x - A) / F)
    qfq[t] = { date: raw[t].date, open: adj(raw[t].open), close: adj(raw[t].close), high: adj(raw[t].high), low: adj(raw[t].low) }
    if (divs[t]) A += divs[t]
    if (splits[t]) { A *= splits[t]; F *= splits[t] }
  }
  const truth = raw.map((b, t) => (t ? (b.close * (splits[t] ?? 1) + (divs[t] ?? 0)) / raw[t - 1].close : 1))
  return { raw, qfq, truth }
}
const maxReturnGap = (bars, truth) => Math.max(...bars.slice(1).map((b, i) => Math.abs(b.close / bars[i].close - truth[i + 1])))

test('比例复权：纯分红——推出分红日与金额，日收益与真实一致，最后一天 = 不复权价；前复权早年收益失真', () => {
  const { raw, qfq, truth } = makePair({ divs: { 60: 0.15, 120: 0.08 } })
  const r = proportionalAdjust(raw, qfq)
  assert.deepEqual(r.dividends.map((d) => d.date), [isoDay(60), isoDay(120)])
  assert.ok(Math.abs(r.dividends[0].D - 0.15) < 0.003 && Math.abs(r.dividends[1].D - 0.08) < 0.003)
  assert.deepEqual(r.splits, [])
  assert.ok(maxReturnGap(r.bars, truth) < 1.5e-3)
  assert.equal(r.bars.at(-1).close, raw.at(-1).close)
  // 对照：前复权（减法）在分红前的日收益被放大，与真实收益差得多
  assert.ok(maxReturnGap(qfq, truth) > 5 * maxReturnGap(r.bars, truth))
})

test('比例复权：拆分——识别 1 拆 2 与份额折算，日收益与真实一致', () => {
  const { raw, qfq, truth } = makePair({ splits: { 50: 2, 110: 0.3709 } })
  const r = proportionalAdjust(raw, qfq)
  assert.deepEqual(r.splits, [{ date: isoDay(50), k: 2 }, { date: isoDay(110), k: 0.3709 }].map((s, i) => ({ ...s, k: i ? r.splits[1].k : 2 })))
  assert.ok(Math.abs(r.splits[1].k / 0.3709 - 1) < 0.01)
  assert.deepEqual(r.dividends, [])
  assert.ok(maxReturnGap(r.bars, truth) < 1.5e-3)
})

test('比例复权：分红 + 拆分——含 26% 的大额分红（512690 2021-12-31 那种）不被误判为拆分；小比例拆分可由 events 给出', () => {
  const { raw, qfq, truth } = makePair({ start: 6, divs: { 40: 0.1, 130: 0.5 }, splits: { 80: 3, 100: 1.1454 } })
  const auto = proportionalAdjust(raw, qfq)
  assert.deepEqual(auto.dividends.map((d) => d.date), [isoDay(40), isoDay(130)])
  assert.deepEqual(auto.splits.map((s) => s.date), [isoDay(80), isoDay(100)])
  // 自动推出的 1.1454 有千分之几误差（前复权舍入），只影响拆分当天；由 events 给出则精确
  assert.ok(maxReturnGap(auto.bars, truth) < 5e-3)
  const given = proportionalAdjust(raw, qfq, { splits: [{ date: isoDay(100), k: 1.1454 }] })
  assert.equal(given.splits.find((s) => s.date === isoDay(100)).k, 1.1454)
  assert.ok(maxReturnGap(given.bars, truth) < 2e-3)
  assert.deepEqual(proportionalFromPair(raw, qfq, { splits: [{ date: isoDay(100), k: 1.1454 }] }), given.bars)
})

test('比例复权：无事件——前复权 = 不复权 = 比例复权，原样返回；只保留两份都有的日期', () => {
  const { raw } = makePair()
  assert.deepEqual(proportionalFromPair(raw, raw), raw)
  assert.deepEqual(proportionalFromPair(raw, raw.slice(5)).map((b) => b.date), raw.slice(5).map((b) => b.date))
  assert.deepEqual(proportionalFromPair([], raw), [])
})

test('比例复权：分页（重叠一天、startFactor 接给较早一页）拼起来与整段一次合成相同', () => {
  const { raw, qfq } = makePair({ n: 300, divs: { 70: 0.12, 230: 0.1 }, splits: { 150: 2, 260: 3 } })
  const whole = proportionalFromPair(raw, qfq)
  const newer = proportionalAdjust(raw.slice(140), qfq.slice(140))
  const older = proportionalAdjust(raw.slice(0, 141), qfq.slice(0, 141), { endFactor: newer.startFactor })
  const scale = newer.bars[0].close / older.bars.at(-1).close
  const stitched = [...older.bars.slice(0, -1).map((b) => b.close * scale), ...newer.bars.map((b) => b.close)]
  stitched.forEach((c, i) => assert.ok(Math.abs(c / whole[i].close - 1) < 1e-5, `${i}`))
})

// ---------------------------------------------------------------- 腾讯分段（每段上限 640 根）与连续性断言
test('腾讯分段：每 2 年一段，结束日期不晚于今天', () => {
  assert.deepEqual(tencentSegments(2010, '2013-06-30'), [['2010-01-01', '2011-12-31'], ['2012-01-01', '2013-06-30']])
  const segs = tencentSegments(2010, '2026-11-30')
  assert.equal(segs.length, 9)
  assert.deepEqual(segs.at(-1), ['2026-01-01', '2026-11-30'])
  // 2 年约 490 个交易日，留出上限余量
  assert.ok(segs.every(([a, b]) => (Date.parse(b) - Date.parse(a)) / 86_400_000 < 731))
})

test('腾讯一段返回满 640 根视为被截断', () => {
  assert.doesNotThrow(() => assertSegmentComplete(new Array(TENCENT_MAX_ROWS - 1).fill([]), '2010-01-01', '2011-12-31'))
  assert.throws(() => assertSegmentComplete(new Array(TENCENT_MAX_ROWS).fill([]), '2010-01-01', '2012-12-31'), /上限/)
  assert.doesNotThrow(() => assertSegmentComplete(undefined, 'a', 'b'))
})

test('连续性：相邻两根相隔超过 15 天报错（春节 11 天不算）；成交稀少的 161716 跳过', () => {
  const bars = ['2020-01-20', '2020-01-23', '2020-02-03', '2020-02-04'].map((d) => day(d))
  assert.equal(assertContinuous(bars, '510300'), bars)
  const gap = ['2022-12-30', '2023-05-17'].map((d) => day(d))
  assert.throws(() => assertContinuous(gap, '510300'), /2022-12-30 至 2023-05-17 相隔 138 天/)
  assert.doesNotThrow(() => assertContinuous(['2017-01-06', '2017-02-06'].map((d) => day(d)), '161716'))
})

test('哪些 ETF 合成比例复权：分红表里有分红 / 拆分的；存档收盘与新前复权对不上的（之后有新事件）；其余不必多取', () => {
  const events = { dividends: { 510880: ['2026-01-21'] }, splits: { 512760: [{ date: '2026-03-26', k: 2 }] } }
  const archive = archiveCloses([
    { items: [{ code: '159915', date: '2026-11-20', close: 3.1 }, { code: '512000', date: '2026-11-20', close: 0.6 }] },
    { items: [{ code: '159915', date: '2026-11-23', close: 3.2 }, { code: 'bad', close: null }] },
  ])
  assert.deepEqual(archive.get('159915'), [['2026-11-20', 3.1], ['2026-11-23', 3.2]])
  assert.equal(archive.has('bad'), false)
  const q = [day('2026-11-20', 3.1), day('2026-11-23', 3.2)]
  assert.equal(needsProportional('510880', q, { events, archive }), true)
  assert.equal(needsProportional('512760', q, { events, archive }), true)
  assert.equal(needsProportional('159915', q, { events, archive }), false)
  // 11-23 后除息：前复权把 11-20 的 3.1 改成 3.05
  assert.equal(needsProportional('159915', [day('2026-11-20', 3.05), day('2026-11-23', 3.15)], { events, archive }), true)
  assert.equal(needsProportional('588000', q, { events, archive }), false)
})

test('影子运行用的分红送配表：三只基准都在，拆分比例为正数', () => {
  const ev = JSON.parse(readFileSync(new URL('./research/etf-strategy-oos/adjust-events.json', import.meta.url), 'utf8'))
  assert.ok(ev.dividends['510300']?.length && ev.dividends['510880']?.length)
  assert.ok(ev.splits['159915']?.length)
  assert.ok(Object.values(ev.splits).flat().every((s) => s.k > 0 && /^\d{4}-\d{2}-\d{2}$/.test(s.date)))
})

// ---------------------------------------------------------------- 同日不完整快照修补（PATCH_SHADOW_ASOF）
const uni = (codes, version = 'v1') => ({ version, items: codes.map((code) => ({ code, name: code })) })
const item = (code, asOf, extra = {}) => ({
  code, name: code, close: 1, date: asOf, src: 'tencent', adjust: 'qfq',
  hs: { holding: false, pending: null, lastSignal: null },
  cyb: { holding: true, pending: null, lastSignal: null },
  ...extra,
})

test('修补闸门：完整快照 / 日期或版本不一致 / 择时重算不一致 → 拒绝；同日不完整且名单对齐才放行', () => {
  const asOf = '2026-12-16'
  const universe = uni(['A', 'B', 'C'])
  const prev = {
    asOf, universeVersion: 'v1', timing: { hs300Bull: false, cybBull: true },
    items: [item('A', asOf), item('B', asOf)], missing: [{ code: 'C', error: 'x' }],
  }
  assert.deepEqual(assertShadowPatchable(prev, { asOf, universe, timing: prev.timing }), { missingCodes: ['C'] })
  assert.throws(() => assertShadowPatchable({ ...prev, missing: [] }, { asOf, universe, timing: prev.timing }), /已完整/)
  assert.throws(() => assertShadowPatchable(prev, { asOf: '2026-12-15', universe, timing: prev.timing }), /基准日不一致/)
  assert.throws(() => assertShadowPatchable(prev, { asOf, universe: uni(['A', 'B', 'C'], 'other'), timing: prev.timing }), /版本不一致/)
  assert.throws(() => assertShadowPatchable(prev, { asOf, universe, timing: { hs300Bull: true, cybBull: true } }), /择时重算/)
  assert.throws(() => assertShadowPatchable({ ...prev, items: [item('A', '2026-12-15'), item('B', asOf)] }, { asOf, universe, timing: prev.timing }), /日期/)
  assert.throws(() => assertShadowPatchable({ ...prev, items: [item('A', asOf, { adjust: 'raw' }), item('B', asOf)] }, { asOf, universe, timing: prev.timing }), /复权规则/)
  const withEvent = { ...prev, items: [item('A', asOf, { adjust: 'qfq' }), item('B', asOf)] }
  assert.throws(() => assertShadowPatchable(withEvent, {
    asOf, universe, timing: prev.timing, events: { dividends: { A: ['2026-01-01'] } },
  }), /分红送配表/)
})

test('合并修补：保留原成功条目，按冻结名单排序，更新 summary / sources 计数，不改基准来源', () => {
  const asOf = '2026-12-16'
  const universe = uni(['A', 'B', 'C'])
  const prev = {
    asOf, universeVersion: 'v1', generatedAt: 'old', note: 'keep',
    timing: { hs300Bull: false, cybBull: true },
    sources: {
      benchmarks: { '510300': 'tencent' }, tencent: 1, em: 1,
      adjust: { benchmarks: { '510300': 'tr' }, tr: 0, qfq: 2 },
    },
    items: [item('A', asOf, { src: 'tencent', adjust: 'qfq' }), item('B', asOf, { src: 'em', adjust: 'qfq', hs: { holding: true, pending: null, lastSignal: null } })],
    missing: [{ code: 'C', error: 'old' }],
  }
  const filled = [item('C', asOf, { src: 'tencent', adjust: 'tr', hs: { holding: true, pending: null, lastSignal: null } })]
  const merged = mergeShadowPatch(prev, filled, [], universe)
  assert.equal(merged.note, 'keep')
  assert.notEqual(merged.generatedAt, 'old')
  assert.deepEqual(merged.sources.benchmarks, prev.sources.benchmarks)
  assert.deepEqual(merged.sources.adjust.benchmarks, prev.sources.adjust.benchmarks)
  assert.deepEqual(merged.items.map((x) => x.code), ['A', 'B', 'C'])
  assert.equal(merged.items[0], prev.items[0])
  assert.deepEqual(merged.summary, { n: 3, hsHolding: 2, cybHolding: 3, missing: 0 })
  assert.deepEqual(merged.sources, {
    benchmarks: { '510300': 'tencent' }, tencent: 2, em: 1,
    adjust: { benchmarks: { '510300': 'tr' }, tr: 1, qfq: 2 },
  })
  assert.deepEqual(merged.missing, [])
  const partial = mergeShadowPatch(prev, [], [{ code: 'C', error: 'still' }], universe)
  assert.deepEqual(partial.summary, { n: 2, hsHolding: 1, cybHolding: 2, missing: 1 })
  assert.deepEqual(partial.missing, [{ code: 'C', error: 'still' }])
  assert.equal(shouldOverwrite(prev, merged), true)
  assert.equal(shouldOverwrite({ ...prev, missing: [], summary: { n: 3 } }, merged), false)
})

test('补缺合并拒绝覆盖、重复、丢失、跨日或无效的记录', () => {
  const asOf = '2026-12-16'
  const prev = { asOf, items: [item('A', asOf)], missing: [{ code: 'B' }] }
  const merge = (rows, failed = []) => mergeShadowPatch(prev, rows, failed, uni(['A', 'B']))
  const good = item('B', asOf)
  assert.throws(() => merge([item('A', asOf), good]), /非缺失/)
  assert.throws(() => merge([good], prev.missing), /重复/)
  assert.throws(() => merge([]), /未覆盖/)
  for (const patch of [{ date: '2026-12-15' }, { close: 0 }, { close: NaN }, { src: '?' }, { adjust: '?' }, { hs: {} }]) {
    assert.throws(() => merge([{ ...good, ...patch }]), /记录异常/)
  }
})

test('腾讯仅最新一段不填结束日，分段起点与前复权口径保持不变', () => {
  const today = '2026-12-30'
  const url = (to, kind) => tencentSegmentUrl('https://web.ifzq.gtimg.cn', 'sz159915', '2026-01-01', to, today, kind)
  assert.match(url(today, 'qfq'), /sz159915,day,2026-01-01,,1000,qfq$/)
  assert.match(url(today, 'raw'), /,2026-01-01,,1000,$/)
  assert.match(url('2026-06-30', 'qfq'), /,2026-01-01,2026-06-30,1000,qfq$/)
})

test('末根两位小数只用同一只、同日收盘报价补精度，不能补日期或接受冲突价格', () => {
  const day = '2026-12-30'
  const quote = { 2: '159915', 3: '2.212', 5: '2.204', 30: '20261230161454', 33: '2.233', 34: '2.188' }
  const row = [day, '2.20', '2.21', '2.23', '2.19', '33271977']
  assert.deepEqual(preciseClosingRow(row, quote, '159915', day), [day, 2.204, 2.212, 2.233, 2.188, '33271977'])
  for (const bad of [null, { ...quote, 2: '510300' }, { ...quote, 30: '20261229161500' },
    { ...quote, 30: '20261230145900' }, { ...quote, 3: '2.221' }, { ...quote, 33: '' }]) {
    assert.throws(() => preciseClosingRow(row, bad, '159915', day))
  }
  const old = ['2026-12-29', '2.217', '2.215', '2.246', '2.197']
  assert.deepEqual(preciseClosingRow(old, quote, '159915', day), old)
})
