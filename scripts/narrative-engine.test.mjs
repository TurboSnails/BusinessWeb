import test from 'node:test'
import assert from 'node:assert/strict'
import {
  Calibrator, buildPanel, crossSection, lifecycle, parseConceptDetail, parseConceptList, parseThsWeekly, pctRanks, replay,
  shrunk, toWeekly, weekKey, worryTrack, WORRIES, forwardMaxDrawdown, gapQuadrant, predictionStats,
} from './lib/narrative-engine.mjs'
import { lastWeekComplete, resolveLedger } from './narrative-engine.mjs'
import { exact } from './lib/dataset-specs/narrative.mjs'

test('parseThsWeekly: price 四元组还原收盘、年份按 sortYear 分配', () => {
  const body = 'quotebridge_v4_line_bk_885556_11_all(' + JSON.stringify({
    start: '20141226', priceFactor: 1000, sortYear: [[2014, 1], [2015, 2]],
    price: '960004,38996,49148,16776,964820,8501,59842,59842,1024731,908,39224,27108',
    volumn: '100,200,300', dates: '1226,0102,0109',
  }) + ')'
  const s = parseThsWeekly(body)
  assert.deepEqual(s.dates, ['2014-12-26', '2015-01-02', '2015-01-09'])
  assert.equal(s.close[0], 976.78)
  assert.equal(s.close[1], 1024.662)
  assert.deepEqual(s.vol, [100, 200, 300])
})

test('parseThsWeekly: sortYear 比 dates 多一根时按 MMDD 倒退推年份', () => {
  const body = 'x(' + JSON.stringify({ start: '20151225', priceFactor: 100, sortYear: [[2015, 1], [2016, 2]], price: '100,0,0,1,100,0,0,2', volumn: '1,1', dates: '1225,0108' }) + ')'
  assert.deepEqual(parseThsWeekly(body).dates, ['2015-12-25', '2016-01-08'])
  assert.throws(() => parseThsWeekly('x(' + JSON.stringify({ start: '20150101', priceFactor: 100, price: '1,1', dates: '0101,0108' }) + ')'))
})

test('parseConceptList / parseConceptDetail', () => {
  const list = parseConceptList('<a href="http://q.10jqka.com.cn/gn/detail/code/309121/" target="_blank">AI PC</a><a href="http://q.10jqka.com.cn/gn/detail/code/309121/" target="_blank">AI PC</a>')
  assert.deepEqual(list, [{ pageCode: '309121', name: 'AI PC' }])
  const html = `<h4>定义</h4>\n<p style="x">AIPC具有<b>五大</b>特性</p><h3>AI PC<span>886071</span></h3><input type="hidden" id="clid" value='886071'>
  <tbody><tr><td>1</td><td><a>603890</a></td><td><a>春秋电子</a></td><td>13.43</td><td>6.76</td><td>0.85</td><td>0</td><td>1</td><td>1</td><td>1</td><td>1</td><td>1</td><td>58.62亿</td><td>35.2</td></tr></tbody>`
  const d = parseConceptDetail(html)
  assert.equal(d.code, '886071')
  assert.equal(d.name, 'AI PC')
  assert.equal(d.definition, 'AIPC具有五大特性')
  assert.deepEqual(d.members, [{ code: '603890', name: '春秋电子', floatCapYi: 58.6, pe: 35.2 }])
})

test('pctRanks: 并列取平均名次，null 保持 null', () => {
  assert.deepEqual(pctRanks([3, null, 1, 3]), [0.75, null, 0, 0.75])
})

test('weekKey: 同一周不同收盘日映射到同一周一', () => {
  assert.equal(weekKey('2026-12-11'), '2026-12-07')
  assert.equal(weekKey('2026-12-10'), '2026-12-07')
  assert.equal(weekKey('2026-12-14'), '2026-12-14')
})

test('lifecycle: 过热优先于扩张', () => {
  const r = { rk: { r4: 0.9, r13: 0.95, r26: 0.9, r52: 0.9 }, f: { vr: 2, dist: 0.1, dd: 0 }, peak26: 0.9, peak52: 0.9 }
  assert.equal(lifecycle(r), 'overheated')
  assert.equal(lifecycle({ ...r, f: { vr: 1, dist: 0.1, dd: 0 } }), 'expanding')
  assert.equal(lifecycle({ rk: { r4: 0.2, r13: 0.3, r26: 0.3, r52: 0.5 }, f: { vr: 1, dist: -0.1, dd: -0.3 }, peak26: 0.5, peak52: 0.9 }), 'ended')
})

test('gapQuadrant: 低估增长要求处在上升阶段', () => {
  const base = { rk: { r4: 0.6 }, f: { dd: -0.02, persist13: 0.6, persist26: 0.6 } }
  assert.equal(gapQuadrant({ ...base, state: 'validating', scores: { support: 70, pricing: 40, heat: 50 } }), 'underGrowth')
  assert.equal(gapQuadrant({ ...base, state: 'dormant', scores: { support: 70, pricing: 40, heat: 50 } }), null)
})

test('Calibrator: 只有到期的预测计入置信度', () => {
  const c = new Calibrator()
  c.add({ key: 'k', verifyIdx: 5 })
  c.add({ key: 'k', verifyIdx: 9 })
  c.advance(4, () => ({ hit: true }))
  assert.deepEqual(c.confidence('k'), { p: 0.5, n: 0 })
  c.advance(5, () => ({ hit: true }))
  assert.deepEqual(c.confidence('k'), { p: Math.round(shrunk(1, 1) * 1000) / 1000, n: 1 })
})

test('forwardMaxDrawdown', () => {
  assert.ok(Math.abs(forwardMaxDrawdown([100, 90, 110, 80], 0, 3) + 0.2) < 1e-12)
  assert.equal(forwardMaxDrawdown([100, 90], 0, 3), null)
})

// ---------------------------------------------------------------- 时点纪律：未来数据变了，过去的读数和预测不能变

function synthPanel(weeks = 160, nConcepts = 30, seed = 7, tamperFrom = null) {
  let s = seed
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647 }
  const dates = Array.from({ length: weeks }, (_, k) => new Date(Date.UTC(2015, 0, 2 + 7 * k)).toISOString().slice(0, 10))
  const bench = { dates: [], close: [] }
  let b = 1000
  const series = {}
  const catalog = []
  for (let c = 0; c < nConcepts; c++) {
    const code = String(885000 + c)
    series[code] = { dates: [], close: [], vol: [] }
    catalog.push({ code, name: `概念${c}` })
  }
  const lvl = Array(nConcepts).fill(1000)
  dates.forEach((d, k) => {
    const tamper = tamperFrom !== null && k >= tamperFrom
    b *= 1 + (rnd() - 0.5) * 0.04 + (tamper ? 0.05 : 0)
    bench.dates.push(d); bench.close.push(b)
    for (let c = 0; c < nConcepts; c++) {
      const drift = (c % 5 - 2) * 0.002
      lvl[c] *= 1 + drift + (rnd() - 0.5) * 0.06 + (tamper ? (c % 2 ? 0.1 : -0.1) : 0)
      const code = String(885000 + c)
      series[code].dates.push(d); series[code].close.push(lvl[c]); series[code].vol.push(1e6 * (1 + rnd()))
    }
  })
  return buildPanel([{ year: 2015, benchmark: bench, series }], catalog)
}

function synthMacro(panel, tamperFrom = null) {
  const out = { __n: panel.dates.length }
  for (const name of ['VIX', 'ofr-fsi', 'DFII10', 'DTWEXBGS', 'copper', 'gold', 'sox', 'ssec', 'hsi', 'ixic', 'rut']) {
    out[name] = panel.dates.map((_, k) => 100 + 10 * Math.sin(k / 7 + name.length) + (tamperFrom !== null && k >= tamperFrom ? 50 : 0))
  }
  return out
}

test('回放不看未来：篡改第 120 周以后的数据，第 119 周及以前的横截面与预测完全一致', () => {
  const a = synthPanel(160, 30, 7, null)
  const b = synthPanel(160, 30, 7, 120)
  const ra = replay(a, synthMacro(a), { startIdx: 52, topN: 5, maxPerState: 3 })
  const rb = replay(b, synthMacro(b, 120), { startIdx: 52, topN: 5, maxPerState: 3 })
  const pick = (r) => r.predictions.filter(p => p.idx <= 119).map(p => [p.id, p.confidence, p.claim, p.basis])
  assert.ok(pick(ra).length > 20)
  assert.deepEqual(pick(rb), pick(ra))
  const wa = ra.weeks.filter(w => w.i <= 119).map(w => [w.date, w.counts, w.top, w.worries])
  const wb = rb.weeks.filter(w => w.i <= 119).map(w => [w.date, w.counts, w.top, w.worries])
  assert.deepEqual(wb, wa)
  // 篡改后的数据确实改变了之后的读数（测试本身有效）
  assert.notDeepEqual(rb.weeks.filter(w => w.i >= 125).map(w => w.counts), ra.weeks.filter(w => w.i >= 125).map(w => w.counts))
})

test('置信度只用此前已到期的预测：第一周全部是先验 50%', () => {
  const p = synthPanel(120, 20)
  const r = replay(p, synthMacro(p), { startIdx: 52, topN: 5, maxPerState: 3 })
  const first = r.predictions.filter(x => x.idx === 52)
  assert.ok(first.length > 0)
  for (const x of first) { assert.equal(x.confidence, 0.5); assert.equal(x.calibN, 0) }
  for (const x of r.predictions) assert.ok(x.verifyIdx > x.idx)
})

test('crossSection: 预热不足 26 周的概念不参与', () => {
  const p = synthPanel(60, 10)
  p.concepts[0].first = 40
  for (let k = 0; k < 40; k++) p.concepts[0].close[k] = null
  const rows = crossSection(p, 59, new Map())
  assert.ok(!rows.some(r => r.code === p.concepts[0].code))
  assert.equal(rows.length, 9)
})

test('担忧强度：百分位只用过去 260 周，前 104 周为空', () => {
  const p = synthPanel(160, 5)
  const m = synthMacro(p)
  const t = worryTrack(WORRIES[0], m)
  assert.equal(t.intensity[100], null)
  assert.ok(Number.isFinite(t.intensity[150]))
  const m2 = synthMacro(p, 155)
  const t2 = worryTrack(WORRIES[0], m2)
  assert.deepEqual(t2.intensity.slice(0, 155), t.intensity.slice(0, 155))
})

test('toWeekly: 取 ≤ 周收盘日的最后值，超过 10 天的旧值不用', () => {
  const s = { dates: ['2026-01-01', '2026-01-05', '2026-02-20'], values: [1, 2, 3] }
  assert.deepEqual(toWeekly(s, ['2026-01-02', '2026-01-09', '2026-02-06', '2026-02-20']), [1, 2, null, 3])
})

test('predictionStats: 按 kind × horizon 汇总，只计已结算', () => {
  const preds = [
    { kind: 'theme.excess', horizon: 4, direction: 1, code: 'a', week: '2020-01-03', confidence: 0.6, outcome: { hit: true, excess: 0.05 } },
    { kind: 'theme.excess', horizon: 4, direction: 1, code: 'a', week: '2020-01-10', confidence: 0.6, outcome: { hit: false, excess: -0.01, reason: 'noise' } },
    { kind: 'theme.excess', horizon: 4, direction: 1, week: '2020-01-17', confidence: 0.6 },
  ]
  const [g] = predictionStats(preds)
  assert.equal(g.n, 2)
  assert.equal(g.distinct, 1)
  assert.equal(g.hitRate, 0.5)
  assert.deepEqual(g.reasons, { noise: 1 })
})

test('lastWeekComplete', () => {
  assert.equal(lastWeekComplete('2026-12-11', new Date('2026-12-14T02:00:00Z')), true) // 下周一
  assert.equal(lastWeekComplete('2026-12-14', new Date('2026-12-14T09:00:00Z')), false) // 周一盘后
  assert.equal(lastWeekComplete('2026-12-18', new Date('2026-12-18T09:00:00Z')), true) // 周五 17:00
  assert.equal(lastWeekComplete('2026-12-18', new Date('2026-12-18T06:00:00Z')), false) // 周五 14:00
  // 抓取中断、数据停在周三：到了周六、下周一也不算走完
  assert.equal(lastWeekComplete('2026-12-23', new Date('2026-12-26T01:00:00Z')), false)
  assert.equal(lastWeekComplete('2026-12-23', new Date('2026-12-28T09:10:00Z')), false)
  // 春节 2027-02-05（周五）起休市：周四就是那一周的最后一个交易日
  assert.equal(lastWeekComplete('2027-02-04', new Date('2027-02-06T01:00:00Z')), true)
  assert.equal(lastWeekComplete('2027-02-04', new Date('2027-02-04T06:00:00Z')), false)
})

test('台账：没走完的周不拿来结算「未来 1 周」', () => {
  const week = '2026-12-18', dates = ['2026-12-11', '2026-12-18', '2026-12-23']
  const run = lastDone => resolveLedger({ dates, concepts: [], bench: [1, 1, 1] }, {}, {}, () => null, lastDone).filter(p => p.week === week && p.horizon === 1)
  const early = run(1)
  assert.ok(early.length > 0)
  assert.ok(early.every(p => p.outcome === null))
})

test('这周还没走完不算「部分未更新」；跨资产数据缺了或落后太久才算', () => {
  const status = (radar, weekComplete = false) =>
    exact['narrative-engine.json'].derive({ week: '2026-12-23', weekComplete, sources: [{ id: 'market-radar', asOf: radar }] }).status
  assert.equal(status('2026-12-18'), 'complete')
  assert.equal(status('2026-12-01', true), 'partial')
  assert.equal(status(null, true), 'partial')
})
