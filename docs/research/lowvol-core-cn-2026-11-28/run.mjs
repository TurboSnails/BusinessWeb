// L-053 主实现：按冻结预注册 PREREG v2（提交 38353f6c）计算历史部分（W1 及两半、E1–E4、E6、敏感性）。
// 只读冻结输入（data-raw/lowvol-core-cn/raw/prereg/，先按 SOURCES.md 第 7 节校验 SHA-256）与 L-057 的 10 年国债冻结快照。
// **W2（2023-11-01 起）不计算**：PREREG 第五节规定等 factorlab cn 2026Q4 批次解封后由 manager 发起、只读一次；本脚本在任何
// 收益计算里都不使用 2023-10-31 之后的日期（E6 也截到 2023-10-31，见 clarify-needed.md）。E5（ETF 实盘）本轮不取数。
// 口径中 PREREG 未写明、由本实现暂定的处理，全部列在 .dev-team/runs/lowvol-core/clarify-needed.md，并在 results.json 的 assumptions 中逐条标注。
// 用法：node docs/research/lowvol-core-cn-2026-11-28/run.mjs  → 写出同目录 results.json
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

const HERE = path.dirname(new URL(import.meta.url).pathname)
const ROOT = path.resolve(HERE, '../../..')
const RAW = `${ROOT}/data-raw/lowvol-core-cn/raw/prereg`
const LAST_ALLOWED = '2023-10-31' // W2 之前的最后一天；任何收益计算都不得越过
const RF = 0.015 / 252, FEE = 0.002, FEE_HI = 0.006, TAU = 0.05, COST = 0.001
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex')

// ---------- 1. 校验冻结输入 ----------
const SRC = fs.readFileSync(`${ROOT}/data-raw/lowvol-core-cn/SOURCES.md`, 'utf8')
const expected = {}
for (const m of SRC.matchAll(/^\| (\w+) \| [^|]+ \| `(perf-\w+-20041128-20261128\.json)` \| [^|]+ \| [^|]+ \| [^|]+ \| [^|]+ \| `([0-9a-f]{64})` \|/gm)) expected[m[1]] = { file: m[2], sha256: m[3] }
const CODES = ['H20269', 'H30269', 'H00300', '000300', 'N00300', 'H00906', 'H00985', 'H20955', 'H20740', 'H20782', 'H00803', 'H00922', 'H00015', 'H00951', '399986']
const inputs = {}
const closes = {}
for (const c of CODES) {
  const e = expected[c]
  if (!e) throw new Error(`SOURCES.md 第 7 节缺少 ${c}`)
  const buf = fs.readFileSync(`${RAW}/${e.file}`)
  const h = sha(buf)
  if (h !== e.sha256) throw new Error(`${c} SHA-256 不符：${h}`)
  inputs[c] = { file: `data-raw/lowvol-core-cn/raw/prereg/${e.file}`, sha256: h }
  const m = new Map()
  for (const r of JSON.parse(buf).data) {
    if (r.tradeDate === '20041128') continue // 接口补的假行
    if (!(r.close > 0)) continue
    m.set(`${r.tradeDate.slice(0, 4)}-${r.tradeDate.slice(4, 6)}-${r.tradeDate.slice(6, 8)}`, r.close)
  }
  closes[c] = m
}
const BOND = `${ROOT}/data-raw/erp-timing-cn/raw/em_bond_10y.json`
const bbuf = fs.readFileSync(BOND)
if (sha(bbuf) !== '7a110108b52a08e87d61b2ff938c31794262ddd35ab5a9d822cfa4d65d8874c8') throw new Error('em_bond_10y.json SHA-256 不符')
inputs.em_bond_10y = { file: 'data-raw/erp-timing-cn/raw/em_bond_10y.json', sha256: sha(bbuf) }
const CR = JSON.parse(fs.readFileSync(`${HERE}/count-results.json`, 'utf8'))

// ---------- 2. 日历与日收益 ----------
// 日历 = 000300 价格版的交易日；全收益序列在日历外的行（2018-06-18）自然被丢弃，收益按日历上相邻两日收盘计算
const CAL = [...closes['000300'].keys()].filter((d) => d >= '2004-12-31' && d <= LAST_ALLOWED).sort()
const IDX = new Map(CAL.map((d, i) => [d, i]))
const ret = {}
for (const c of CODES) {
  const r = new Float64Array(CAL.length).fill(NaN)
  for (let i = 1; i < CAL.length; i++) {
    const a = closes[c].get(CAL[i - 1]), b = closes[c].get(CAL[i])
    if (a > 0 && b > 0) r[i] = b / a - 1
  }
  ret[c] = r
}
// 净日收益：r_net = r_TR − τ·(r_TR − r_PR) − fee/252
const netRet = (tr, pr, tau, fee) => { const o = new Float64Array(CAL.length); for (let i = 0; i < CAL.length; i++) o[i] = ret[tr][i] - (pr && tau ? tau * (ret[tr][i] - ret[pr][i]) : 0) - fee / 252; return o }

// ---------- 3. 基本统计 ----------
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length
const sdev = (a) => { const m = mean(a); return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1)) }
function ols(y, x) { // 带截距；返回 {a, b, se, resid}
  const my = mean(y), mx = mean(x); let c = 0, v = 0
  for (let i = 0; i < y.length; i++) { c += (y[i] - my) * (x[i] - mx); v += (x[i] - mx) ** 2 }
  const b = c / v, a = my - b * mx
  const resid = y.map((yy, i) => yy - a - b * x[i])
  const ssr = resid.reduce((s, e) => s + e * e, 0)
  return { a, b, se: Math.sqrt(ssr / (y.length - 2) / v), resid }
}
function ols2(y, x1, x2) { // 带截距的二元回归，返回两个斜率
  const n = y.length, X = [], s = Array.from({ length: 3 }, () => [0, 0, 0]), t = [0, 0, 0]
  for (let i = 0; i < n; i++) X.push([1, x1[i], x2[i]])
  for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) { t[j] += X[i][j] * y[i]; for (let k = 0; k < 3; k++) s[j][k] += X[i][j] * X[i][k] }
  // 高斯消元
  const A = s.map((row, j) => [...row, t[j]])
  for (let c = 0; c < 3; c++) { let p = c; for (let r = c + 1; r < 3; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;[A[c], A[p]] = [A[p], A[c]]; for (let r = 0; r < 3; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k < 4; k++) A[r][k] -= f * A[c][k] } }
  return [A[1][3] / A[1][1], A[2][3] / A[2][2]]
}
const navOf = (rs) => { const n = [1]; for (const r of rs) n.push(n.at(-1) * (1 + r)); return n } // n[0] = 基点
const mddOf = (rs) => { let nav = 1, hi = 1, dd = 0; for (const r of rs) { nav *= 1 + r; if (nav > hi) hi = nav; dd = Math.min(dd, nav / hi - 1) } return dd * 100 }
const annOf = (rs) => (navOf(rs).at(-1) ** (252 / rs.length) - 1) * 100
const volOf = (rs) => sdev(rs) * Math.sqrt(252)
const sharpeOf = (rs) => { const ex = rs.map((r) => r - RF); return mean(ex) / sdev(ex) * Math.sqrt(252) }

// 窗口 [a, b]：收益日索引 i0..i1（i0 = a 的索引）；基点 = i0 − 1 的收盘
const win = (a, b) => { const i0 = IDX.get(a), i1 = IDX.get(b); if (i0 == null || i1 == null) throw new Error(`窗口日期不在日历中：${a} ${b}`); if (b > LAST_ALLOWED) throw new Error('越过 W2 边界'); return { a, b, i0, i1, n: i1 - i0 + 1 } }
const slice = (arr, w) => Array.from(arr.slice(w.i0, w.i1 + 1))

// C2 / E4 组合：基点按 (wb, 1 − wb) 建仓，随净收益漂移，每月最后一个交易日收盘再平衡（当日扣 0.1% × 换手）
function tilt(rB, rS, w, wb) {
  const out = []
  let xB = wb, xS = 1 - wb
  for (let i = w.i0; i <= w.i1; i++) {
    const v0 = xB + xS
    xB *= 1 + rB[i]; xS *= 1 + rS[i]
    let v1 = xB + xS
    const monthEnd = i === CAL.length - 1 || CAL[i + 1].slice(0, 7) !== CAL[i].slice(0, 7)
    let cost = 0
    if (monthEnd) {
      const turnover = Math.abs(xB / v1 - wb) + Math.abs(xS / v1 - (1 - wb))
      cost = COST * turnover
      v1 *= 1 - cost
      xB = wb * v1; xS = (1 - wb) * v1
    }
    out.push(v1 / v0 - 1)
  }
  return out
}

// 大跌段：日期 → 窗口内相对下标；段内日 = 峰值日之后至段末（含）
function segIdx(segs, w) { return segs.map((s) => ({ ...s, p: IDX.get(s.peak) - w.i0, e: IDX.get(s.end) - w.i0 })) }
const segRet = (rs, g) => { let v = 1; for (let t = g.p + 1; t <= g.e; t++) v *= 1 + rs[t]; return v - 1 }

// 核心：对一个窗口、一个候选序列计算全部度量
function evaluate(S, B, Bprev, w, segs, opt = {}) {
  const n = S.length
  const xS = S.map((r) => r - RF), xB = B.map((r) => r - RF)
  const { b: beta, a: alpha, resid } = ols(xS, xB)
  const k = volOf(S) / volOf(B)
  const Bb = B.map((r) => RF + beta * (r - RF)), Bs = B.map((r) => RF + k * (r - RF))
  const o = {
    days: n, vol: { S: volOf(S), B: volOf(B) }, volRatio: volOf(S) / volOf(B),
    mdd: { S: mddOf(S), B: mddOf(B), Bbeta: mddOf(Bb), Bstar: mddOf(Bs) },
    sharpe: { S: sharpeOf(S), B: sharpeOf(B) }, ann: { S: annOf(S), B: annOf(B) },
    beta, alpha, k, rho: (() => { const ms = mean(xS), mb = mean(xB); let c = 0, vs = 0, vb = 0; for (let i = 0; i < n; i++) { c += (xS[i] - ms) * (xB[i] - mb); vs += (xS[i] - ms) ** 2; vb += (xB[i] - mb) ** 2 } return c / Math.sqrt(vs * vb) })(),
    trackingError: volOf(S.map((r, i) => r - B[i])),
  }
  if (!segs || !segs.length) return o
  const G = segIdx(segs, w)
  const seg = G.map((g) => ({ peak: g.peak, end: g.end, days: g.e - g.p, S: segRet(S, g), B: segRet(B, g), Bbeta: segRet(Bb, g), Bstar: segRet(Bs, g) }))
  const sum = (key, list = seg) => list.reduce((s, x) => s + x[key], 0)
  o.segments = seg
  o.L = sum('S') / sum('B'); o.Lbeta = sum('S') / sum('Bbeta'); o.Lstar = sum('S') / sum('Bstar')
  // βr：段内日与段外日各自带截距 OLS；排除日（excl）两组都不进
  const betaRatio = (gs, excl = []) => {
    const D = new Uint8Array(n)
    for (const g of excl) for (let t = g.p + 1; t <= g.e; t++) D[t] = 2
    for (const g of gs) for (let t = g.p + 1; t <= g.e; t++) D[t] = 1
    const pick = (f) => { const y = [], x = [], xl = []; for (let t = 0; t < n; t++) if (D[t] === f) { y.push(xS[t]); x.push(xB[t]); xl.push((t === 0 ? Bprev : B[t - 1]) - RF) } return { y, x, xl } }
    const d = pick(1), m = pick(0)
    const bD = ols(d.y, d.x).b, bN = ols(m.y, m.x).b
    const dD = ols2(d.y, d.x, d.xl), dN = ols2(m.y, m.x, m.xl)
    return { betaD: bD, betaN: bN, br: bD / bN, dimson: { betaD: dD[0] + dD[1], betaN: dN[0] + dN[1], br: (dD[0] + dD[1]) / (dN[0] + dN[1]) }, daysD: d.y.length, daysN: m.y.length }
  }
  Object.assign(o, betaRatio(G))
  // 单段贡献 Δ_i = ret_S − ret_Bβ
  seg.forEach((s) => { s.delta = s.S - s.Bbeta })
  const pos = seg.reduce((s, x) => s + Math.max(x.delta, 0), 0)
  const iMax = seg.reduce((m, x, i) => (x.delta > seg[m].delta ? i : m), 0)
  o.deltaShare = pos > 0 ? Math.max(...seg.map((x) => x.delta)) / pos : null
  o.deltaMaxSegment = seg[iMax].peak
  // 去一法（去掉的段：两组都不进，见 clarify-needed）
  o.leaveOneOut = G.map((g, i) => {
    const rest = seg.filter((_, j) => j !== i), restG = G.filter((_, j) => j !== i)
    const br = betaRatio(restG, [g])
    return { dropped: g.peak, L: sum('S', rest) / sum('B', rest), Lbeta: sum('S', rest) / sum('Bbeta', rest), br: br.br }
  })
  // 2015 两段合并为一个事件（第一段峰值日至第二段段末）
  const i15 = G.findIndex((g) => g.peak === '2015-06-08'), j15 = G.findIndex((g) => g.peak === '2015-12-22')
  if (i15 >= 0 && j15 >= 0) {
    const merged = { peak: '2015-06-08', end: G[j15].end, p: G[i15].p, e: G[j15].e }
    const G2 = [...G.filter((_, j) => j !== i15 && j !== j15), merged]
    const s2 = G2.map((g) => ({ S: segRet(S, g), B: segRet(B, g), Bbeta: segRet(Bb, g) }))
    o.merged2015 = { L: sum('S', s2) / sum('B', s2), Lbeta: sum('S', s2) / sum('Bbeta', s2), br: betaRatio(G2).br }
  }
  if (opt.placebo) {
    let den = 0; for (const g of G) den += segRet(Bb, g)
    let le = 0, K = 0
    for (let sh = 250; sh <= n - 250; sh += 21) {
      let num = 0
      for (const g of G) { let v = 1; for (let t = g.p + 1; t <= g.e; t++) v *= 1 + RF + alpha + beta * xB[t] + resid[(t + sh) % n]; num += v - 1 }
      if (num / den <= o.Lbeta) le++
      K++
    }
    o.placebo = { K, countLE: le, p: (le + 1) / (K + 1) }
  }
  return o
}

// 漂移估计量（第六节）
function drift(S, B) {
  const xS = S.map((r) => r - RF), xB = B.map((r) => r - RF), N = S.length, nb = Math.floor(N / 126), bs = [], se2 = []
  for (let j = 0; j < nb; j++) { const a = j * 126, b = j === nb - 1 ? N : a + 126; const f = ols(xS.slice(a, b), xB.slice(a, b)); bs.push(f.b); se2.push(f.se ** 2) }
  const mb = mean(bs), vb = bs.reduce((s, x) => s + (x - mb) ** 2, 0) / (bs.length - 1)
  return { blocks: nb, lastBlockDays: N - (nb - 1) * 126, meanBeta: mb, varBeta: vb, meanSe2: mean(se2), drift: Math.sqrt(Math.max(0, vb - mean(se2))) / mb }
}
// 相对 B 最差的滚动 36 个月（756 个交易日）
function worstRolling(S, B, w, L = 756) {
  const nS = navOf(S), nB = navOf(B); let worst = Infinity, at = null
  for (let t = L; t < nS.length; t++) { const rel = (nS[t] / nS[t - L]) / (nB[t] / nB[t - L]) - 1; if (rel < worst) { worst = rel; at = t } }
  return { relative: worst, from: CAL[w.i0 + at - L], to: CAL[w.i0 + at - 1] }
}
// Newey-West（Bartlett，滞后 3）下的斜率 t
function nwSlope(y, x, lag = 3) {
  const f = ols(y, x), n = y.length, mx = mean(x), sxx = x.reduce((s, v) => s + (v - mx) ** 2, 0)
  const u = x.map((v, i) => (v - mx) * f.resid[i])
  let S = u.reduce((s, v) => s + v * v, 0)
  for (let l = 1; l <= lag; l++) { let g = 0; for (let i = l; i < n; i++) g += u[i] * u[i - l]; S += 2 * (1 - l / (lag + 1)) * g }
  const se = Math.sqrt(S) / sxx
  const ssr = f.resid.reduce((s, e) => s + e * e, 0), my = mean(y), sst = y.reduce((s, v) => s + (v - my) ** 2, 0)
  return { slope: f.b, intercept: f.a, seNW: se, tNW: f.b / se, r2: 1 - ssr / sst, n }
}
const monthly = (rs, w) => { const out = new Map(); for (let i = 0; i < rs.length; i++) { const m = CAL[w.i0 + i].slice(0, 7); out.set(m, (out.get(m) ?? 1) * (1 + rs[i])) } return new Map([...out].map(([k, v]) => [k, v - 1])) }

// ---------- 4. 序列 ----------
const mk = (tau, feeS) => ({ S: netRet('H20269', 'H30269', tau, feeS), B: netRet('H00300', '000300', tau, FEE) })
const MAIN = mk(TAU, FEE)
const W1 = win('2014-01-02', '2023-10-31'), W1a = win('2014-01-02', '2018-12-28'), W1b = win('2019-01-02', '2023-10-31')
const E1 = win('2006-01-05', '2013-12-18')
const SEG = CR.lSegments

function runCandidates(series, w, segs, opt = {}) {
  const B = slice(series.B, w), Bprev = series.B[w.i0 - 1]
  const C1 = slice(series.S, w)
  const C2 = tilt(series.B, series.S, w, 0.7)
  return { C1: evaluate(C1, B, Bprev, w, segs, opt), C2: evaluate(C2, B, Bprev, w, segs, opt), raw: { C1, C2, B } }
}
const res = { meta: { study: 'L-053', prereg: 'docs/research/lowvol-core-cn-2026-11-28/PREREG.md（v2，冻结提交 38353f6c）', implementation: 'run.mjs（主实现）', generatedAt: new Date().toISOString(), status: '暂定：W2 待读（PREREG 第五节）；口径待澄清项见 .dev-team/runs/lowvol-core/clarify-needed.md', lastDateUsed: LAST_ALLOWED, rfDaily: RF, fee: FEE, tau: TAU, rebalanceCost: COST }, inputs }
res.calendar = { source: '000300', W1: { from: W1.a, to: W1.b, days: W1.n }, W1a: { days: W1a.n }, W1b: { days: W1b.n }, E1: { from: E1.a, to: E1.b, days: E1.n } }

// W1 主窗口（含安慰剂）与两半（两半中 C2 取 W1 序列的切片，Bβ / B* 各自估计）
const w1 = runCandidates(MAIN, W1, SEG.W1, { placebo: true })
const halves = {}
for (const [nm, w, segs] of [['W1a', W1a, SEG.W1a], ['W1b', W1b, SEG.W1b]]) {
  const off = w.i0 - W1.i0
  const B = slice(MAIN.B, w), Bprev = MAIN.B[w.i0 - 1]
  halves[nm] = {
    C1: evaluate(slice(MAIN.S, w), B, Bprev, w, segs),
    C2: evaluate(w1.raw.C2.slice(off, off + w.n), B, Bprev, w, segs),
  }
}
// 规则版本两段（V1.1 2020-12 更新）
const RV1 = win('2014-01-02', '2020-12-31'), RV2 = win('2021-01-04', '2023-10-31')
const ruleVersion = {}
for (const [nm, w] of [['2014-01-02~2020-12-31', RV1], ['2021-01-04~2023-10-31', RV2]]) {
  const off = w.i0 - W1.i0, B = slice(MAIN.B, w)
  ruleVersion[nm] = { C1: volOf(slice(MAIN.S, w)) / volOf(B), C2: volOf(w1.raw.C2.slice(off, off + w.n)) / volOf(B) }
}

// ---------- 5. 门槛与等级 ----------
const T = {
  C1: { vr: 0.85, vrHalf: 0.90, mddGain: 5, L: 0.80, br: 0.91, Lb: 0.90, ann: 1.5, vrFals: 0.95 },
  C2: { vr: 0.95, vrHalf: 0.97, mddGain: 2, L: 0.93, br: 0.98, Lb: 0.97, ann: 0.5, vrFals: 0.99, c1vr: 0.98 },
}
// Holm（两个候选）
const pC1 = w1.C1.placebo.p, pC2 = w1.C2.placebo.p
const [lo, hi] = pC1 <= pC2 ? ['C1', 'C2'] : ['C2', 'C1']
const holm = {}; holm[lo] = Math.min(1, 2 * Math.min(pC1, pC2)); holm[hi] = Math.min(1, Math.max(holm[lo], Math.max(pC1, pC2)))

// 敏感性（D3）：S 费率 0.60%、τ = 0 / 10%
const sens = {}
for (const [nm, ser] of [['fee0.60', mk(TAU, FEE_HI)], ['tau0', mk(0, FEE)], ['tau10', mk(0.10, FEE)]]) {
  const r = runCandidates(ser, W1, SEG.W1)
  const h = {}
  for (const [hn, w] of [['W1a', W1a], ['W1b', W1b]]) { const off = w.i0 - W1.i0, B = slice(ser.B, w); h[hn] = { C1: { sS: sharpeOf(slice(ser.S, w)), sB: sharpeOf(B) }, C2: { sS: sharpeOf(r.raw.C2.slice(off, off + w.n)), sB: sharpeOf(B) } } }
  sens[nm] = {}
  for (const c of ['C1', 'C2']) {
    const o = r[c]
    const G6 = o.sharpe.S >= o.sharpe.B - 0.02 && h.W1a[c].sS >= h.W1a[c].sB - 0.05 && h.W1b[c].sS >= h.W1b[c].sB - 0.05
    const G7 = o.ann.S >= o.ann.B - T[c].ann
    sens[nm][c] = { sharpeS: o.sharpe.S, sharpeB: o.sharpe.B, annS: o.ann.S, annB: o.ann.B, halvesSharpe: h.W1a[c], halvesSharpeB: h.W1b[c], G6, G7 }
  }
}
// D4：对照基准 H00906 / H00985（全收益，费率 0.20%，τ = 0，见 clarify-needed）
const contrast = {}
for (const cb of ['H00906', 'H00985']) {
  const Bc = slice(netRet(cb, null, 0, FEE), W1)
  contrast[cb] = { C1: volOf(w1.raw.C1) / volOf(Bc), C2: volOf(w1.raw.C2) / volOf(Bc) }
}
// 利率（月度 C1 − Bβ 对 10 年国债月变化）
const bj = JSON.parse(bbuf), i10 = bj.columns.indexOf('中国国债收益率10年')
const y10 = bj.rows.filter((r) => r[i10] != null).map((r) => [r[0].slice(0, 10), r[i10]]).sort((a, b) => (a[0] < b[0] ? -1 : 1))
const lastY = (m) => { let v = null; for (const [d, y] of y10) if (d.slice(0, 7) <= m) v = [d, y]; else break; return v }
const rates = (() => {
  const C1 = w1.raw.C1, B = w1.raw.B, Bb = B.map((r) => RF + w1.C1.beta * (r - RF))
  const mC = monthly(C1, W1), mBb = monthly(Bb, W1)
  const months = [...mC.keys()]
  const diff = months.map((m) => mC.get(m) - mBb.get(m))
  const dy = months.map((m, i) => lastY(m)[1] - lastY(i === 0 ? '2013-12' : months[i - 1])[1])
  const reg = nwSlope(diff, dy)
  const up = diff.filter((_, i) => dy[i] > 0), dn = diff.filter((_, i) => dy[i] < 0)
  return { months: months.length, ...reg, upMonths: up.length, downMonths: dn.length, meanDiffUp: mean(up), meanDiffDown: mean(dn), mustWriteTailwind: reg.slope < 0 && Math.abs(reg.tNW) >= 2 }
})()

const verdict = {}
for (const c of ['C1', 'C2']) {
  const o = w1[c], a = halves.W1a[c], b = halves.W1b[c], t = T[c]
  const G = {
    G1: o.volRatio <= t.vr && a.volRatio <= t.vrHalf && b.volRatio <= t.vrHalf && (c === 'C1' || w1.C1.volRatio <= t.c1vr),
    G2: o.mdd.S - o.mdd.B >= t.mddGain && o.L <= t.L,
    G3: o.br <= t.br && o.Lbeta <= t.Lb,
    G4: o.mdd.S >= o.mdd.Bstar - 1,
    G5: holm[c] <= 0.10,
    G6: o.sharpe.S >= o.sharpe.B - 0.02 && a.sharpe.S >= a.sharpe.B - 0.05 && b.sharpe.S >= b.sharpe.B - 0.05,
    G7: o.ann.S >= o.ann.B - t.ann,
  }
  const iMax = o.leaveOneOut.findIndex((x) => x.dropped === o.deltaMaxSegment)
  const D = {
    D1: { triggered: null, note: 'W2 待读（PREREG 第五节）' },
    D2: { triggered: o.leaveOneOut[iMax].Lbeta > 1 || o.leaveOneOut[iMax].br > t.br || (o.deltaShare != null && o.deltaShare > 0.5), dropped: o.deltaMaxSegment, LbetaWithout: o.leaveOneOut[iMax].Lbeta, brWithout: o.leaveOneOut[iMax].br, deltaShare: o.deltaShare },
    D3: { triggered: ['fee0.60', 'tau0', 'tau10'].some((k) => !sens[k][c].G6 || !sens[k][c].G7), byCase: Object.fromEntries(['fee0.60', 'tau0', 'tau10'].map((k) => [k, { G6: sens[k][c].G6, G7: sens[k][c].G7 }])), note: 'E5 跟踪差规则待 E5 取数（clarify-needed）' },
    D4: { triggered: contrast.H00906[c] > t.vr || contrast.H00985[c] > t.vr, H00906: contrast.H00906[c], H00985: contrast.H00985[c] },
  }
  const falsified = o.volRatio >= t.vrFals || (o.mdd.S < o.mdd.B && o.L >= 1)
  const downgraded = D.D2.triggered || D.D3.triggered || D.D4.triggered
  let level
  if (falsified) level = '不通过（同仓位降波动或少跌被证伪）'
  else if (Object.values(G).every(Boolean) && !downgraded) level = '历史核对未证伪'
  else if (G.G1 && G.G2 && G.G6 && G.G7) level = '历史核对：同仓位降波动未证伪，超出降仓未证实'
  else level = '不稳定'
  const flag = o.Lbeta > 1 && o.mdd.S < o.mdd.Bstar
  verdict[c] = { gates: G, downgrades: D, falsified, level, levelStatus: '暂定（W2 待读；口径待澄清）', noExtraDrawdownFlag: flag, holmP: holm[c], rawP: o.placebo.p }
}

// ---------- 6. 探索 ----------
const e1 = runCandidates(MAIN, E1, SEG.E1)
const exploreE2 = {}
const B0 = netRet('H00300', null, 0, FEE)
for (const x of ['H20955', 'H20740', 'H20782', 'H00803', 'H00015', 'H00922']) {
  const X = netRet(x, null, 0, FEE)
  exploreE2[x] = {}
  for (const [nm, w, segs] of [['W1', W1, SEG.W1], ['E1', E1, SEG.E1]]) {
    const s = slice(X, w)
    if (s.some((v) => !Number.isFinite(v))) { exploreE2[x][nm] = null; continue }
    const o = evaluate(s, slice(B0, w), B0[w.i0 - 1], w, segs)
    exploreE2[x][nm] = { volRatio: o.volRatio, mddS: o.mdd.S, mddB: o.mdd.B, Lbeta: o.Lbeta, br: o.br }
  }
}
const e3 = (() => {
  const mDiff = (() => { const mC = monthly(w1.raw.C1, W1), mB = monthly(w1.raw.B, W1); return [...mC.keys()].map((m) => mC.get(m) - mB.get(m)) })()
  const out = {}
  for (const bank of ['H00951', '399986']) {
    const mK = monthly(slice(ret[bank], W1), W1), mH = monthly(slice(ret.H00300, W1), W1)
    const x = [...mK.keys()].map((m) => mK.get(m) - mH.get(m))
    out[bank] = nwSlope(mDiff, x)
  }
  return out
})()
const e4 = (() => { const B = slice(MAIN.B, W1); const s = tilt(MAIN.B, MAIN.S, W1, 0.5); const o = evaluate(s, B, MAIN.B[W1.i0 - 1], W1, SEG.W1); return { volRatio: o.volRatio, mddS: o.mdd.S, mddB: o.mdd.B, L: o.L, Lbeta: o.Lbeta, br: o.br, sharpeS: o.sharpe.S, sharpeB: o.sharpe.B, annS: o.ann.S, annB: o.ann.B } })()
const e6 = (() => { const w = win('2013-02-18', '2023-10-31'); const a = slice(netRet('H00300', '000300', TAU, 0), w), b = slice(ret.N00300, w); return { from: w.a, to: w.b, annH00300tau5: annOf(a), annN00300: annOf(b), diff: annOf(a) - annOf(b) } })()

// ---------- 7. 输出 ----------
const strip = (o) => o
res.W1 = { C1: strip(w1.C1), C2: strip(w1.C2) }
res.halves = halves
res.ruleVersion = ruleVersion
res.drift = drift(w1.raw.C1, w1.raw.B)
res.diversificationBaseline = { rho: w1.C1.rho, baseline: Math.sqrt(0.58 + 0.42 * w1.C1.rho) }
res.worstRolling36m = { C1: worstRolling(w1.raw.C1, w1.raw.B, W1), C2: worstRolling(w1.raw.C2, w1.raw.B, W1) }
res.crash2015 = { C1: w1.C1.segments.find((s) => s.peak === '2015-06-08'), C2: w1.C2.segments.find((s) => s.peak === '2015-06-08') }
res.rates = rates
res.sensitivity = sens
res.contrastBenchmarks = contrast
res.verdict = verdict
res.explore = { E1: { C1: e1.C1, C2: e1.C2 }, E2: exploreE2, E3: e3, E4: e4, E5: { status: '本轮未取数（窗口与 563020 处理待澄清）' }, E6: e6 }
res.W2 = { status: '未计算（PREREG 第五节：factorlab cn 2026Q4 批次解封并记入 LEDGER 后由 manager 发起，只读一次）' }
res.assumptions = [
  'A1 两半中 C2 取 W1 组合序列的切片（权重延续），C1、B 直接切片；Bβ、B* 的 β̂、k 在两半各自估计',
  'A2 C2 在窗口最后一天若为月末也执行再平衡并扣成本（W1 末日 2023-10-31、W1a 末日 2018-12-28 都是月末）',
  'A3 去一法中被去掉的段：其日子不进 β̂_D 也不进 β̂_N；Lβ 的 β̂ 不重估',
  'A4 2015 合并事件 = 2015-06-08 峰值日之后至 2016-01-28，两段之间的日子计入段内日',
  'A5 Dimson 口径滞后项取前一交易日 B 超额，窗口首日取窗口前一日',
  'A6 E2 探索指数没有价格版，E2 一律 τ = 0、费率 0.20%，基准同样 τ = 0（H00300 全收益扣 0.20%）',
  'A7 D4 对照基准 H00906 / H00985 用全收益扣 0.20%、τ = 0；C1 / C2 用主口径',
  'A8 E3 被解释量为月度 (C1 − B)（主口径净收益），解释量为 H00951（或 399986）与 H00300 全收益的月度差（不扣费、不扣税）',
  'A9 E6 窗口截到 2023-10-31（不读 W2 期间），以 N00300 发布日 2013-02-08 收盘为基点、首个收益日 2013-02-18（春节休市）；H00300 τ 口径不扣费',
  'A10 相对 B 最差的滚动 36 个月 = 756 个交易日的累计净值比 −1 的最小值',
  'A11 跟踪误差 = 日收益差 (S − B) 的标准差 × √252',
  'A12 利率回归月度收益为日收益按自然月连乘；首月的 10 年国债变化以 2013-12 月末值为基准',
  'A13 E5（ETF 实盘）本轮未取数：窗口终点与 563020（2023-12 起，全部落在 W2）的处理待澄清；D3 的「E5 跟踪差规则」暂未执行',
]
const R = (k, v) => (typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 1e12) / 1e12 : v)
fs.writeFileSync(`${HERE}/results.json`, JSON.stringify(res, R, 1))
const f = (x, d = 4) => (x == null ? '—' : Number(x).toFixed(d))
for (const c of ['C1', 'C2']) {
  const o = w1[c], v = verdict[c]
  console.log(c, 'volRatio', f(o.volRatio), 'halves', f(halves.W1a[c].volRatio), f(halves.W1b[c].volRatio), 'MDD', f(o.mdd.S, 2), f(o.mdd.B, 2), 'B*', f(o.mdd.Bstar, 2), 'L', f(o.L), 'Lβ', f(o.Lbeta), 'L*', f(o.Lstar), 'βr', f(o.br), 'dimson', f(o.dimson.br), 'p', f(o.placebo.p), 'holm', f(v.holmP), 'sharpe', f(o.sharpe.S, 3), f(o.sharpe.B, 3), 'ann', f(o.ann.S, 2), f(o.ann.B, 2))
  console.log('  gates', JSON.stringify(v.gates), 'D2', v.downgrades.D2.triggered, 'D3', v.downgrades.D3.triggered, 'D4', v.downgrades.D4.triggered, '→', v.level, '| flag', v.noExtraDrawdownFlag)
}
console.log('drift', JSON.stringify(res.drift), 'rho', f(res.diversificationBaseline.rho), 'baseline', f(res.diversificationBaseline.baseline))
console.log('rates', JSON.stringify(rates))
