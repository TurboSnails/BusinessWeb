// L-053 功效与门槛校准 v1（冻结前，按 REVIEW-1 必改 1–5、7 与建议 1、3、4 重写）。
// **只用模拟收益**：不读取任何候选或基准的价格 / 收益文件（本脚本不打开 data-raw 下任何文件）。
// 参数（年化）都是事先假设（低波组合风险约为市场 3/4：Clarke, de Silva, Thorley 2006；A 股宽基波动约 25%），不是用 H20269 / H00300 估出来的。
//
// 模型：B 超额日收益 x_t = μ/252 + √h_t·z_t；h_t 为 GARCH(1,1)（α 0.08、β 0.90，无条件年化波动 sig，默认 25%，另有 20%）或常数（iid）。
//   S1 超额 s_t = a/252 + b_t·x_t + e_t，b = ρ·r，e_t ~ N(0, σ_e²·h_t/h̄)，σ_e = r·σ·√(1−ρ²)（波动比 r、相关 ρ；残差与大盘同步聚集）。
//   H0_vol：r = 1（S1 不比 B 更稳）。H0_dd：a = 0、b 恒定（S1 只是「β 较低的 B + 独立噪声」，即「少买一点宽基」）。
//   H0_tvb：同 H0_dd，但 β 按 AR(1) 缓慢漂移（日持续性 0.995，稳态标准差 tvb = 15% / 20% / 25%），与大跌无关。
//   H1_q：B 的 20% 交替峰谷大跌段内（峰值日之后至谷底日）b_t = q·b；H1_a：a = +2%/年（β 对称）；
//   H1_dd（建议 1，只报告）：B 当日超额 < 0 时 b_t = 0.8·b（下行 β）；H1_hv（建议 1，只报告）：B 过去 60 日实现波动处于本路径上四分位时 b_t = 0.8·b。
//   C2 = 70% B + 30% S1，每 21 个交易日再平衡一次。现金 1.5%/年；费用与红利税扣减两边近似相同，模拟里不计。
// 前推（PREREG 第九节）：峰谷规则在基点（2026-11-30 收盘）以「牛市、运行高点 = 基点」重启，与模拟起点一致（必改 4 选 A）；
//   判定时点 = max(60 个月, 第 2 个已确认段确认后的月末)，最迟 120 个月；未确认段（判定时已进入熊市但谷底未确认）的日子不进 β̂_D、β̂_N 与 Lβ。
//   F1（建议 4 采纳）：满 36 个月时一次性判定，只看 σ 比。F2：判定时点 βr ≤ c3(段数桶) 且 Lβ ≤ 1 且 MDD(S) 不深于 MDD(B*)；C2 的 F2 以 C1 的 F2 为前提（必改 7）。
// 校准（必改 1、2）：种子 A（CAL）校准、目标最差单元 ≤ 0.09；种子 B（VAL）验证，某桶最差 > 0.10 就把该桶门槛下调一步直到满足；种子 C（CHK）只报告。
//   1 段桶用「120 个月内恰好 1 段已确认」的路径（B 波动 20% 下拒绝抽样，每单元 NB1 条），2 段与 ≥ 3 段桶用按判定规则得到的路径。H0 族含 β 漂移 25%。
// 历史（第七节）：W1 = 2,391 个交易日、前半 1,220 天（000300 日历，必改 10）；只保留 3–5 段的模拟窗口（建议 3）。
// β 漂移估计量尺度表 driftScale（REVIEW-2 必改 1）：独立种子 20261219，放在最后计算，不改变其余输出。
// 用法：node docs/research/lowvol-core-cn-2026-11-28/power.mjs  → 写出同目录 power-results.json（约 6–7 分钟）
import fs from 'node:fs'
import path from 'node:path'

const HERE = path.dirname(new URL(import.meta.url).pathname)
const CAL = 20261128, VAL = 20261212, CHK = 20270101
const NPATH = Number(process.env.NPATH || 10000), NB1 = Number(process.env.NB1 || 1000), NCHK = Number(process.env.NCHK || 5000), NSIM_H = Number(process.env.NSIM_H || 2000)
const MU = 0.06, SIG = 0.25, RF = 0.015 / 252, GA = 0.08, GB = 0.90
const M = 21, F36 = 36 * M, FMIN = 60 * M, FMAX = 120 * M
const NW1 = 2391, NW1A = 1220, PAD = 750
const ECON = { C1: { vr: 0.85, vrHalf: 0.90, mddGain: 5, L: 0.80, Lb: 0.90, ann: 1.5, vrFals: 0.95 }, C2: { vr: 0.95, vrHalf: 0.97, mddGain: 2, L: 0.93, Lb: 0.97, ann: 0.5, vrFals: 0.99, s1: 0.98 } }
const T_CAL = 0.09, T_VAL = 0.10

function rng(seed) { let s = seed >>> 0; return () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
function gauss(u) { let sp = null; return () => { if (sp !== null) { const v = sp; sp = null; return v } let a, b, q; do { a = 2 * u() - 1; b = 2 * u() - 1; q = a * a + b * b } while (q >= 1 || q === 0); const f = Math.sqrt(-2 * Math.log(q) / q); sp = b * f; return a * f } }

function genB(n, p, G) {
  const sig = p.sig ?? SIG, sd = sig / Math.sqrt(252), hh = sd * sd
  const xB = new Float64Array(n), sc = new Float64Array(n)
  let h = hh, eps = 0
  for (let t = 0; t < n; t++) {
    if (p.garch) h = hh * (1 - GA - GB) + GA * eps * eps + GB * h
    sc[t] = Math.sqrt(h); eps = sc[t] * G(); xB[t] = MU / 252 + eps
  }
  return { xB, sc, sd }
}
function genS({ xB, sc, sd }, n, p, G) {
  const { r, rho, a = 0, q = 1, tvb = 0, dd = 1, hv = 1 } = p
  const b = rho * r, se = r * sd * Math.sqrt(1 - rho * rho)
  const dec = new Uint8Array(n)
  if (q !== 1) for (const e of zigzag(xB, n)) for (let t = e.p + 1; t <= e.tr; t++) dec[t] = 1
  let hiv = null
  if (hv !== 1) { // 过去 60 日实现波动（不含当日）处于本路径上四分位
    const rv = new Float64Array(n); let acc = 0
    for (let t = 0; t < n; t++) { if (t >= 60) rv[t] = acc; acc += xB[t] * xB[t]; if (t >= 60) acc -= xB[t - 60] * xB[t - 60] }
    const srt = Array.from(rv.slice(60)).sort((x, y) => x - y), thr = srt[Math.floor(0.75 * srt.length)]
    hiv = new Uint8Array(n); for (let t = 60; t < n; t++) hiv[t] = rv[t] > thr ? 1 : 0
  }
  const xS = new Float64Array(n), xC = new Float64Array(n)
  let wB = 0.7, wS = 0.3, uu = 0
  const PHI = 0.995
  for (let t = 0; t < n; t++) {
    if (tvb) uu = PHI * uu + Math.sqrt(1 - PHI * PHI) * tvb * G()
    const x = xB[t]
    let bt = b * (1 + uu)
    if (dec[t]) bt *= q
    if (dd !== 1 && x < 0) bt *= dd
    if (hiv && hiv[t]) bt *= hv
    const s = a / 252 + bt * x + se * (sc[t] / sd) * G()
    xS[t] = s
    const RB = RF + x, RS = RF + s
    const tot = wB * (1 + RB) + wS * (1 + RS)
    xC[t] = (wB * RB + wS * RS) / (wB + wS) - RF
    wB = wB * (1 + RB) / tot; wS = wS * (1 + RS) / tot
    if ((t + 1) % M === 0) { wB = 0.7; wS = 0.3 }
  }
  return { xS, xC }
}

// 20% 交替峰谷（对 B 总收益净值；起点 = 牛市、运行高点 = 基点净值 1）。返回 {p 峰值日, en 进入熊市日, tr 谷底日（未确认时为运行低点）, conf 确认日（未确认 −1）}；p = −1 表示峰值就是基点
function zigzag(xB, n) {
  const eps = []
  let nav = 1, state = 0, hiI = -1, hi = 1, loI = -1, lo = 1, pk = -1, en = -1
  for (let t = 0; t < n; t++) {
    nav *= 1 + RF + xB[t]
    if (state === 0) { if (nav > hi) { hi = nav; hiI = t } if (nav <= hi * 0.8) { state = 1; pk = hiI; lo = nav; loI = t; en = t } }
    else { if (nav < lo) { lo = nav; loI = t } if (nav >= lo * 1.2) { eps.push({ p: pk, en, tr: loI, conf: t }); state = 0; hi = nav; hiI = t } }
  }
  if (state === 1) eps.push({ p: pk, en, tr: loI, conf: -1 })
  return eps
}
function segRet(R, p, e, k = 1) { let v = 1; for (let t = p + 1; t <= e; t++) v *= 1 + RF + k * R[t]; return v - 1 }
function sdRatio(xS, xB, i0, i1) {
  const n = i1 - i0 + 1; let mS = 0, mB = 0
  for (let t = i0; t <= i1; t++) { mS += xS[t]; mB += xB[t] } mS /= n; mB /= n
  let vS = 0, vB = 0; for (let t = i0; t <= i1; t++) { vS += (xS[t] - mS) ** 2; vB += (xB[t] - mB) ** 2 }
  return Math.sqrt(vS / vB)
}
// segs：计入段 [{p, e}]；excl：排除日区间 [{p, e}]（不进 β̂_D、β̂_N）
function stats(xS, xB, i0, i1, segs, excl = []) {
  const n = i1 - i0 + 1
  let mS = 0, mB = 0
  for (let t = i0; t <= i1; t++) { mS += xS[t]; mB += xB[t] }
  mS /= n; mB /= n
  let vS = 0, vB = 0, cSB = 0
  for (let t = i0; t <= i1; t++) { const ds = xS[t] - mS, db = xB[t] - mB; vS += ds * ds; vB += db * db; cSB += ds * db }
  const sdS = Math.sqrt(vS / (n - 1)), sdB = Math.sqrt(vB / (n - 1))
  const beta = cSB / vB, vr = sdS / sdB
  const mdd = (k, src) => { let nav = 1, hi = 1, dd = 0; for (let t = i0; t <= i1; t++) { nav *= 1 + RF + k * src[t]; if (nav > hi) hi = nav; const d = nav / hi - 1; if (d < dd) dd = d } return dd * 100 }
  const ann = (src) => { let lg = 0; for (let t = i0; t <= i1; t++) lg += Math.log(1 + RF + src[t]); return (Math.exp(lg * 252 / n) - 1) * 100 }
  const out = { vr, beta, mddS: mdd(1, xS), mddB: mdd(1, xB), mddBs: mdd(vr, xB), shS: mS / sdS * Math.sqrt(252), shB: mB / sdB * Math.sqrt(252), annS: ann(xS), annB: ann(xB) }
  if (segs && segs.length) {
    let sS = 0, sB = 0, sBb = 0, sBs = 0
    for (const g of segs) { sS += segRet(xS, g.p, g.e); sB += segRet(xB, g.p, g.e); sBb += segRet(xB, g.p, g.e, beta); sBs += segRet(xB, g.p, g.e, vr) }
    const D = new Uint8Array(i1 + 1) // 0 = 段外，1 = 段内，2 = 排除
    for (const g of excl) for (let t = Math.max(i0, g.p + 1); t <= Math.min(i1, g.e); t++) D[t] = 2
    for (const g of segs) for (let t = Math.max(i0, g.p + 1); t <= Math.min(i1, g.e); t++) D[t] = 1
    const slope = (flag) => { let n2 = 0, a = 0, b = 0; for (let t = i0; t <= i1; t++) if (D[t] === flag) { n2++; a += xS[t]; b += xB[t] } a /= n2; b /= n2; let c = 0, v = 0; for (let t = i0; t <= i1; t++) if (D[t] === flag) { c += (xS[t] - a) * (xB[t] - b); v += (xB[t] - b) ** 2 } return c / v }
    const bD = slope(1), bN = slope(0)
    Object.assign(out, { L: sS / sB, Lb: sS / sBb, Ls: sS / sBs, nSeg: segs.length, br: bD / bN })
  } else Object.assign(out, { L: NaN, Lb: NaN, Ls: NaN, nSeg: 0, br: NaN })
  return out
}
function placeboP(xS, xB, N, segs, actualLb) {
  let mS = 0, mB = 0; for (let t = 0; t < N; t++) { mS += xS[t]; mB += xB[t] } mS /= N; mB /= N
  let c = 0, v = 0; for (let t = 0; t < N; t++) { c += (xS[t] - mS) * (xB[t] - mB); v += (xB[t] - mB) ** 2 }
  const beta = c / v, alpha = mS - beta * mB
  const e = new Float64Array(N); for (let t = 0; t < N; t++) e[t] = xS[t] - alpha - beta * xB[t]
  let den = 0; for (const g of segs) den += segRet(xB, g.p, g.e, beta)
  let le = 0, K = 0
  for (let k = 250; k <= N - 250; k += 21) {
    let num = 0
    for (const g of segs) { let vv = 1; for (let t = g.p + 1; t <= g.e; t++) vv *= 1 + RF + alpha + beta * xB[t] + e[(t + k) % N]; num += vv - 1 }
    if (num / den <= actualLb) le++
    K++
  }
  return (le + 1) / (K + 1)
}

// ---------- 前推 ----------
function forwardRow(B, S) {
  const { xB } = B, { xS, xC } = S
  const ep = zigzag(xB, FMAX)
  const conf = ep.filter((e) => e.conf >= 0)
  let T = FMAX
  if (conf.length >= 2) T = Math.max(FMIN, Math.min(FMAX, Math.ceil((conf[1].conf + 1) / M) * M))
  const segs = conf.filter((e) => e.conf < T).map((e) => ({ p: e.p, e: e.tr }))
  const excl = ep.filter((e) => e.en < T && !(e.conf >= 0 && e.conf < T)).map((e) => ({ p: e.p, e: T - 1 }))
  return { T, nSeg: segs.length, s1: stats(xS, xB, 0, T - 1, segs, excl), s2: stats(xC, xB, 0, T - 1, segs, excl), v36a: sdRatio(xS, xB, 0, F36 - 1), v36c: sdRatio(xC, xB, 0, F36 - 1) }
}
function forwardCell(p, seed, npath, nb1) {
  const G = gauss(rng(seed))
  const rows = []
  for (let i = 0; i < npath; i++) { const B = genB(FMAX, p, G); rows.push(forwardRow(B, genS(B, FMAX, p, G))) }
  // 拒绝抽样：120 个月内恰好 1 段已确认（判定时点 = 120 个月）。B 波动 25% 时这种路径只占约 0.3%，抽样太慢，
  // 所以 1 段桶统一用 B 波动 20% 生成 B（约 4% 的路径恰好 1 段，接近 2014 年以后 A 股的回撤频率），S 的参数（r、ρ、β 漂移、GARCH）取本单元自己的。
  const one = []
  const G2 = gauss(rng(seed + 7919))
  const p1 = { ...p, sig: 0.2 }
  let tries = 0
  while (one.length < nb1 && tries < 100 * nb1) {
    tries++
    const B = genB(FMAX, p1, G2)
    if (zigzag(B.xB, FMAX).filter((e) => e.conf >= 0).length !== 1) continue
    one.push(forwardRow(B, genS(B, FMAX, p1, G2)))
  }
  return { rows, one, oneRate: tries ? one.length / tries : NaN }
}
const bucket = (n) => (n >= 3 ? 3 : n)
const bucketRows = (cell, b) => (b === 1 ? [...cell.one, ...cell.rows.filter((r) => r.nSeg === 1)] : cell.rows.filter((r) => bucket(r.nSeg) === b))
const f2 = (s, c3, n) => n >= 1 && s.br <= c3[bucket(n)] && s.Lb <= 1 && s.mddS >= s.mddBs
const passF2 = (r, cand, C) => (cand === 'C1' ? f2(r.s1, C.C1, r.nSeg) : f2(r.s1, C.C1, r.nSeg) && f2(r.s2, C.C2, r.nSeg))
const rate = (rows, f) => (rows.length ? rows.filter(f).length / rows.length : NaN)
const q = (arr, pp) => { const a = [...arr].filter((x) => Number.isFinite(x)).sort((x, y) => x - y); return a.length ? a[Math.min(a.length - 1, Math.floor(pp * a.length))] : NaN }

const MODELS = { iid: false, garch: true }
const H0VOL = [], H0DD = [], POWER = []
for (const [mn, garch] of Object.entries(MODELS)) {
  for (const rho of [0.65, 0.75, 0.9]) H0VOL.push([`H0vol_${mn}_rho${rho}`, { r: 1, rho, garch }])
  for (const r of [0.75, 0.85]) for (const rho of [0.65, 0.75, 0.9]) H0DD.push([`H0dd_${mn}_r${r}_rho${rho}`, { r, rho, garch }])
  H0DD.push([`H0dd_${mn}_sig20`, { r: 0.8, rho: 0.85, garch, sig: 0.2 }])
  for (const tvb of [0.15, 0.2, 0.25]) H0DD.push([`H0tvb${tvb}_${mn}`, { r: 0.8, rho: 0.85, garch, tvb }])
  for (const [r, rho] of [[0.75, 0.85], [0.8, 0.85], [0.85, 0.85], [0.9, 0.85], [0.8, 0.65]]) POWER.push([`P1_${mn}_r${r}_rho${rho}`, { r, rho, garch }])
  for (const qq of [0.8, 0.7]) POWER.push([`H1q${qq}_${mn}`, { r: 0.8, rho: 0.85, q: qq, garch }])
  POWER.push([`H1q0.8_${mn}_sig20`, { r: 0.8, rho: 0.85, q: 0.8, garch, sig: 0.2 }])
  POWER.push([`H1q0.8_${mn}_tvb0.2`, { r: 0.8, rho: 0.85, q: 0.8, garch, tvb: 0.2 }])
  POWER.push([`H1a2_${mn}`, { r: 0.8, rho: 0.85, a: 0.02, garch }])
  POWER.push([`H1dd0.8_${mn}`, { r: 0.8, rho: 0.85, dd: 0.8, garch }])
  POWER.push([`H1hv0.8_${mn}`, { r: 0.8, rho: 0.85, hv: 0.8, garch }])
}
const t0 = Date.now()
const run = (list, seed, np, nb) => Object.fromEntries(list.map(([k, p], i) => [k, forwardCell(p, seed + 101 * i, np, nb)]))
const cal = { vol: run(H0VOL, CAL, NPATH, 0), dd: run(H0DD, CAL, NPATH, NB1) }
console.error('cal', ((Date.now() - t0) / 1000).toFixed(0), 's')
const val = { vol: run(H0VOL, VAL, NPATH, 0), dd: run(H0DD, VAL, NPATH, NB1), pw: run(POWER, VAL, NPATH, NB1) }
console.error('val', ((Date.now() - t0) / 1000).toFixed(0), 's')
const chk = { vol: run(H0VOL, CHK, NCHK, 0), dd: run(H0DD, CHK, NCHK, Math.round(NB1 / 2)) }
console.error('chk', ((Date.now() - t0) / 1000).toFixed(0), 's')

// F1：c1_stat 由 H0_vol（S1 不比 B 更稳）在 36 个月时 σ(S1)/σ(B) 的分布确定
let c1 = null
for (let c = 1.0; c >= 0.5; c = Math.round((c - 0.005) * 1000) / 1000) if (Math.max(...Object.values(cal.vol).map((cl) => rate(cl.rows, (r) => r.v36a <= c))) <= T_CAL) { c1 = c; break }
while (Math.max(...Object.values(val.vol).map((cl) => rate(cl.rows, (r) => r.v36a <= c1))) > T_VAL) c1 = Math.round((c1 - 0.005) * 1000) / 1000
const F1 = { C1: (r) => r.v36a <= Math.min(ECON.C1.vr, c1), C2: (r) => r.v36c <= ECON.C2.vr && r.v36a <= c1, C2_only095: (r) => r.v36c <= ECON.C2.vr }

// F2：按桶校准；C1 先，C2 以 C1 为前提
const C3 = { C1: {}, C2: {} }
for (const cand of ['C1', 'C2']) {
  for (const b of [1, 2, 3]) {
    const worstAt = (set, c) => Math.max(...Object.values(set).map((cl) => { const rr = bucketRows(cl, b); return rr.length >= 200 ? rate(rr, (r) => passF2(r, cand, { ...C3, [cand]: { ...C3[cand], [b]: c } })) : 0 }))
    let c = 1.0
    while (c > 0 && worstAt(cal.dd, c) > T_CAL) c = Math.round((c - 0.01) * 100) / 100
    while (c > 0 && worstAt(val.dd, c) > T_VAL) c = Math.round((c - 0.01) * 100) / 100
    C3[cand][b] = c
  }
  C3[cand][2] = Math.min(C3[cand][2], C3[cand][3]); C3[cand][1] = Math.min(C3[cand][1], C3[cand][2])
}

// ---------- 报告 ----------
const res = { note: '只用模拟收益；没有读取任何候选或基准数据。', settings: { CAL, VAL, CHK, NPATH, NB1, NCHK, NSIM_H, MU, SIG, rf: 0.015, GARCH: [GA, GB], M, F36, FMIN, FMAX, NW1, NW1A, ECON, T_CAL, T_VAL }, forward: { c1_stat: c1, c1_used: { C1: Math.min(ECON.C1.vr, c1), C2: `σ(C2)/σ(B) ≤ ${ECON.C2.vr} 且 σ(S1)/σ(B) ≤ ${c1}` }, c3: C3 } }
const f1tbl = (set) => Object.fromEntries(Object.entries(set).map(([k, cl]) => [k, { C1: rate(cl.rows, F1.C1), C2: rate(cl.rows, F1.C2), C2_only095: rate(cl.rows, F1.C2_only095), v36aMedian: q(cl.rows.map((r) => r.v36a), 0.5), v36cMedian: q(cl.rows.map((r) => r.v36c), 0.5) }]))
res.forward.F1 = { validation_H0vol: f1tbl(val.vol), check_H0vol: f1tbl(chk.vol), power: f1tbl(Object.fromEntries(Object.entries(val.pw).filter(([k]) => k.startsWith('P1') || k.startsWith('H1q')))) }
const f2tbl = (set) => Object.fromEntries(Object.entries(set).map(([k, cl]) => {
  const o = { oneRate: cl.oneRate }
  for (const cand of ['C1', 'C2']) {
    o[cand] = { overall: rate(cl.rows, (r) => passF2(r, cand, C3)) }
    for (const b of [1, 2, 3]) { const rr = bucketRows(cl, b); o[cand][`b${b}`] = rate(rr, (r) => passF2(r, cand, C3)); o[cand][`n${b}`] = rr.length }
  }
  o.familyAny = rate(cl.rows, (r) => passF2(r, 'C1', C3) || passF2(r, 'C2', C3))
  o.brMedian = q(cl.rows.map((r) => r.s1.br), 0.5); o.LbMedian = q(cl.rows.map((r) => r.s1.Lb), 0.5); o.LsMedian = q(cl.rows.map((r) => r.s1.Ls), 0.5)
  o.Ls_le_1 = rate(cl.rows.filter((r) => r.nSeg > 0), (r) => r.s1.Ls <= 1); o.Lb_le_1 = rate(cl.rows.filter((r) => r.nSeg > 0), (r) => r.s1.Lb <= 1)
  return [k, o]
}))
res.forward.F2 = { calibration_H0: f2tbl(cal.dd), validation_H0: f2tbl(val.dd), check_H0: f2tbl(chk.dd), power: f2tbl(val.pw) }
for (const mn of Object.keys(MODELS)) for (const [tag, key] of [['sig25', `H0dd_${mn}_r0.75_rho0.75`], ['sig20', `H0dd_${mn}_sig20`]]) {
  const rows = val.dd[key].rows, T = rows.map((r) => r.T / M)
  res.forward[`timing_${mn}_${tag}`] = { medianMonths: q(T, 0.5), p75: q(T, 0.75), p90: q(T, 0.9), shareAt120: rate(rows, (r) => r.T === FMAX), share1seg: rate(rows, (r) => r.nSeg === 1), share0seg: rate(rows, (r) => r.nSeg === 0), meanSegs: rows.reduce((s, r) => s + r.nSeg, 0) / rows.length, oneSegAt120_rate: val.dd[key].oneRate }
}

// ---------- 历史核对（W1 长度，只保留 3–5 段的窗口） ----------
function historyCell(p, seed) {
  const G = gauss(rng(seed))
  const sims = []
  let tries = 0
  while (sims.length < NSIM_H && tries < 50 * NSIM_H) {
    tries++
    const n = NW1 + PAD
    const B = genB(n, p, G)
    const segs = zigzag(B.xB, n).filter((e) => e.p < NW1 && e.en < NW1).map((e) => ({ p: e.p, e: Math.min(e.conf < 0 ? NW1 - 1 : e.tr, NW1 - 1) }))
    if (segs.length < 3 || segs.length > 5) continue
    const { xS, xC } = genS(B, n, p, G)
    const o = {}
    for (const [cand, src] of [['C1', xS], ['C2', xC]]) {
      const w = stats(src, B.xB, 0, NW1 - 1, segs)
      o[cand] = { w, ha: stats(src, B.xB, 0, NW1A - 1, null), hb: stats(src, B.xB, NW1A, NW1 - 1, null), pP: placeboP(src, B.xB, NW1, segs, w.Lb), nSeg: segs.length, v1: cand === 'C2' ? sdRatio(xS, B.xB, 0, NW1 - 1) : null }
    }
    sims.push(o)
  }
  return sims
}
const HH0 = [], HOTHER = []
for (const [mn, garch] of Object.entries(MODELS)) {
  for (const [r, rho] of [[0.8, 0.85], [0.75, 0.75], [0.85, 0.9], [0.8, 0.65]]) HH0.push([`H0dd_${mn}_r${r}_rho${rho}`, { r, rho, garch }])
  for (const tvb of [0.15, 0.2, 0.25]) HH0.push([`H0tvb${tvb}_${mn}`, { r: 0.8, rho: 0.85, garch, tvb }])
  for (const rho of [0.65, 0.85]) HOTHER.push([`H0vol_${mn}_rho${rho}`, { r: 1, rho, garch }])
  for (const qq of [0.8, 0.7]) HOTHER.push([`H1q${qq}_${mn}`, { r: 0.8, rho: 0.85, q: qq, garch }])
  HOTHER.push([`H1a2_${mn}`, { r: 0.8, rho: 0.85, a: 0.02, garch }])
}
const hrun = (list, seed) => Object.fromEntries(list.map(([k, p], i) => [k, historyCell(p, seed + 101 * i)]))
const hcal = hrun(HH0, CAL + 1), hval = { ...hrun(HH0, VAL + 1), ...hrun(HOTHER, VAL + 2) }
console.error('history', ((Date.now() - t0) / 1000).toFixed(0), 's')
const hist = {}
for (const cand of ['C1', 'C2']) {
  const E = ECON[cand]
  const g3 = (o, c) => o[cand].nSeg > 0 && o[cand].w.br <= c && o[cand].w.Lb <= E.Lb
  let c = 1.0
  while (c > 0 && Math.max(...Object.values(hcal).map((s) => rate(s, (o) => g3(o, c)))) > T_CAL) c = Math.round((c - 0.01) * 100) / 100
  while (c > 0 && Math.max(...HH0.map(([k]) => rate(hval[k], (o) => g3(o, c)))) > T_VAL) c = Math.round((c - 0.01) * 100) / 100
  hist[cand] = { c3_hist: c, cells: {} }
  for (const [k, sims] of Object.entries(hval)) {
    const lv = { 未证伪: 0, 降波动未证伪_超出降仓未证实: 0, 不稳定: 0, 不通过: 0 }, g = {}
    const add = (kk, v) => { g[kk] = (g[kk] || 0) + (v ? 1 : 0) }
    for (const o of sims) {
      const { w, ha, hb, pP, v1 } = o[cand]
      const G1 = w.vr <= E.vr && ha.vr <= E.vrHalf && hb.vr <= E.vrHalf && (cand === 'C1' || v1 <= E.s1)
      const G2 = w.mddS - w.mddB >= E.mddGain && w.L <= E.L
      const G3 = g3(o, c)
      const G4 = w.mddS >= w.mddBs - 1
      const G5 = pP <= 0.10
      const G6 = w.shS >= w.shB - 0.02 && ha.shS >= ha.shB - 0.05 && hb.shS >= hb.shB - 0.05
      const G7 = w.annS >= w.annB - E.ann
      const fals = w.vr >= E.vrFals || (w.mddS < w.mddB && w.L >= 1)
      const noExtra = w.Lb > 1 && w.mddS < w.mddBs
      if (fals) lv.不通过++
      else if (G1 && G2 && G3 && G4 && G5 && G6 && G7) lv.未证伪++
      else if (G1 && G2 && G6 && G7) lv.降波动未证伪_超出降仓未证实++
      else lv.不稳定++
      add('G1', G1); add('G2', G2); add('G3', G3); add('G4', G4); add('G5', G5); add('G6', G6); add('G7', G7); add('Q1falsified', fals); add('noExtraFlag', noExtra)
    }
    const nn = sims.length
    hist[cand].cells[k] = { n: nn, levels: Object.fromEntries(Object.entries(lv).map(([a, b]) => [a, b / nn])), gates: Object.fromEntries(Object.entries(g).map(([a, b]) => [a, b / nn])), brMedian: q(sims.map((o) => o[cand].w.br), 0.5), LbMedian: q(sims.map((o) => o[cand].w.Lb), 0.5), LsMedian: q(sims.map((o) => o[cand].w.Ls), 0.5) }
  }
}
res.history = hist

// ---------- β 漂移估计量的尺度（REVIEW-2 必改 1；只用模拟收益，独立种子，放在最后，不影响以上任何输出） ----------
// 第六节估计量：C1 超额对 B 超额按不重叠 126 天分块（末尾不足 126 天并入前一块），各块带截距 OLS 得 β̂_j 与 se_j；
// 漂移 = √max(0, Var(β̂_j) − mean(se_j²)) ÷ mean(β̂_j)，Var 用 ddof 1。在 W1 长度（2,391 天）的 H0_tvb 路径上记录其分布。
const DRIFT_SEED = 20261219, NDRIFT = Number(process.env.NDRIFT || 2000)
function driftEst(xS, xB, N) {
  const nb = Math.floor(N / 126), bs = [], ses = []
  for (let j = 0; j < nb; j++) {
    const i0 = j * 126, i1 = j === nb - 1 ? N - 1 : i0 + 125, n = i1 - i0 + 1
    let mS = 0, mB = 0; for (let t = i0; t <= i1; t++) { mS += xS[t]; mB += xB[t] } mS /= n; mB /= n
    let c = 0, v = 0; for (let t = i0; t <= i1; t++) { c += (xS[t] - mS) * (xB[t] - mB); v += (xB[t] - mB) ** 2 }
    const b = c / v, a = mS - b * mB
    let ssr = 0; for (let t = i0; t <= i1; t++) ssr += (xS[t] - a - b * xB[t]) ** 2
    bs.push(b); ses.push(Math.sqrt(ssr / (n - 2) / v))
  }
  const mb = bs.reduce((x, y) => x + y, 0) / bs.length
  const vb = bs.reduce((x, y) => x + (y - mb) ** 2, 0) / (bs.length - 1)
  const mse = ses.reduce((x, y) => x + y * y, 0) / ses.length
  return Math.sqrt(Math.max(0, vb - mse)) / mb
}
const driftScale = {}
{
  let i = 0
  for (const [mn, garch] of Object.entries(MODELS)) for (const tvb of [0, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4]) {
    const G = gauss(rng(DRIFT_SEED + 101 * i++)), p = { r: 0.8, rho: 0.85, garch, tvb }, est = []
    for (let k = 0; k < NDRIFT; k++) { const B = genB(NW1, p, G); const { xS } = genS(B, NW1, p, G); est.push(driftEst(xS, B.xB, NW1)) }
    driftScale[`${mn}_tvb${tvb}`] = { modelDrift: tvb, median: q(est, 0.5), p10: q(est, 0.1), p90: q(est, 0.9), shareAbove_median25: null, est }
  }
  // 触发值：模型漂移 25% 路径上估计量中位数（iid 与 GARCH 取较小者，触发更容易，偏严）
  const trig = Math.min(driftScale['iid_tvb0.25'].median, driftScale['garch_tvb0.25'].median)
  for (const v of Object.values(driftScale)) { v.shareAbove_median25 = v.est.filter((x) => x > trig).length / v.est.length; delete v.est }
  res.driftScale = { seed: DRIFT_SEED, n: NDRIFT, N: NW1, r: 0.8, rho: 0.85, trigger_median_at_model25: trig, ratio_median_to_model_at25: trig / 0.25, cells: driftScale }
}
console.error('driftScale', ((Date.now() - t0) / 1000).toFixed(0), 's')
fs.writeFileSync(`${HERE}/power-results.json`, JSON.stringify(res, (k, v) => (typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 1e4) / 1e4 : v), 1))

const r3 = (x) => (typeof x === 'number' ? Math.round(x * 1000) / 1000 : x)
console.log('c1_stat', c1, 'c3', JSON.stringify(C3))
console.log('driftScale', JSON.stringify(res.driftScale))
for (const [k, v] of Object.entries(res.forward)) if (k.startsWith('timing')) console.log(k, JSON.stringify(v))
for (const [nm, t] of Object.entries(res.forward.F1)) { console.log('\nF1', nm); for (const [k, v] of Object.entries(t)) console.log(' ', k.padEnd(26), JSON.stringify(Object.fromEntries(Object.entries(v).map(([a, b]) => [a, r3(b)])))) }
for (const [nm, t] of Object.entries(res.forward.F2)) { console.log('\nF2', nm); for (const [k, v] of Object.entries(t)) console.log(' ', k.padEnd(26), 'C1', JSON.stringify(Object.fromEntries(Object.entries(v.C1).map(([a, b]) => [a, r3(b)]))), 'C2', JSON.stringify(Object.fromEntries(Object.entries(v.C2).map(([a, b]) => [a, r3(b)]))), 'any', r3(v.familyAny), 'br', r3(v.brMedian), 'Lb', r3(v.LbMedian), 'Ls', r3(v.LsMedian), 'Ls≤1', r3(v.Ls_le_1), 'Lb≤1', r3(v.Lb_le_1), 'oneRate', r3(v.oneRate)) }
for (const [cand, v] of Object.entries(hist)) { console.log(`\nhistory ${cand} c3_hist ${v.c3_hist}`); for (const [k, t] of Object.entries(v.cells)) console.log(' ', k.padEnd(24), t.n, JSON.stringify(Object.fromEntries(Object.entries(t.levels).map(([a, b]) => [a, r3(b)]))), JSON.stringify(Object.fromEntries(Object.entries(t.gates).map(([a, b]) => [a, r3(b)]))), 'br', r3(t.brMedian), 'Lb', r3(t.LbMedian)) }
