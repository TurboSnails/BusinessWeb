// 第二批导出（l110 / l152 / l087）的小测试：纯函数与前推条目的对账敏感性。运行：node --test scripts/strategy-kline/export-batch2.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { ROOT } from './lib/envelope.mjs'
import { correctedTiming, weightSeries, simulate } from './lib/l110.mjs'
import { buildForward as forward110 } from './export-l110.mjs'
import { buildForward as forward087 } from './export-l087.mjs'
import { recompute } from './lib/l152.mjs'

const rec110 = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/lv-timing-forward/l110.json')))
const rec087 = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/limitdown-forward/l087.json')))

test('l110 修正版影子仓位：金叉 + 牛市次日收盘买，死叉次日收盘卖（i ≥ 121 才有信号）', () => {
  const n = 130
  const gold = new Array(n).fill(false), dead = new Array(n).fill(false), bull = new Array(n).fill(true)
  gold[125] = true; dead[128] = true
  const pos = correctedTiming(gold, dead, bull)
  assert.equal(pos[125], 0); assert.equal(pos[126], 1); assert.equal(pos[128], 1); assert.equal(pos[129], 0)
  gold[125] = false; gold[100] = true // 暖机内的金叉不出信号
  assert.equal(correctedTiming(gold, dead, bull).every(v => v === 0), true)
})

test('l110 底仓：z ≥ 1 → 0.7，> −1 → 0.5，其余 0.3，次日生效（shift）', () => {
  const rows = Array.from({ length: 500 }, (_, i) => [`2010-01-${String(i).padStart(4, '0')}`, i < 499 ? 3 + (i % 7) * 0.01 : 9])
  const cal = rows.map(r => r[0]).slice(-3)
  const w = weightSeries(rows, cal)
  assert.equal(w.w.length, 3)
  assert.ok(Number.isNaN(w.wShift[0]))
  assert.equal(w.wShift[2], w.w[1])
})

test('l110 simulate：指数不动、权重不变时净值只剩年费与现金利息（无换手成本）', () => {
  const cal = ['a', 'b', 'c', 'd']
  const r = simulate({ weight: [0.5, 0.5, 0.5, 0.5], timing: [0, 0, 0, 0], rlv: [NaN, 0, 0, 0], rhs: [NaN, 0, 0, 0], start: 1, cal })
  assert.equal(r.nav.length, 4)
  const day = 0.5 * (1 - 0.002 / 252) + 0.5 * (1 + 0.015 / 252) // 红利低波腿 50% 扣年费，其余 50% 现金计息
  assert.ok(Math.abs(r.nav[3] - day ** 3) < 1e-7) // 两腿漂移的恢复成本只有 1e-8 量级
  assert.deepEqual(r.hsW, [0, 0, 0, 0])
})

test('l110 前推条目：真实记录可导出，净值被篡改时对账失败', () => {
  const rec = rec110()
  const ok = forward110(rec, 'deadbeef0000')
  assert.equal(ok.track.reconcile.mode, 'readings-only')
  assert.equal(ok.track.reconcile.recomputed.cagr, null)
  const bad = rec110(); bad.nav.LVF2[3] += 0.01
  assert.throws(() => forward110(bad, 'deadbeef0000'), /读数核对失败/)
})

test('l087 前推条目：缺测与零触发分开；读数被改成触发而逐日账没改，对账失败', () => {
  const rec = rec087()
  const ok = forward087(rec, 'deadbeef0000')
  assert.equal(ok.track.trades.length, 0)
  assert.match(ok.track.summary.current, /缺测 2 个交易日/)
  assert.match(ok.track.summary.current, /明确为未触发/)
  const bad = rec087(); bad.readings[2] = [bad.readings[2][0], 0.06, 321, 5353, 1, 300]
  assert.throws(() => forward087(bad, 'deadbeef0000'), /读数核对失败/)
})

test('l152 recompute：不再平衡时 nav = 红利低波一半 + 四子账户均值的一半，暴露只算在场的子账户', () => {
  const dates = ['d0', 'd1', 'd2']
  const frame = {
    dates, lv: [1, 1.1, 1.21],
    t: { 510300: [1, 1, 1], 510500: [1, 1, 1], 512100: [1, 1, 1], 159915: [1, 2, 2] },
    p: { 510300: [0, 0, 0], 510500: [0, 0, 0], 512100: [0, 0, 0], 159915: [1, 1, 0] },
    h: { 510300: [1, 1, 1], 510500: [1, 1, 1], 512100: [1, 1, 1], 159915: [1, 2, 2] },
  }
  const r = recompute(frame)
  assert.ok(Math.abs(r.nav[2] - (0.5 * 1.21 + 0.125 * (3 + 2))) < 1e-12)
  assert.ok(Math.abs(r.expo[0] - (0.5 + 0.125) / 1) < 1e-12)
  assert.ok(Math.abs(r.expo[2] - 0.5 * 1.21 / (0.5 * 1.21 + 0.625)) < 1e-12)
})

// ---------- 审查修订（review-data-codex-b2）----------
import { verifyManifest } from './lib/l110.mjs'
const KL = path.join(ROOT, 'public/data/strategy-kline')
const readEntry = id => JSON.parse(fs.readFileSync(path.join(KL, `${id}.json`))).data

test('l087 半仓窗口收益截至恢复收盘：第一窗与 2016-03-29 一笔锁定', () => {
  const t = readEntry('l087-s1').trades.filter(x => x.ret !== undefined)
  assert.equal(t.length, 20)
  const near = (a, b) => Math.abs(a - b) < 5e-7
  const a = t.find(x => x.exec === '2013-07-23'), b = t.find(x => x.exec === '2016-03-29')
  assert.ok(near(a.ret, 0.027012) && near(a.benchRet, 0.053376), `${a.ret} ${a.benchRet}`)
  assert.ok(near(b.ret, -0.04699) && near(b.benchRet, -0.098566), `${b.ret} ${b.benchRet}`)
  assert.match(a.reason, /2013-06-26 至 2013-07-23/)
})

test('l152 按 legs[0].code 配对：152 个已平往返、0 个跨代码；series 含五只', () => {
  const t = readEntry('l152-base')
  assert.deepEqual(t.series.map(s => s.code).sort(), ['159915', '510300', '510500', '512100', '512890'])
  const open = new Map()
  let closed = 0, cross = 0
  for (const e of t.trades) {
    if (e.status !== 'filled') continue
    const code = e.legs[0].code
    assert.ok(code)
    if (e.side === 'buy') open.set(code, e)
    else if (e.side === 'sell') { if (open.has(code)) { closed++; open.delete(code) } else cross++ }
  }
  const researchSells = t.trades.filter(e => e.side === 'sell' && e.status === 'filled' && e.segment === 'research').length
  assert.equal(researchSells, 152); assert.equal(closed, 152); assert.equal(cross, 0)
  assert.ok(t.trades.some(e => e.status === 'pending'))
  assert.match(t.notes.join(''), /1\/0 只表示该腿满仓\/空仓/)
})

test('l110 拼接分片：冻结清单对每个依赖与最终序列复验', () => {
  for (const f of fs.readdirSync(path.join(KL, 'bars')).filter(x => /^h(00300|20269)-csindex-tr-[0-9a-f]{8}\.sources\.json$/.test(x))) {
    const m = JSON.parse(fs.readFileSync(path.join(KL, 'bars', f))).data
    const bars = JSON.parse(fs.readFileSync(path.join(KL, 'bars', f.replace('.sources', '')))).data
    assert.deepEqual(verifyManifest(m, bars.bars), [])
    assert.equal(bars.frozen.file, `public/data/strategy-kline/bars/${f}`)
    const bad = structuredClone(m); bad.dependencies[0].sha256 = '0'.repeat(64)
    assert.ok(verifyManifest(bad, bars.bars).length > 0)
  }
})

test('l110 前推：遇死叉后的卖出事件：信号日取死叉日、次日收盘卖', async () => {
  const { derive } = await import('../lib/lv-timing-forward.mjs')
  const mk = (extra) => {
    const rec = rec110()
    const col = Object.fromEntries(rec.columns.map((c, i) => [c, i]))
    const base = rec.days.at(-1)
    // 12-18 持有；12-21 金叉次日买入当天（shadow 1, dead 1）；12-22 卖出（shadow 0）
    const d1 = [...base]; d1[col.date] = '2026-12-21'; d1[col.dead] = 1; d1[col.h00300] = base[col.h00300] * 1.001
    const d2 = [...base]; d2[col.date] = '2026-12-22'; d2[col.shadow] = 0; d2[col.wHsF2] = 0; d2[col.wHsMix] = 0; d2[col.dead] = 0; d2[col.h00300] = base[col.h00300]
    rec.days = [...rec.days, d1, d2]; rec.asOf = '2026-12-22'
    Object.assign(rec, derive({ days: rec.days, missing: rec.missing, frozen: true }))
    return { rec, col, extra }
  }
  // 前一行 dead=1 且持有，下一行 shadow 变 0
  const { rec, col } = mk()
  rec.days[rec.days.length - 2][col.dead] = 1
  const out = forward110(rec, 'deadbeef0000').track
  const sell = out.trades.find(t => t.side === 'sell')
  assert.equal(sell.exec, '2026-12-22')
  assert.equal(sell.signal, '2026-12-21') // 前一行 dead=1 且已持有 → 次日卖，信号日是死叉日
  assert.match(sell.reason, /推迟到下一交易日/)
  assert.match(out.notes.join(''), /买入当天就死叉，则推迟到下一交易日收盘卖出/)
})

test('l087 前推：新触发后 current/positions/trades 用 exposureNext（降仓当日收盘就体现）', () => {
  const rec = rec087()
  const cal = rec.closes.map(r => r[0]), n = cal.length
  const ti = cal.indexOf('2026-12-17')
  rec.readings = rec.readings.map(r => (r[0] === '2026-12-17' ? [r[0], 0.06, 321, 5357, 1, 300] : r))
  const e = cal.map((_, j) => (j >= ti + 2 && j <= ti + 21 ? 0.5 : 1))
  const cash = rec.params.cashAnnual / 252
  rec.daily = rec.daily.map(row => { const j = cal.indexOf(row[0]); const R = rec.closes[j][1] / rec.closes[j - 1][1] - 1; return [row[0], e[j], e[j] * R + (1 - e[j]) * cash - rec.params.cost * Math.abs(e[j] - e[j - 1]), R] })
  let v = 1; for (const row of rec.daily) v *= 1 + row[2]
  rec.summary = { ...rec.summary, strategyTotal: v - 1 }
  rec.state = { ...rec.state, exposureNext: 0.5, lastTrigger: '2026-12-17' }
  const { track } = forward087(rec, 'deadbeef0000')
  assert.deepEqual(track.positions.at(-1), [cal[n - 1], 0.5])
  assert.match(track.summary.current, /半仓/)
  assert.equal(track.trades.length, 1)
  assert.equal(track.trades[0].exec, cal[n - 1]); assert.equal(track.trades[0].signal, '2026-12-17')
})
