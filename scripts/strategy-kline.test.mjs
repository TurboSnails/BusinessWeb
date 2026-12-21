// 策略 K 线数据 A：公共库（外壳、对账、OHLC、目录）与 L-004 / L-039 导出的测试。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import zlib from 'node:zlib'
import path from 'node:path'
import { ENVELOPED_FILES, specFor } from './lib/dataset-specs.mjs'
import { isDatasetEnvelope, unwrapDataset } from './lib/dataset-envelope.mjs'
import { KLINE_DIR, ROOT, readKlineFile, writeKlineFile } from './strategy-kline/lib/envelope.mjs'
import { ReconcileError, closeConsistency, navStats, reconcileNav } from './strategy-kline/lib/reconcile.mjs'
import { buildBarSeries, ohlcProblems, seriesIdOf, shardRows } from './strategy-kline/lib/ohlc.mjs'
import { RANK_CARDS, buildIndex, writeIndex } from './strategy-kline/lib/index-build.mjs'
import { mergeRows, parseBtcSources, sha256 } from './strategy-kline/lib/btc-bars.mjs'
import { etfEvents, buildP } from './strategy-kline/lib/etf-adjust.mjs'
import { loadInputs as loadL004, } from './strategy-kline/export-l004.mjs'
import { buildL004 } from './strategy-kline/lib/l004.mjs'
import { run as runL039 } from './strategy-kline/export-l039.mjs'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kline-'))

test('外壳规则：index、条目、bars 分片都登记为 static + wrapped；不合规的名字不登记', () => {
  for (const f of ['strategy-kline/index.json', 'strategy-kline/l004-510300.json', 'strategy-kline/bars/510300-eastmoney-ratio-dividend-4861241a.json']) {
    const spec = specFor(f)
    assert.ok(spec, f)
    assert.equal(spec.frequency, 'static')
    assert.equal(spec.shape, 'wrapped')
  }
  assert.equal(specFor('strategy-kline/Bad Name.json'), null)
  assert.ok(ENVELOPED_FILES.some(x => x.includes('strategy-kline')))
})

test('writeKlineFile：加外壳、不改载荷、同内容再写不动文件、asOf 取对账末日或行情末根', () => {
  const dir = tmp()
  try {
    const payload = { seriesId: 'x', code: 'X', name: 'X', currency: 'CNY', adjust: 'none', freq: 'D', shape: 'close', bars: [['2020-01-02', 1], ['2020-01-03', 2]], source: '测试' }
    const r = writeKlineFile('bars/x.json', payload, { dir })
    const json = JSON.parse(fs.readFileSync(r.file, 'utf8'))
    assert.ok(isDatasetEnvelope(json))
    assert.equal(json.frequency, 'static')
    assert.equal(json.asOf, '2020-01-03')
    assert.equal(json.data.source, '测试') // BarSeries.source 不被外壳 source 覆盖
    assert.deepEqual(unwrapDataset(json).data, payload)
    assert.ok(r.gzip < r.bytes)
    const first = fs.statSync(r.file).mtimeMs
    assert.equal(writeKlineFile('bars/x.json', payload, { dir, force: false }).written, false)
    assert.equal(fs.statSync(r.file).mtimeMs, first)
    assert.throws(() => writeKlineFile('Bad.json', payload, { dir }), /不合规/)
    assert.throws(() => writeKlineFile('y.json', { entryId: 'y' }, { dir }), /asOf/)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('navStats：期末财富、CAGR、峰谷回撤独立计算（日历日与期数两种年化口径）', () => {
  const nav = [['2020-01-01', 1], ['2020-01-02', 2], ['2020-01-03', 1], ['2020-01-04', 1.5]]
  const s = navStats(nav, { yearDays: 365, basis: 'periods' })
  assert.equal(s.finalWealth, 1.5)
  assert.ok(Math.abs(s.cagr / (1.5 ** (365 / 3) - 1) - 1) < 1e-12)
  assert.equal(s.mdd, -0.5)
  assert.equal(s.peakDay, '2020-01-02')
  assert.equal(s.troughDay, '2020-01-03')
  const c = navStats([['2020-01-01', 1], ['2021-01-01', 1.1]])
  assert.ok(Math.abs(c.cagr - (1.1 ** (365.25 / 366) - 1)) < 1e-12)
  assert.throws(() => navStats([['2020-01-01', 1]]), ReconcileError)
  assert.throws(() => navStats([['2020-01-02', 1], ['2020-01-01', 1]]), /升序/)
  assert.throws(() => navStats([['2020-01-01', 1], ['2020-01-02', -1]]), /非正/)
})

test('reconcileNav：超差、首末日不符、核对项失败都抛错；通过则返回 Reconcile 结构', () => {
  const nav = [['2020-01-01', 1], ['2020-07-01', 0.9], ['2021-01-01', 1.2]]
  const st = navStats(nav)
  const expected = { cagr: st.cagr, mdd: st.mdd, firstDay: '2020-01-01', lastDay: '2021-01-01' }
  const ok = reconcileNav({ ref: 'x', expected, nav, tol: 1e-6, basis: 'b', checks: [{ name: 'c', ok: true }] })
  assert.deepEqual(Object.keys(ok).sort(), ['basis', 'checks', 'expected', 'mode', 'recomputed', 'ref', 'tol'])
  assert.throws(() => reconcileNav({ ref: 'x', expected: { ...expected, cagr: expected.cagr + 0.001 }, nav, tol: 0.0005, basis: 'b' }), /年化/)
  assert.throws(() => reconcileNav({ ref: 'x', expected: { ...expected, mdd: -0.5 }, nav, tol: 0.0005, basis: 'b' }), /回撤/)
  assert.throws(() => reconcileNav({ ref: 'x', expected: { ...expected, lastDay: '2021-01-02' }, nav, tol: 0.0005, basis: 'b' }), /末日/)
  assert.throws(() => reconcileNav({ ref: 'x', expected, nav, tol: 0.0005, basis: 'b', checks: [{ name: '笔数', ok: false, detail: '1/2' }] }), /笔数/)
})

test('closeConsistency：按日期对齐，相对差超阈值的日数计数', () => {
  const r = closeConsistency([['a', 1], ['b', 1.01], ['c', 5]], [['a', 1], ['b', 1], ['d', 9]], 0.005)
  assert.deepEqual(r, { common: 2, onlyA: 1, onlyB: 1, bad: 1, maxRel: 0.010000000000000009 })
})

test('OHLC 合法性：high < max(open, close)、low > min、非正价格都不合法；不合法整条退 close 形状', () => {
  const good = [['2020-01-02', 10, 12, 9, 11], ['2020-01-03', 11, 11, 11, 11]]
  assert.deepEqual(ohlcProblems(good), [])
  assert.match(ohlcProblems([['d', 10, 9.9, 9, 9.5]])[0].why, /high < max/)
  assert.match(ohlcProblems([['d', 10, 12, 10.5, 11]])[0].why, /low > min/)
  assert.match(ohlcProblems([['d', 10, 12, 0, 11]])[0].why, /非正/)
  assert.match(ohlcProblems([['2020-01-03', 1, 1, 1, 1], ['2020-01-02', 1, 1, 1, 1]])[0].why, /升序/)
  const ok = buildBarSeries({ seriesId: 's', code: 'C', name: 'N', currency: 'CNY', adjust: 'none', rows: good, source: 's' })
  assert.equal(ok.shape, 'ohlc')
  assert.deepEqual(ok.series.bars[0], ['2020-01-02', 10, 12, 9, 11])
  const bad = buildBarSeries({ seriesId: 's', code: 'C', name: 'N', currency: 'CNY', adjust: 'none', rows: [...good, ['2020-01-06', 10, 9, 9, 9.5]], source: 's' })
  assert.equal(bad.shape, 'close')
  assert.deepEqual(bad.series.bars, [['2020-01-02', 11], ['2020-01-03', 11], ['2020-01-06', 9.5]])
  const none = buildBarSeries({ seriesId: 's', code: 'C', name: 'N', currency: 'CNY', adjust: 'none', rows: [['2020-01-02', 1, NaN, NaN, 2]], source: 's' })
  assert.equal(none.shape, 'close')
  assert.throws(() => buildBarSeries({ seriesId: 's', code: 'C', name: 'N', currency: 'CNY', adjust: 'none', freq: 'X', rows: good, source: 's' }), /单一频率/)
  assert.equal(seriesIdOf({ code: '510300', venue: 'eastmoney', adjust: 'ratio-dividend', sha: 'ABCDEF0123456789' }), '510300-eastmoney-ratio-dividend-abcdef01')
  const shards = shardRows([['2020-01-01'], ['2020-06-01'], ['2021-01-01']], ['2021-01-01'])
  assert.deepEqual(shards.map(s => s.rows.length), [2, 1])
})

test('目录：16 张排名卡齐全，没条目的写 pending，有条目的按固定顺序，未知卡与缺字段报问题', () => {
  assert.equal(Object.keys(RANK_CARDS).length, 16)
  const mk = (entryId, rankId) => ({
    entryId, rankId, view: 'timing', identity: {}, series: [{ seriesId: 's', name: `名${entryId}` }], segments: [{ kind: 'research', label: '段' }],
    summary: { ruleText: 'r' }, reconcile: { recomputed: { lastDay: entryId.endsWith('a') ? '2026-01-02' : '2026-01-03' } },
  })
  const { index, asOf, problems } = buildIndex([mk('l004-512100', 'l004'), mk('l004-all', 'l004'), mk('l004-510300', 'l004'), mk('zzz', 'nope'), { entryId: 'broken', rankId: 'l039' }])
  assert.equal(Object.keys(index.ranks).length, 16)
  assert.deepEqual(index.ranks.l004.entries.map(e => e.entryId), ['l004-all', 'l004-510300', 'l004-512100'])
  assert.equal(index.ranks.l004.pending, undefined)
  assert.match(index.ranks.l078.pending, /受限数据只给汇总/)
  assert.match(index.ranks.cny.pending, /第二批/)
  assert.equal(asOf, '2026-01-03')
  assert.equal(problems.length, 2)
})

test('writeIndex：条目引用的行情分片不存在时拒绝写 index.json', () => {
  const dir = tmp()
  try {
    const track = {
      entryId: 'l004-x', rankId: 'l004', view: 'timing', identity: {}, series: [{ seriesId: 'missing' }], segments: [], summary: {}, reconcile: { recomputed: { lastDay: '2026-01-02' } },
    }
    writeKlineFile('l004-x.json', track, { dir })
    assert.throws(() => writeIndex(dir), /缺行情分片/)
    assert.equal(fs.existsSync(path.join(dir, 'index.json')), false)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('比例复权：分红与份额折算按原研究算法，末日锚定不复权价', () => {
  const bars = [10, 10, 5, 5.2].map((c, i) => ({ date: `2020-01-0${i + 1}`, open: c, close: c, high: c + 0.1, low: c - 0.1 }))
  const ev = etfEvents(bars, { dividends: [{ ex: '2020-01-02', per10: 1 }], splits: [{ date: '2020-01-03', ratio: '1:2' }] })
  assert.deepEqual(ev.divs.map(d => [d.idx, d.D]), [[1, 0.1]])
  assert.deepEqual(ev.splits.map(s => [s.idx, s.k]), [[2, 2]])
  const p = buildP(bars, ev)
  assert.ok(Math.abs(p.at(-1).close - 5.2) < 1e-12)
  assert.ok(p.every(b => b.high >= Math.max(b.open, b.close) && b.low <= Math.min(b.open, b.close)))
  // 拆分日前后复权收益连续：5/10 的折算比例被还原
  assert.ok(Math.abs(p[2].close / p[1].close - 5 * 2 / 10) < 1e-9)
  assert.ok(Math.abs(p[1].close / p[0].close - (10 + 0.1) / 10) < 1e-9)
})

test('L-004：四宽基导出——合计对账研究公布值 6.81%/−19.92%，单只对账原 Python 引擎，行情逐日对账 L-088', () => {
  const { raw, frozen, reference, ctx } = loadL004()
  const out = buildL004(raw, frozen, reference, ctx)
  assert.deepEqual(out.tracks.map(t => t.entryId), ['l004-all', 'l004-510300', 'l004-510500', 'l004-512100', 'l004-159915'])
  const all = out.tracks[0]
  assert.equal(all.view, 'tiers')
  assert.ok(Math.abs(all.reconcile.recomputed.cagr - 0.06814) < 0.0005)
  assert.ok(Math.abs(all.reconcile.recomputed.mdd + 0.19924) < 0.0005)
  assert.equal(all.reconcile.recomputed.firstDay, '2018-01-02')
  assert.equal(all.reconcile.recomputed.lastDay, '2026-11-27')
  for (const t of out.tracks.slice(1)) {
    assert.match(t.summary.caveat, /不是研究公布的整体年化/)
    assert.match(t.summary.caveat, /6\.81%/)
    assert.equal(t.reconcile.tol, 1e-6)
    assert.ok(t.reconcile.checks.every(c => c.ok))
    assert.ok(t.segments.some(s => s.kind === 'warmup'))
    for (const e of t.trades.filter(x => x.status === 'filled')) {
      assert.equal(e.execAt, 'open')
      assert.ok(e.signal < e.exec)
      assert.equal(e.effective, e.exec)
      assert.ok(e.price > 0 && e.rawPrice > 0)
    }
    const sells = t.trades.filter(e => e.side === 'sell' && e.status === 'filled' && e.segment === 'research')
    assert.equal(t.summary.tradeCount, sells.length)
  }
  for (const [code, g] of Object.entries(out.gates)) assert.equal(g.closeBad + g.openBad, 0, code)
  for (const s of out.bars) assert.deepEqual([s.shape, s.adjust, s.freq], ['ohlc', 'ratio-dividend', 'D'])
  // 公布值被篡改 → 抛 ReconcileError，不产出任何东西
  const tampered = { ...ctx, published: { ...ctx.published, timing: { cagr: 0.0781, mdd: ctx.published.timing.mdd } } }
  assert.throws(() => buildL004(raw, frozen, reference, tampered), ReconcileError)
})

test('BTC 高低价：SOURCES.md 登记 6 个响应与摘要；与冻结行不一致时拒绝', () => {
  const src = parseBtcSources(fs.readFileSync(path.join(ROOT, 'data-raw/crypto-trend/SOURCES.md'), 'utf8'))
  assert.equal(src.length, 6)
  assert.ok(src.every(s => /^[0-9a-f]{64}$/.test(s.sha) && s.url.startsWith('https://www.bitstamp.net/api/v2/ohlc/btcusd/')))
  assert.equal(sha256(Buffer.from('a')).length, 64)
  const frozen = [['2020-01-01', '10', '11', '5']]
  assert.deepEqual(mergeRows(frozen, new Map([['2020-01-01', { o: '10', h: '12', l: '9', c: '11', v: '5.00' }]]))[0], ['2020-01-01', 10, 12, 9, 11, 5])
  assert.throws(() => mergeRows(frozen, new Map([['2020-01-01', { o: '10', h: '12', l: '9', c: '11.5', v: '5' }]])), /不一致/)
  assert.throws(() => mergeRows(frozen, new Map()), /缺高低价响应|缺 1/)
})

test('L-039：导出逐笔对账原 results.json（旧史 29 笔 K1 286.71%/−72.62%，复现期 70 笔），B0 与 M 分列', { skip: !fs.existsSync(path.join(ROOT, 'research-py/.venv/bin/python')) }, () => {
  const dir = tmp()
  try {
    const r = runL039({ dir }) // 临时目录没有已验证高低价 → 行情退 close 形状（不伪造 OHLC）
    const [legacy, replay, forward] = r.tracks
    assert.equal(legacy.reconcile.recomputed.firstDay, '2012-03-05')
    assert.equal(legacy.reconcile.recomputed.lastDay, '2018-01-01')
    assert.ok(Math.abs(legacy.reconcile.recomputed.cagr - 2.8670569564) < 1e-9)
    assert.ok(Math.abs(legacy.reconcile.recomputed.mdd + 0.7262080047) < 1e-9)
    assert.equal(legacy.reconcile.checks.find(c => c.name.startsWith('K1 成交笔数')).detail, '29 笔 / 原 29 笔')
    assert.equal(replay.reconcile.checks.find(c => c.name.startsWith('K1 成交笔数')).detail, '70 笔 / 原 70 笔')
    assert.ok(Math.abs(replay.reconcile.recomputed.cagr - 0.16079785858) < 1e-9)
    assert.equal(legacy.summary.benchmark.cagr, 2.918388) // B0
    assert.match(legacy.summary.caveat, /264\.22%/) // M
    assert.ok(legacy.overlays.some(o => o.id === 'nav-m'))
    assert.equal(legacy.nav.strategy[0][1], 1)
    assert.equal(replay.nav.strategy[0][1], 1) // 各段独立起算
    assert.ok(legacy.reconcile.checks.every(c => c.ok) && replay.reconcile.checks.every(c => c.ok) && forward.reconcile.checks.every(c => c.ok))
    assert.equal(forward.trades.length, 0)
    assert.ok(forward.segments.some(s => s.kind === 'forward') && forward.segments.some(s => s.kind === 'gap'))
    assert.ok(r.bars.every(b => b.shape === 'close' && b.freq === 'D'))
    assert.equal(fs.readdirSync(path.join(dir, 'bars')).length, 4)
    for (const x of r.written.filter(w => w.rel.startsWith('bars/btcusd') && !w.rel.includes('forward'))) assert.ok(x.gzip < 80 * 1024, x.rel)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('已发布文件自洽：条目净值重算与 summary 一致，引用的行情分片存在且单一频率，BTC 分片 gzip < 80 KB', () => {
  const files = fs.readdirSync(KLINE_DIR).filter(f => /^l(004|039)-.*\.json$/.test(f))
  assert.ok(files.length >= 8, '先运行 export-l004.mjs / export-l039.mjs')
  for (const f of files) {
    const t = readKlineFile(f)
    for (const s of t.series) {
      const bars = readKlineFile(`bars/${s.seriesId}.json`)
      assert.equal(bars.seriesId, s.seriesId)
      assert.ok(['D', 'W', 'M'].includes(bars.freq))
      if (bars.shape === 'ohlc') assert.deepEqual(ohlcProblems(bars.bars.map(b => [b[0], b[1], b[2], b[3], b[4]])), [])
    }
    if (t.nav && t.summary.strategy.cagr !== null && t.reconcile.mode !== 'readings-only') {
      const periods = t.entryId.startsWith('l039') ? { yearDays: 365, basis: 'periods' } : {}
      const st = navStats(t.nav.strategy, periods)
      assert.ok(Math.abs(st.cagr - t.summary.strategy.cagr) / Math.max(1, Math.abs(st.cagr)) < 1e-3, `${f} cagr`)
      assert.ok(Math.abs(st.mdd - t.summary.strategy.mdd) < 1e-3, `${f} mdd`)
    }
    if (t.reconcile.mode === 'readings-only') {
      assert.deepEqual([t.reconcile.recomputed.cagr, t.reconcile.recomputed.mdd, t.nav], [null, null, undefined])
    } else {
      assert.ok(Math.abs(t.reconcile.recomputed.cagr - t.reconcile.expected.cagr) <= t.reconcile.tol)
      assert.ok(Math.abs(t.reconcile.recomputed.mdd - t.reconcile.expected.mdd) <= t.reconcile.tol)
      // 落盘文件重读：公开净值重算的年化、回撤与引擎值相差 ≤1e-6
      const periods = t.entryId.startsWith('l039') ? { yearDays: 365, basis: 'periods' } : {}
      const back = navStats(t.nav.strategy, periods)
      assert.ok(Math.abs(back.cagr - t.reconcile.recomputed.cagr) <= 1e-6 && Math.abs(back.mdd - t.reconcile.recomputed.mdd) <= 1e-6, `${f} 落盘重读`)
      assert.ok(t.summary.currentAsOf, `${f} currentAsOf`)
    }
    assert.ok(t.reconcile.checks.every(c => c.ok))
  }
  for (const f of fs.readdirSync(path.join(KLINE_DIR, 'bars')).filter(x => x.startsWith('btcusd-'))) {
    const buf = fs.readFileSync(path.join(KLINE_DIR, 'bars', f))
    assert.ok(zlib.gzipSync(buf).length < 80 * 1024, f)
  }
})

test('目录「现在」口径：研究条目以「研究窗口末」开头，排名卡级取前推条目，l004 无前推取影子运行；标签无内部 id；顺序前推垫底', () => {
  const mk = (entryId, rankId, kinds, current, day = '2026-11-27') => ({
    entryId, rankId, view: 'timing', identity: {}, series: [{ seriesId: 's', name: '某标的' }],
    segments: kinds.map(kind => ({ kind, label: `${kind}段` })), summary: { ruleText: 'r', current }, reconcile: { recomputed: { lastDay: day } },
  })
  const dir = tmp()
  try {
    const shadow = path.join(dir, 'broad.json')
    fs.writeFileSync(shadow, JSON.stringify({ asOf: '2026-12-18', hs300Bull: false, items: [{ index: '沪深 300', holding: true }, { index: '创业板指', holding: false, pending: null }] }))
    const a = buildIndex([mk('l004-510300', 'l004', ['research'], '空仓'), mk('l004-all', 'l004', ['research'], '空仓')], { shadowL004: shadow })
    const e = a.index.ranks.l004.entries
    assert.deepEqual(e.map(x => x.entryId), ['l004-all', 'l004-510300'])
    assert.equal(e[0].summary.current, '影子运行 2026-12-18：牛熊判定：熊市环境；持有 沪深 300；空仓 创业板指')
    assert.equal(e[1].summary.current, '研究窗口末（2026-11-27）：空仓')
    const b = buildIndex([mk('l039-forward', 'l039', ['gap', 'forward'], '空仓：等待'), mk('l039-legacy', 'l039', ['research'], '持有'), mk('l039-replay', 'l039', ['research'], '空仓')])
    const f = b.index.ranks.l039.entries
    assert.deepEqual(f.map(x => x.entryId), ['l039-legacy', 'l039-replay', 'l039-forward'])
    assert.equal(f[0].summary.current, '空仓：等待')
    assert.equal(f[1].summary.current, '研究窗口末（2026-11-27）：空仓')
    const c = buildIndex([mk('l087-x', 'l087', ['research'], '持有')])
    assert.equal(c.index.ranks.l087.entries[0].summary.current, '研究窗口末（2026-11-27）：持有（目前没有前推记录）')
    const d = buildIndex([mk('l069-forward', 'l069', ['forward'], 'x'), mk('l117-forward', 'l117', ['forward'], 'y')])
    assert.equal(d.index.ranks.l069.entries[0].label, '金银比＋VIX 前推（2026-12-01 起，只记录读数）')
    for (const r of Object.values(JSON.parse(JSON.stringify({ ...a.index.ranks, ...d.index.ranks, ...c.index.ranks })))) for (const x of r.entries) assert.doesNotMatch(x.label, /\bl\d{3}/)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('已发布 l039 / l004-all：分片按窗口列全、仓位按日、前推按记录器口径', () => {
  const replay = readKlineFile('l039-replay.json'), legacy = readKlineFile('l039-legacy.json'), fwd = readKlineFile('l039-forward.json')
  assert.deepEqual(legacy.series.map(s => s.seriesId.split('-').slice(3, 5).join('-')), ['2011-2017'])
  assert.deepEqual(replay.series.map(s => s.seriesId.split('-').slice(3, 5).join('-')), ['2018-2022', '2023-2026'])
  const days = new Map()
  for (const s of replay.series) for (const b of readKlineFile(`bars/${s.seriesId}.json`).bars) days.set(b[0], b)
  assert.equal([...days.keys()].sort()[0], '2018-01-01')
  const last = [...days.keys()].sort().at(-1)
  assert.equal(last, '2026-11-26')
  assert.equal(replay.trades.filter(t => t.status === 'filled').length, 70)
  for (const t of replay.trades) assert.ok(days.has(t.exec), `成交日 ${t.exec} 有行情`)
  assert.equal(fwd.reconcile.mode, 'readings-only')
  assert.equal(fwd.summary.tradeCount, null)
  assert.match(fwd.reconcile.checks[0].detail, /^19\/19/)
  assert.match(fwd.summary.ruleText, /留档日/)
  assert.match(legacy.summary.current, /期末估值时持仓/)
  // l004-all 的 positions 逐日，与 nav 同日期
  const all = readKlineFile('l004-all.json')
  assert.equal(all.positions.length, all.nav.strategy.length)
  assert.deepEqual(all.positions.map(p => p[0]), all.nav.strategy.map(p => p[0]))
  const p = new Map(all.positions)
  assert.ok(Math.abs(p.get('2019-03-12') - 0.8155484) < 1e-5) // 评审核对值
  for (const f of fs.readdirSync(KLINE_DIR).filter(x => /^l(004|039)-.*\.json$/.test(x))) {
    assert.ok(zlib.gzipSync(fs.readFileSync(path.join(KLINE_DIR, f))).length <= 100 * 1000, `${f} gzip ≤ 100 KB`)
  }
})
