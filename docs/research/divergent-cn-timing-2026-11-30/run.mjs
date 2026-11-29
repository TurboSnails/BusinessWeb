// L-075 主实现：A 股「按专长分工」的择时合成（发散性再研究 E 组）。严格按冻结的 SPEC.md（b8e2b5f3）。
// 输入均校验 SHA-256；朋友择时直接 import scripts/research/etf-strategy-oos/strategies.mjs（L-056 同一份）。
// 用法（仓库根目录）：node docs/research/divergent-cn-timing-2026-11-30/run.mjs → 同目录 results.json（确定性）
import fs from 'node:fs'
import crypto from 'node:crypto'
import path from 'node:path'

const HERE = path.dirname(new URL(import.meta.url).pathname)
const ROOT = path.resolve(HERE, '../../..')
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex')
const fail = (m) => { throw new Error('断言失败：' + m) }

const FILES = {
  strategies: ['scripts/research/etf-strategy-oos/strategies.mjs', '9570a34bd55439245012b9b8bfb2a2143b8d92acb346a301704501bb9edbbb82'],
  l056InputsClean: ['docs/research/etf-timing-confirm-2005-2026-11-28/inputs-clean.json', '353b80a5b6f2b8c0091608b89149b2abfa5a53a70eb94054a8ed06a8fbd34cb0'],
  l018Inputs: ['docs/research/etf-volume-2026-11-25/inputs.json', '3f1836349d6a1566e58c85f9d5c987514db71c9ea2f83d7b909bbbf83294e8e5'],
  inputsExtra: ['docs/research/etf-timing-lowvol-2026-11-29/inputs-extra.json', '8d8b98b0ea89092ae82bcde88d8db2d2b0d785b0756b30af057c93afc841a4df'],
  ldSeries: ['docs/research/divergent-cn-timing-2026-11-30/ld-series.json', '837bd14df9787e2b1c324022da54e9f1ecc7c100dbb4da3033856e5de8600c61'],
  counts: ['docs/research/lowvol-core-cn-2026-11-28/counts.json', 'd2d0e13d48989a39b318cf31e2b4ea5e4f63e24481d85a72c53df75d2cad9dda'],
  hk0: ['data-raw/divergent-cn-timing/em-2800-fqt0.json', '2bdb068ceb5885bdabf0c00349cdf134424b2ce2ed55b9a65f514b933637bfd0'],
  hk2: ['data-raw/divergent-cn-timing/em-2800-fqt2.json', 'df6a9b15f5e2c3335c4ecc974ca4cbc4ba4dae189becd77fd7ce040c312c890f'],
}
const inputs = {}, bufs = {}
for (const [k, [file, want]] of Object.entries(FILES)) {
  bufs[k] = fs.readFileSync(path.join(ROOT, file))
  const got = sha256(bufs[k])
  if (got !== want) fail(`${file} SHA-256 不符：${got}`)
  inputs[file] = got
}
const { ratioTiming, timingGold, COST } = await import(path.join(ROOT, FILES.strategies[0]))
if (COST !== 0.001) fail('COST')

const TARGETS = ['H00300', 'H00905', 'H00852', 'H00016', 'H00922', 'H00986', 'H00987', 'H00988', 'H00989', 'H00990', 'H00991', 'H00992', 'H00993', 'H00994', 'H00995']
const TIMING = ['000300', '000922']
const FAKE = new Set(['2012-01-01', '2016-01-01', '2020-01-01', '2024-01-01'])
const A_END = '2010-12-31', L018_END = '2026-11-25', END = '2026-11-27'
const MAIN = ['2006-02-06', '2023-10-31']
const HALVES = [['2006-02-06', '2014-12-31'], ['2015-01-05', '2023-10-31']]
const REPORT = ['2023-11-01', '2026-11-25']
const BIG4 = { 2008: ['2007-10-16', '2008-11-04'], 2015: ['2015-06-08', '2016-01-28'], 2018: ['2018-01-24', '2019-01-03'], '2021-23': ['2021-02-10', '2023-10-31'] }
const CASH = 0.015 / 252

// ---------- 拼接（与 L-062 run.mjs 相同） ----------
const CLEAN = JSON.parse(bufs.l056InputsClean).series
const L018 = JSON.parse(bufs.l018Inputs)
const EXTRA = JSON.parse(bufs.inputsExtra)
const closes = {}
for (const code of [...TIMING, ...TARGETS]) {
  const src = (L018.targets[code] ?? L018.timing[code]).rows
  const a = CLEAN[code], b = src.filter(([d]) => d >= '2004-12-31' && d <= A_END && d !== '2008-01-01')
  if (a.length !== b.length || a.some(([d, c], i) => d !== b[i][0] || c !== b[i][1])) fail(`${code} L-018 与 inputs-clean 不一致`)
  const mid = src.filter(([d]) => d > A_END && d <= L018_END && !FAKE.has(d)).map(([d, c]) => [d, c])
  const tail = EXTRA.tail.series[code], midMap = new Map(mid)
  for (const [d, c] of tail) if (d <= L018_END && midMap.get(d) !== c) fail(`${code} 尾段 ${d} 与 L-018 不一致`)
  const rows = [...a, ...mid, ...tail.filter(([d]) => d > L018_END && d <= END)]
  for (let i = 1; i < rows.length; i++) if (!(rows[i][0] > rows[i - 1][0])) fail(`${code} 日期不递增`)
  closes[code] = rows
}
const toBars = (rows) => rows.map(([date, close]) => ({ date, open: close, high: close, low: close, close }))
const BARS = Object.fromEntries(Object.entries(closes).map(([c, rows]) => [c, toBars(rows)]))
const cal = BARS.H00300.map((b) => b.date)
const N = cal.length
for (const c of [...TARGETS, '000922']) if (BARS[c].map((b) => b.date).join() !== cal.join()) fail(`${c} 交易日历不同`)
const IDX = new Map(cal.map((d, i) => [d, i]))
const idx = (d) => { const i = IDX.get(d); if (i === undefined) fail(`${d} 不是交易日`); return i }
const idxLE = (d) => { let lo = 0, hi = N - 1, ans = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (cal[m] <= d) { ans = m; lo = m + 1 } else hi = m - 1 } return ans }
// 000300 价格按日历前值填（缺 2018-06-18）
const P300 = (() => { const m = new Map(closes['000300']); const out = []; let last; for (const d of cal) { if (m.has(d)) last = m.get(d); out.push(last) } return out })()
{ const miss = cal.filter((d) => !closes['000300'].some(([x]) => x === d)); if (miss.join() !== '2018-06-18') fail('000300 缺日 ' + miss.join()) }
const CL = Object.fromEntries(TARGETS.map((c) => [c, closes[c].map((r) => r[1])]))
const RET = Object.fromEntries(TARGETS.map((c) => [c, CL[c].map((v, i) => (i ? v / CL[c][i - 1] - 1 : 0))]))

// ---------- 成交额过热 H ----------
const amtRows = L018.timing['000300'].rows.filter(([d]) => !d.endsWith('-01-01') && d <= L018_END)
const heatByDate = new Map()
for (let j = 269; j < amtRows.length; j++) {
  let s20 = 0, sBase = 0
  for (let k = j - 19; k <= j; k++) s20 += amtRows[k][2]
  for (let k = j - 269; k <= j - 20; k++) sBase += amtRows[k][2]
  heatByDate.set(amtRows[j][0], (s20 / 20) / (sBase / 250))
}
const heatRatio = [], heatDate = [] // 日历上取 ≤ 当日最近一个 000300 交易行
{ let last = null; const amtDates = new Set(amtRows.map((r) => r[0])); for (const d of cal) { if (amtDates.has(d) && heatByDate.has(d)) last = heatByDate.get(d); if (amtDates.has(d) && !heatByDate.has(d)) last = null; heatRatio.push(d <= L018_END ? last : null) } }
const sigH = heatRatio.map((x) => x !== null && x >= 2)

// ---------- 跌停占比 K ----------
const LDROWS = JSON.parse(bufs.ldSeries).rows
const ldMap = new Map(LDROWS.map((r) => [r[0], r[1]]))
const ldMissing = cal.filter((d) => d >= '2005-01-04' && d <= '2023-10-31' && !ldMap.has(d))
const ldExtra = LDROWS.filter((r) => !IDX.has(r[0])).map((r) => r[0])
const ld = cal.map((d) => (ldMap.has(d) ? ldMap.get(d) : null))
const ldAvail = (i) => cal[i] >= '2005-01-04' && cal[i] <= '2023-10-31'
const trigK = (th) => ld.map((x) => x !== null && x >= th)
const holdExposure = (trig, hold = 20, cut = 0.5) => { const e = new Array(N).fill(1); for (let t = 0; t < N; t++) if (trig[t]) for (let s = t + 2; s <= Math.min(N - 1, t + hold + 1); s++) e[s] = cut; return e }
const eK = holdExposure(trigK(0.05))

// ---------- 动量 M ----------
const H = CL.H00300
const sigM = H.map((v, t) => t >= 250 && v / H[t - 250] - 1 < 0)
const momAvail = (t) => t >= 250
// 状态信号 → 仓位（t 的信号作用于 t+2）
const stateExposure = (sig, cut = 0.5) => { const e = new Array(N).fill(1); for (let s = 2; s < N; s++) if (sig[s - 2]) e[s] = cut; return e }
const eM = stateExposure(sigM), eH = stateExposure(sigH)
const lag2 = (arr) => arr.map((_, s) => (s >= 2 ? arr[s - 2] : false))
const activeK = eK.map((e) => e < 1), activeM = lag2(sigM), activeH = lag2(sigH)
const minOf = (...es) => es[0].map((_, s) => Math.min(...es.map((e) => e[s])))
const voteOf = (step, ...acts) => acts[0].map((_, s) => 1 - step * acts.reduce((n, a) => n + (a[s] ? 1 : 0), 0))
const C1 = minOf(eK, eM, eH)
const C2 = voteOf(0.25, activeK, activeM, activeH)

// ---------- 朋友择时（L-056 主口径） ----------
const bull = ratioTiming(BARS['000300'], BARS['000922'])
const friendPos = {}
for (const c of TARGETS) friendPos[c] = timingGold(BARS[c], bull, { fill: 'close' }).pos
const friendExp = (c, outLevel = 0) => friendPos[c].map((_, s) => (s >= 1 ? (friendPos[c][s - 1] ? 1 : outLevel) : 1))
const eF01 = friendExp('H00300', 0), eFhalf = friendExp('H00300', 0.5)

// ---------- 记账 ----------
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length
const sd = (a) => { const m = mean(a); return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1)) }
function series(e, R, i0, i1, cost = 0.001, prevE = null) {
  const r = []; let prev = prevE ?? e[i0 - 1]
  for (let s = i0; s <= i1; s++) { r.push(e[s] * R[s] + (1 - e[s]) * CASH - cost * Math.abs(e[s] - prev)); prev = e[s] }
  return r
}
function stats(r) {
  const ex = r.map((x) => x - CASH)
  let nav = 1, peak = 1, mdd = 0, pk = 0, tr = 0, pkI = 0
  for (let j = 0; j < r.length; j++) { nav *= 1 + r[j]; if (nav > peak) { peak = nav; pkI = j } const dd = nav / peak - 1; if (dd < mdd) { mdd = dd; pk = pkI; tr = j } }
  return { ann: nav ** (252 / r.length) - 1, sigma: sd(r) * Math.sqrt(252), sharpe: mean(ex) / sd(r) * Math.sqrt(252), mdd, total: nav - 1, mddIdx: [pk, tr] }
}
function segRet(r, i0, a, b) { // 从 a 日收盘到 b 日收盘
  const ia = idx(a) - i0, ib = idx(b) - i0; let v = 1; for (let j = ia + 1; j <= ib; j++) v *= 1 + r[j]; return v - 1
}
const EPIS = JSON.parse(bufs.counts).series.H00300.zigzag20.filter((x) => x.peak >= MAIN[0] && x.peak <= MAIN[1]).map((x) => [x.peak, x.trough > MAIN[1] ? MAIN[1] : x.trough])
if (EPIS.length !== 11) fail('大跌段个数 ' + EPIS.length)

function evaluate(e, code = 'H00300', win = MAIN, { cost = 0.001 } = {}) {
  const R = RET[code], i0 = idx(win[0]), i1 = idx(win[1])
  const r = series(e, R, i0, i1, cost)
  const w = mean(e.slice(i0, i1 + 1))
  const b100 = series(new Array(N).fill(1), R, i0, i1, 0)
  const bavg = series(new Array(N).fill(w), R, i0, i1, 0)
  const S = stats(r), S100 = stats(b100), Savg = stats(bavg)
  return { r, w, S, S100, Savg, bavg, b100, i0, i1, cutDays: e.slice(i0, i1 + 1).filter((x) => x < 1).length, switches: e.slice(i0, i1 + 1).reduce((n, x, j, a) => n + (j && x !== a[j - 1] ? 1 : 0), 0) }
}
function lossRatio(ev) {
  let a = 0, b = 0; const per = []
  for (const [p, q] of EPIS) { const c = segRet(ev.r, ev.i0, p, q), d = segRet(ev.bavg, ev.i0, p, q), f = segRet(ev.b100, ev.i0, p, q); a += Math.log(1 + c); b += Math.log(1 + d); per.push({ peak: p, trough: q, C: c, Bavg: d, B100: f }) }
  return { L: a / b, per }
}
function placebo(e, code = 'H00300', win = MAIN, step = 20) {
  const R = RET[code], i0 = idx(win[0]), i1 = idx(win[1]); const n = i1 - i0 + 1
  const E = e.slice(i0, i1 + 1), Rw = R.slice(i0, i1 + 1)
  const sh = (k) => { const r = []; for (let j = 0; j < n; j++) { const ej = E[((j - k) % n + n) % n], ep = E[((j - 1 - k) % n + n) % n]; r.push(ej * Rw[j] + (1 - ej) * CASH - 0.001 * Math.abs(ej - ep)) } const ex = r.map((x) => x - CASH); return mean(ex) / sd(r) * Math.sqrt(252) }
  const s0 = sh(0); const ks = []; for (let k = 250; k <= n - 250; k += step) ks.push(k)
  const vals = ks.map(sh); const ge = vals.filter((v) => v >= s0).length
  const sorted = [...vals].sort((x, y) => x - y)
  return { sharpe0Circular: s0, K: ks.length, nGE: ge, p: (1 + ge) / (ks.length + 1), median: sorted[Math.floor(sorted.length / 2)], min: sorted[0], max: sorted.at(-1) }
}
const pick = (S) => ({ ann: S.ann, sigma: S.sigma, sharpe: S.sharpe, mdd: S.mdd })
function summary(e, code = 'H00300', win = MAIN, opt = {}) {
  const ev = evaluate(e, code, win, opt)
  return { window: win, w: ev.w, cutDays: ev.cutDays, switches: ev.switches, C: pick(ev.S), B100: pick(ev.S100), Bavg: pick(ev.Savg), sigmaRatio: ev.S.sigma / ev.Savg.sigma, sharpeDiff: ev.S.sharpe - ev.S100.sharpe, mddGainVsBavg: (ev.S.mdd - ev.Savg.mdd) * 100, mddPeakTrough: [cal[ev.i0 + ev.S.mddIdx[0]], cal[ev.i0 + ev.S.mddIdx[1]]] }
}
function big4(e) {
  const ev = evaluate(e); const out = {}
  for (const [k, [a, b]] of Object.entries(BIG4)) out[k] = { C: segRet(ev.r, ev.i0, a, b), Bavg: segRet(ev.bavg, ev.i0, a, b), B100: segRet(ev.b100, ev.i0, a, b) }
  return out
}

// ---------- 可得性断言 ----------
const s0 = idx(MAIN[0])
if (!momAvail(s0 - 2)) fail('M 在主窗口起点不可得')
if (heatRatio[s0 - 2] === null) fail('H 在主窗口起点不可得')
if (!ldAvail(s0 - 2 - 19)) fail('K 在主窗口起点不可得')
for (let t = s0 - 21; t <= idx(MAIN[1]); t++) if (heatRatio[t] === null) fail('H 缺 ' + cal[t])

// ---------- 确认候选 ----------
function judge(name, e) {
  const ev = evaluate(e), lr = lossRatio(ev), sm = summary(e)
  const halves = HALVES.map((h) => { const x = evaluate(e, 'H00300', h); return { window: h, w: x.w, sharpeC: x.S.sharpe, sharpeB100: x.S100.sharpe, mddC: x.S.mdd, mddBavg: x.Savg.mdd, ok: x.S.sharpe > x.S100.sharpe && x.S.mdd >= x.Savg.mdd } })
  const pl = placebo(e)
  const c3 = evaluate(e, 'H00300', MAIN, { cost: 0.003 })
  const breadth = TARGETS.map((c) => { const x = evaluate(e, c); return { code: c, sharpeC: x.S.sharpe, sharpeB100: x.S100.sharpe, mddC: x.S.mdd, mddBavg: x.Savg.mdd, ok: x.S.sharpe >= x.S100.sharpe && (x.S.mdd - x.Savg.mdd) * 100 >= 3 } })
  return { name, summary: sm, lossRatio: lr.L, episodes: lr.per, halves, placebo: pl, cost03: { sharpe: c3.S.sharpe, sharpeB100: c3.S100.sharpe }, breadth, nBreadth: breadth.filter((b) => b.ok).length, big4: big4(e) }
}
const J = { C1: judge('C1 分工合成（任一报警即半仓）', C1), C2: judge('C2 投票计数（每响一个减 25%）', C2) }
// Holm（两个 p）
{ const ps = [['C1', J.C1.placebo.p], ['C2', J.C2.placebo.p]].sort((a, b) => a[1] - b[1]); const m = ps.length; let run = 0
  ps.forEach(([k, p], j) => { run = Math.max(run, Math.min(1, (m - j) * p)); J[k].placebo.holm = run }) }
for (const k of ['C1', 'C2']) {
  const x = J[k], s = x.summary
  const G = {
    G1: s.sharpeDiff >= 0.05,
    G2: s.mddGainVsBavg >= 3,
    G3: s.sigmaRatio <= 0.97,
    G4: x.lossRatio <= 0.90,
    G5: x.halves.every((h) => h.ok),
    G6: x.placebo.holm <= 0.10,
    G7: x.cost03.sharpe >= x.cost03.sharpeB100,
    G8: x.nBreadth >= 8,
  }
  x.gates = G
  x.verdict = Object.values(G).every(Boolean) ? '历史未证伪' : (G.G2 && G.G3 ? '部分成立' : '不通过')
}

// ---------- 参照 ----------
const REF = { R1: ['R1 跌停潮单项（L-047 C1）', eK], R2: ['R2 朋友择时（L-056 主口径，空仓计现金）', eF01], R3: ['R3 12 月动量单项', eM], R4: ['R4 成交额翻倍单项', eH] }
const refs = {}
for (const [k, [name, e]] of Object.entries(REF)) refs[k] = { name, summary: summary(e), lossRatio: lossRatio(evaluate(e)).L, big4: big4(e) }
for (const k of ['C1', 'C2']) {
  const s = J[k].summary, r1 = refs.R1.summary
  J[k].betterThanR1 = s.C.sharpe > r1.C.sharpe && (s.C.mdd - r1.C.mdd) * 100 >= -1
}

// ---------- 探索 ----------
// E2 股息率代理与分位
const DY = H.map((v, t) => (t >= 250 ? Math.log(v / H[t - 250]) - Math.log(P300[t] / P300[t - 250]) : null))
function expandingFlag(x, minN, test) { // test(value, sortedPrior) → bool；读数 x[t] 与此前全部可得读数比较
  const sorted = []; const out = new Array(N).fill(false); const ins = (v) => { let lo = 0, hi = sorted.length; while (lo < hi) { const m = (lo + hi) >> 1; if (sorted[m] < v) lo = m + 1; else hi = m } sorted.splice(lo, 0, v) }
  for (let t = 0; t < N; t++) { if (x[t] === null) continue; if (sorted.length >= minN) out[t] = test(x[t], sorted); ins(x[t]) }
  return out
}
const quant = (s, q) => { const pos = (s.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos); return s[lo] + (s[hi] - s[lo]) * (pos - lo) }
const sigVal = expandingFlag(DY, 750, (v, s) => v <= quant(s, 0.3))
// SPEC 外补充（看过 E2 在主窗口从未触发后加的）：只与此前 1,250 个读数（至少 750 个）比较
const sigVal5 = DY.map((v, t) => { if (v === null) return false; const prior = DY.slice(Math.max(0, t - 1250), t).filter((x) => x !== null); if (prior.length < 750) return false; prior.sort((a, b) => a - b); return v <= quant(prior, 0.3) })
const ER = P300.map((v, t) => { if (t < 60) return null; let d = 0; for (let k = t - 59; k <= t; k++) d += Math.abs(P300[k] - P300[k - 1]); return d > 0 ? Math.abs(v - P300[t - 60]) / d : 0 })
const sigTrend = expandingFlag(ER, 250, (v, s) => v >= quant(s, 0.5))
// E6 波动
const vol20 = H.map((_, t) => (t >= 20 ? sd(RET.H00300.slice(t - 19, t + 1)) * Math.sqrt(252) : null))
const sigV = vol20.map((v, t) => { if (v === null || t < 770) return false; const prior = vol20.slice(t - 750, t).filter((x) => x !== null).sort((a, b) => a - b); return prior.length === 750 && v > quant(prior, 0.8) })
// E5 港股
const hk0 = JSON.parse(bufs.hk0).data.klines.map((s) => s.split(',')), hk2 = JSON.parse(bufs.hk2).data.klines.map((s) => s.split(','))
if (hk0.length !== hk2.length || hk0.some((r, i) => r[0] !== hk2[i][0])) fail('2800 两份日期不一致')
const hkTR = [1]; let nDiv = 0
for (let i = 1; i < hk0.length; i++) { const p0 = +hk0[i - 1][2], p1 = +hk0[i][2]; const a0 = +hk2[i - 1][2] - p0, a1 = +hk2[i][2] - p1; const D = Math.round((a1 - a0) * 1e6) / 1e6; if (Math.abs(D) > 1e-9) nDiv++; hkTR.push(hkTR[i - 1] * (p1 + D) / p0) }
const hkDates = hk0.map((r) => r[0])
const hkMom = cal.map((d) => { let lo = 0, hi = hkDates.length - 1, j = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (hkDates[m] <= d) { j = m; lo = m + 1 } else hi = m - 1 } return j >= 250 ? hkTR[j] / hkTR[j - 250] - 1 : null })
const sigMboth = sigM.map((m, t) => m && hkMom[t] !== null && hkMom[t] < 0)
const sigMany = sigM.map((m, t) => m || (hkMom[t] !== null && hkMom[t] < 0))
// E8 宽度
const sigBreadth = H.map((_, t) => t >= 250 && TARGETS.filter((c) => CL[c][t] / CL[c][t - 250] - 1 < 0).length >= 10)

const gate = (flagLag2, eIn) => eIn.map((x, s) => (s >= 2 && flagLag2[s - 2] ? x : 1))
const E = {
  E1: ['E1 分工合成·朋友择时版（min(K, 朋友择时空仓半仓, H)）', minOf(eK, eFhalf, eH)],
  E2: ['E2 估值偏贵才择时（股息率代理 ≤ 30% 分位时执行朋友择时，其余满仓）', gate(sigVal, eF01)],
  E2b: ['E2b（SPEC 外，事后补）估值偏贵才择时，分位只看此前 5 年', gate(sigVal5, eF01)],
  E3: ['E3 单边才择时（效率比 ≥ 中位时执行朋友择时，其余满仓）', gate(sigTrend, eF01)],
  E3r: ['E3r 震荡才择时（反向对照）', gate(sigTrend.map((x, t) => ER[t] !== null && !x && t >= 310), eF01)],
  E4s: ['E4s 踩踏后补仓（底仓 0.8，LD ≥ 10% 首次触发后满仓 60 日）', null],
  E5: ['E5 港股交叉确认（慢熊腿要求 A 股与盈富都 250 日下跌）', minOf(eK, stateExposure(sigMboth), eH)],
  E5u: ['E5u 港股任一下跌即报警', minOf(eK, stateExposure(sigMany), eH)],
  E6: ['E6 波动代替过热（min(K, M, 高波动)）', minOf(eK, eM, stateExposure(sigV))],
  E7: ['E7 五信号投票（K、M、H、贵、高波动各减 20%）', voteOf(0.2, activeK, activeM, activeH, lag2(sigVal), lag2(sigV))],
  E8: ['E8 宽度代替动量（min(K, 15 指数 ≥ 10 个 250 日下跌, H)）', minOf(eK, stateExposure(sigBreadth), eH)],
  X1: ['X1（SPEC 外，事后拆解）高波动单项', stateExposure(sigV)],
  X2: ['X2（SPEC 外，事后拆解）min(K, 高波动)', minOf(eK, stateExposure(sigV))],
}
// E4 首次触发与事件表
function firstTriggers(th) { const t = trigK(th); const out = []; let last = -1e9; for (let i = 0; i < N; i++) if (t[i]) { if (i - last > 60) out.push(i); last = i } return out }
const e4s = (() => { const e = new Array(N).fill(0.8); for (const t of firstTriggers(0.10)) for (let s = t + 2; s <= Math.min(N - 1, t + 61); s++) e[s] = 1; return e })()
E.E4s[1] = e4s
const HZ = [5, 20, 60, 120]
const fwd = (t, h) => (t + 1 + h < N ? H[t + 1 + h] / H[t + 1] - 1 : null)
const mi0 = idx(MAIN[0]), mi1 = idx(MAIN[1])
const uncond = Object.fromEntries(HZ.map((h) => { const v = []; for (let t = mi0; t <= mi1; t++) { const x = fwd(t, h); if (x !== null) v.push(x) } return [h, mean(v)] }))
const eventTable = [0.05, 0.10, 0.20].map((th) => {
  const ts = firstTriggers(th).filter((t) => cal[t] >= '2005-03-01' && cal[t] <= MAIN[1])
  return { threshold: th, n: ts.length, events: ts.map((t) => ({ date: cal[t], ld: ld[t], fwd: Object.fromEntries(HZ.map((h) => [h, fwd(t, h)])) })), mean: Object.fromEntries(HZ.map((h) => { const v = ts.map((t) => fwd(t, h)).filter((x) => x !== null); return [h, v.length ? mean(v) : null] })), hitNeg: Object.fromEntries(HZ.map((h) => { const v = ts.map((t) => fwd(t, h)).filter((x) => x !== null); return [h, v.filter((x) => x < 0).length] })) }
})
const explore = {}
for (const [k, [name, e]] of Object.entries(E)) {
  const sm = summary(e), lr = lossRatio(evaluate(e))
  const halves = HALVES.map((h) => { const x = evaluate(e, 'H00300', h); return { sharpeDiff: x.S.sharpe - x.S100.sharpe, mddGain: (x.S.mdd - x.Savg.mdd) * 100 } })
  const pl = placebo(e, 'H00300', MAIN, 40)
  explore[k] = { name, summary: sm, lossRatio: lr.L, halves, placeboP: pl.p, big4: big4(e) }
}
// E1–E3 也看 15 指数（朋友择时按各自指数）
function sectorVersion(kind) {
  return TARGETS.map((c) => {
    const f01 = friendExp(c, 0), fh = friendExp(c, 0.5)
    const e = kind === 'E1' ? minOf(eK, fh, eH) : kind === 'E2' ? gate(sigVal, f01) : kind === 'E2b' ? gate(sigVal5, f01) : kind === 'E3' ? gate(sigTrend, f01) : kind === 'R2' ? f01 : C1
    const x = evaluate(e, c)
    return { code: c, ann: x.S.ann, sharpe: x.S.sharpe, sharpeB100: x.S100.sharpe, mdd: x.S.mdd, mddBavg: x.Savg.mdd, w: x.w, ok: x.S.sharpe >= x.S100.sharpe && (x.S.mdd - x.Savg.mdd) * 100 >= 3 }
  })
}
const med = (a) => { const s = [...a].sort((x, y) => x - y); const n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2 }
const sectors = {}
for (const k of ['R2', 'E1', 'E2', 'E2b', 'E3']) { const rows = sectorVersion(k); sectors[k] = { nOk: rows.filter((r) => r.ok).length, medSharpeDiff: med(rows.map((r) => r.sharpe - r.sharpeB100)), medMddGain: med(rows.map((r) => (r.mdd - r.mddBavg) * 100)), medW: med(rows.map((r) => r.w)), rows } }

// 只报告段：缺踩踏腿
const C1p = minOf(eM, eH), C2p = voteOf(0.25, activeM, activeH)
const report = {
  window: REPORT,
  note: '2023-11 以后没有跌停占比（锁箱不读），只能算 M、H 两腿；不参与判定',
  C1prime: summary(C1p, 'H00300', REPORT), C2prime: summary(C2p, 'H00300', REPORT), R2: summary(eF01, 'H00300', REPORT),
  E3: summary(E.E3[1], 'H00300', REPORT), E2: summary(E.E2[1], 'H00300', REPORT), E2b: summary(E.E2b[1], 'H00300', REPORT), B_K_absent_note: 'E1/E5–E8/X2 含踩踏腿，只报告段不可算',
  mainPrime: { C1prime: summary(C1p), C2prime: summary(C2p) },
}

// 月末净值（画图用，主窗口）
function navMonthly(e) { const ev = evaluate(e); const out = []; let nav = 1; for (let j = 0; j < ev.r.length; j++) { nav *= 1 + ev.r[j]; const d = cal[ev.i0 + j]; const nx = cal[ev.i0 + j + 1]; if (!nx || nx.slice(0, 7) !== d.slice(0, 7) || j === ev.r.length - 1) out.push([d.slice(0, 7), +nav.toFixed(4)]) } return out }
const curves = { C1: navMonthly(C1), C2: navMonthly(C2), R1: navMonthly(eK), R2: navMonthly(eF01), B100: navMonthly(new Array(N).fill(1)) }
// 信号占比
const shareOn = (act) => { let n = 0; for (let s = mi0; s <= mi1; s++) if (act[s]) n++; return n / (mi1 - mi0 + 1) }
const signalShare = { K: shareOn(activeK), M: shareOn(activeM), H: shareOn(activeH), V: shareOn(lag2(sigV)), Val: shareOn(lag2(sigVal)), Val5: shareOn(lag2(sigVal5)), trend: shareOn(lag2(sigTrend)) }
const heatEpisodes = (() => { const out = []; let start = null; for (let t = 0; t < N; t++) { if (sigH[t] && start === null) start = t; if ((!sigH[t] || t === N - 1) && start !== null) { out.push([cal[start], cal[sigH[t] ? t : t - 1]]); start = null } } return out.filter(([a]) => a <= REPORT[1]) })()

const results = {
  study: 'L-075', spec: 'SPEC.md', prereg_commit: 'b8e2b5f3', inputs,
  conventions: [
    '交易日历 = H00300 日期（L-062 同一拼接）；000300 缺 2018-06-18，用前一日收盘补（只用于股息率代理与效率比）',
    '成交额只用 000300 自己的交易行计算 20 日与之前 250 日均值，剔除所有 01-01 假行；日历上取当日（或最近）读数',
    `跌停占比在日历内缺 ${ldMissing.length} 天（按未触发处理），parquet 有而日历没有的 ${ldExtra.length} 天忽略`,
    '朋友择时 pos[s−1] 作用于第 s 日（死叉当日收盘卖），与 L-062 相同；其余信号 t 日信息作用于 t+2 日',
    '循环平移安慰剂：主窗口内仓位序列循环移位，成本按移位后序列计算，首日前一仓位取序列末尾（循环）',
    `盈富含息：不复权价 + 除息日每股分红（${nDiv} 次）`,
  ],
  ldMissing, ldExtra: ldExtra.slice(0, 20),
  confirm: J, refs, explore, sectors, eventTable, uncond, report, curves, signalShare, heatEpisodes,
}
const round = (x) => (typeof x === 'number' ? (Number.isInteger(x) ? x : +x.toPrecision(10)) : Array.isArray(x) ? x.map(round) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, round(v)])) : x)
fs.writeFileSync(path.join(HERE, 'results.json'), JSON.stringify(round(results), null, 1) + '\n')
const p = (x, d = 3) => (x * 100).toFixed(1)
for (const k of ['C1', 'C2']) { const s = J[k].summary; console.log(k, J[k].verdict, 'w', s.w.toFixed(3), 'sh', s.C.sharpe.toFixed(3), 'B100', s.B100.sharpe.toFixed(3), 'mdd', p(s.C.mdd), 'Bavg', p(s.Bavg.mdd), 'σratio', s.sigmaRatio.toFixed(3), 'L', J[k].lossRatio.toFixed(3), 'p', J[k].placebo.p.toFixed(3), 'holm', J[k].placebo.holm.toFixed(3), 'breadth', J[k].nBreadth, JSON.stringify(J[k].gates), 'better', J[k].betterThanR1) }
for (const [k, v] of Object.entries(refs)) console.log(k, 'w', v.summary.w.toFixed(3), 'sh', v.summary.C.sharpe.toFixed(3), 'mdd', p(v.summary.C.mdd), 'σratio', v.summary.sigmaRatio.toFixed(3), 'L', v.lossRatio.toFixed(3))
for (const [k, v] of Object.entries(explore)) console.log(k, 'w', v.summary.w.toFixed(3), 'ann', p(v.summary.C.ann), 'sh', v.summary.C.sharpe.toFixed(3), 'mdd', p(v.summary.C.mdd), 'Bavg', p(v.summary.Bavg.mdd), 'σr', v.summary.sigmaRatio.toFixed(3), 'L', v.lossRatio.toFixed(3), 'p', v.placeboP.toFixed(3), 'halves', v.halves.map((h) => h.sharpeDiff.toFixed(3)).join('/'))
console.log('ldMissing', ldMissing.length, ldMissing.slice(0, 5), 'ldExtra', ldExtra.length, ldExtra.slice(0, 5))
console.log('signalShare', JSON.stringify(signalShare))
