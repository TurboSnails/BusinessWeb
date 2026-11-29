#!/usr/bin/env node
// L-061 组合诊断 · 独立第二实现（Node.js）。只依据 DIAG.md（c79df3ea）+ CLARIFY-1.md + COMMON.md + crisis_list.py 的规则写成。
// 用法：node docs/research/portfolio-modules-2026-11-29/replication/run.mjs
// 输出：同目录 results.json（只含汇总统计；不含 MF 月度序列或净值——AQR 条款）。
// 数据：AQR Capital Management, LLC.（TSMOM 因子）；Kenneth R. French Data Library；FRED DGS5；黄金现货（见 gold_daily.csv 来源列）。
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import {
  sha256, ym2n, addM, monthRange, readFirstSheet, excelSerialToYm, PCG64Generator, jacobiEig, symSqrt, symInv, genInv,
  matmul, transpose, diagM, sdSample, pearson, corrMatrix, cagr, cum, maxDD, maxDDNav, percentile,
} from './lib.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '../../../..')
const P = rel => path.join(ROOT, rel)
const fail = msg => { console.error(`停止：${msg}`); process.exit(1) }

// ---------------------------------------------------------------- 0. PRNG 自检（与 numpy 2.x default_rng(20261129) 的已知输出比对）
{
  const g = new PCG64Generator(20261129)
  const a = [0, 1, 2].map(() => g.integers(415, 35))
  const ok = a[0].slice(0, 10).join(',') === '399,91,359,66,168,113,94,353,147,289' && a.flat().reduce((s, x) => s + x, 0) === 21091
  if (!ok) fail('PCG64 移植与 numpy 已知输出不符')
}

// ---------------------------------------------------------------- 1. 输入与 SHA-256
const INPUTS = {
  ff: ['docs/research/trend-1871-2026-11-26/inputs/ff-factors.json', '018909a848fe11e6439f7799e2b4d989783f92b763de06d8191be288a2a629e8'],
  robust: ['docs/research/robustness-2026-11-25/inputs.json', '701bfabf'],
  sector: ['docs/research/sector-rotation-2026-11-26/results.json', 'c4b208e2'],
  industry: ['docs/research/defensive-tilt-2026-11-26/inputs/industry.json', '074a415e'],
  legs: ['docs/research/style-rotation-2026-11-28/confirm/legs_dxus_full.csv', '74bccea9'],
  aqr: ['data-raw/managed-futures/raw/aqr-Time-Series-Momentum-Factors-Monthly.xlsx', '33470930e2269c0d97be4732ec2d9c27ddbc69ac8133b059a263e27400263eeb'],
  bond: ['research-py/data/processed/bond5_daily.csv', 'a6940b97'],
  gold: ['research-py/data/processed/gold_daily.csv', 'e74e29f6'],
  pageTimeline: ['docs/research/return-objective-2026-11-28/inputs.json', null],
}
const SHA = {}
for (const [k, [rel, exp]] of Object.entries(INPUTS)) {
  const h = sha256(P(rel)); SHA[rel] = h
  if (exp && !h.startsWith(exp)) fail(`${rel} SHA-256 ${h} 不以 ${exp} 开头`)
}
const readJSON = rel => JSON.parse(readFileSync(P(rel), 'utf8'))
const readCSV = rel => {
  const lines = readFileSync(P(rel), 'utf8').trim().split(/\r?\n/)
  const hdr = lines[0].split(',')
  return lines.slice(1).map(l => { const v = l.split(','); return Object.fromEntries(hdr.map((h, i) => [h, v[i]])) })
}
const num = s => (s === undefined || s === '' ? null : Number(s))

// ---------------------------------------------------------------- 2. 基础序列
const ff = readJSON(INPUTS.ff[0])
const MKT = new Map(), RF = new Map()
for (const [m, x, rf] of ff.rows) { MKT.set(m, (x + rf) / 100); RF.set(m, rf / 100) }
const FF_MONTHS = ff.rows.map(r => r[0])
for (let i = 1; i < FF_MONTHS.length; i++) if (addM(FF_MONTHS[i - 1], 1) !== FF_MONTHS[i]) fail('KF 月份不连续')
const END = '2026-09', MF_END = '2026-05'
if (FF_MONTHS.at(-1) !== END) fail(`KF 最后一个月 ${FF_MONTHS.at(-1)}`)

// ---------------------------------------------------------------- 3. 模块序列（DIAG 第 3 节）
const SHARE = { offense: 1.0, 'lean-offense': 0.85, neutral: 0.70, 'lean-defense': 0.50, defense: 0.30 }
const tiersFrozen = new Map(readJSON(INPUTS.robust[0]).realtime.map(r => [r.d, r.pageFinal]))
const tiersPage = new Map(readJSON(INPUTS.pageTimeline[0]).monthly.timeline)

function buildV22(tiers) {
  const v = new Map(), w = new Map()
  for (const t of monthRange('1973-02', END)) {
    const tier = tiers.get(addM(t, -1)); if (!(tier in SHARE)) fail(`缺档位 ${addM(t, -1)}`)
    const s = SHARE[tier]; w.set(t, s); v.set(t, s * MKT.get(t) + (1 - s) * RF.get(t))
  }
  return { r: v, w }
}
const V22b = buildV22(tiersFrozen)
const V22 = V22b.r, W22 = V22b.w
const M13 = new Map()
for (const [t, w] of W22) {
  const w13 = Math.min(1.3, 1.3 * w); const c = 1 - w13
  M13.set(t, w13 * MKT.get(t) + c * (c >= 0 ? RF.get(t) : RF.get(t) + 0.015 / 12))
}

// SEC：直接读 series.S1
const sec = readJSON(INPUTS.sector[0])
const SEC = new Map(sec.series.months.map((m, i) => [m, sec.series.S1[i]]))

// TILT：P2 重算
const ind = readJSON(INPUTS.industry[0])
const IR = new Map(ind.returns.map(([d, r]) => [d, r.map(v => (v == null ? null : v / 100))]))
const IF = new Map(ind.firms), IS = new Map(ind.size)
const MLEG = new Map()
for (const t of ind.returns.map(r => r[0])) {
  const p = addM(t, -1); const f = IF.get(p), z = IS.get(p), r = IR.get(t)
  if (!f || !z) continue
  let sw = 0, s = 0
  for (let i = 0; i < r.length; i++) {
    if (r[i] == null || f[i] == null || z[i] == null || !(f[i] > 0) || !(z[i] > 0)) continue
    const cap = f[i] * z[i]; sw += cap; s += cap * r[i]
  }
  if (sw > 0) MLEG.set(t, s / sw)
}
const NIND = ind.industries.length
function lowVol10(t) {
  const hist = []
  for (let k = 1; k <= 36; k++) { const h = IR.get(addM(t, -k)); if (!h) fail(`TILT 缺 ${addM(t, -k)}`); hist.push(h) }
  const vols = []
  for (let i = 0; i < NIND; i++) {
    if (hist.some(h => h[i] == null)) continue
    vols.push([sdSample(hist.map(h => h[i])), i])
  }
  vols.sort((a, b) => (a[0] - b[0]) || (a[1] - b[1]))
  const rt = IR.get(t)
  return vols.slice(0, 10).map(x => x[1]).filter(i => rt[i] != null)
}
const TILT = new Map()
{
  let prevM = null, prevD = null
  for (const t of monthRange('1934-01', END)) {
    const m = MLEG.get(t); const r = IR.get(t); const mem = lowVol10(t)
    if (m == null || mem.length === 0) fail(`TILT 缺 ${t}`)
    const tgt = new Map(mem.map(i => [i, 0.3 / mem.length]))
    let to = 0
    if (prevD) {
      to += Math.abs(0.7 - prevM)
      for (const i of new Set([...tgt.keys(), ...prevD.keys()])) to += Math.abs((tgt.get(i) || 0) - (prevD.get(i) || 0))
    }
    let g = 0.7 * m; for (const [i, w] of tgt) g += w * r[i]
    TILT.set(t, (1 + g - 0.3 * 0.0015 / 12) * (1 - 0.001 * to) - 1)
    prevM = 0.7 * (1 + m) / (1 + g)
    prevD = new Map([...tgt].map(([i, w]) => [i, w * (1 + r[i]) / (1 + g)]))
  }
}

// STY：R2 连续模拟
const LEGS = ['V+', 'V-', 'M+', 'M-', 'P+', 'P-', 'I+', 'I-', 'S+', 'S-']
const PAIRS = [[0, 1], [2, 3], [4, 5], [6, 7], [8, 9]]
const legRows = new Map(readCSV(INPUTS.legs[0]).map(r => [r.month, { R: LEGS.map(c => num(r[c])), RF: num(r.RF), MKT: num(r.MKT) }]))
const MKTX = new Map([...legRows].map(([m, v]) => [m, v.MKT]))
function r2Weights(h) {
  const w = new Array(10).fill(0)
  const win = []; for (let k = 12; k >= 1; k--) { const row = legRows.get(addM(h, -k)); if (!row || row.R.some(x => x == null)) fail(`STY 缺窗口 ${h}`); win.push(row.R) }
  for (const [a, b] of PAIRS) {
    let d = 0; for (const x of win) d += x[a] - x[b]
    // 规格：先四舍五入到 1e-10 再比较；|d| < 5e-11 即视为 0（输入 6 位小数，真值为 1e-6 的整数倍）
    if (Math.abs(d) < 5e-11) { w[a] += 0.1; w[b] += 0.1 } else if (d > 0) w[a] += 0.2; else w[b] += 0.2
  }
  return w
}
function simR2(from, to) {
  const out = new Map(); let prev = null
  for (const h of monthRange(from, to)) {
    const w = r2Weights(h); const R = legRows.get(h).R
    if (R.some(x => x == null)) fail(`STY 缺 ${h}`)
    const tov = prev ? w.reduce((s, x, i) => s + Math.abs(x - prev[i]), 0) : 1
    const g = w.reduce((s, x, i) => s + x * R[i], 0)
    out.set(h, (1 + g) * (1 - 0.001 * tov) - 1)
    const grown = w.map((x, i) => x * (1 + R[i])); const sg = grown.reduce((s, x) => s + x, 0)
    prev = grown.map(x => x / sg)
  }
  return out
}
const STY = simR2('1991-11', END)

// MF
const TS = new Map()
{
  const rows = readFirstSheet(P(INPUTS.aqr[0]))
  let col = -1
  for (const row of rows) {
    if (col < 0) { if (row.length > 5 && row[1] === 'TSMOM') col = 1; continue }
    if (typeof row[0] !== 'number') continue
    const v = row[col]; if (typeof v !== 'number') fail('TSMOM 有空值')
    TS.set(excelSerialToYm(row[0]), v)
  }
  const ms = [...TS.keys()].sort()
  if (ms.length !== 497 || ms[0] !== '1985-01' || ms.at(-1) !== MF_END) fail(`TSMOM 月份 ${ms.length} ${ms[0]}–${ms.at(-1)}`)
  for (let i = 1; i < ms.length; i++) if (addM(ms[i - 1], 1) !== ms[i]) fail('TSMOM 不连续')
}
const MF = new Map(), KMF = new Map()
{
  const ms = [...TS.keys()].sort()
  for (const t of monthRange('1985-01', MF_END)) {
    const hist = ms.filter(m => m < t).map(m => TS.get(m))
    if (hist.length < 24) continue
    const sig = sdSample(hist.slice(-60)) * Math.sqrt(12)
    const k = Math.min(3, 0.10 / sig); KMF.set(t, k)
    MF.set(t, RF.get(t) + k * TS.get(t) - 0.015 / 12)
  }
}

// BOND
const BOND = new Map()
{
  const acc = new Map()
  for (const r of readCSV(INPUTS.bond[0])) {
    const x = num(r.ret); if (x == null) continue
    const m = r.date.slice(0, 7); acc.set(m, (acc.get(m) ?? 1) * (1 + x))
  }
  for (const [m, v] of acc) if (m !== '1962-01' && m <= END) BOND.set(m, v - 1)
}
// GOLD
const GOLD = new Map()
{
  const last = new Map()
  for (const r of readCSV(INPUTS.gold[0])) last.set(r.date.slice(0, 7), Number(r.price))
  const ms = [...last.keys()].sort()
  for (let i = 1; i < ms.length; i++) {
    if (addM(ms[i - 1], 1) !== ms[i]) fail(`黄金月份不连续 ${ms[i - 1]}→${ms[i]}`)
    if (ms[i] <= END) GOLD.set(ms[i], last.get(ms[i]) / last.get(ms[i - 1]) - 1)
  }
}

const SERIES = { MKT: new Map([...MKT]), V22, SEC, TILT, STY, MF, BOND, GOLD, M13 }
const covOf = s => { const ks = [...s.keys()].sort(); return { first: ks[0], last: ks.at(-1), n: ks.length, contiguous: ks.length === ym2n(ks.at(-1)) - ym2n(ks[0]) + 1 } }
const EXPECT_COV = { MKT: ['1926-07', END, 1203], V22: ['1973-02', END, 644], SEC: ['1927-07', END, 1191], TILT: ['1934-01', END, 1113], STY: ['1991-11', END, 419], MF: ['1987-01', MF_END, 473], BOND: ['1962-02', END, 776], GOLD: ['1975-02', END, 620], M13: ['1973-02', END, 644] }
const coverage = {}
for (const [k, s] of Object.entries(SERIES)) {
  const c = covOf(s); coverage[k] = c
  const [a, b, n] = EXPECT_COV[k]
  if (c.first !== a || c.last !== b || c.n !== n || !c.contiguous) fail(`${k} 覆盖 ${c.first}–${c.last} ${c.n} ≠ ${a}–${b} ${n}`)
}

// ---------------------------------------------------------------- 4. 核对 B（DIAG 第 9 节）
const sel = (s, a, b) => monthRange(a, b).map(t => { const v = s.get(t); if (v == null) fail(`缺 ${t}`); return v })
const statOf = (s, a, b) => { const r = sel(s, a, b); return { cagr: cagr(r), mdd: maxDD(r), n: r.length } }
const rec = {}
const check = (key, got, tgt, extra = {}) => {
  const dC = got.cagr - tgt.cagr, dD = got.mdd - tgt.mdd
  rec[key] = { ...extra, got, target: tgt, dCagr_pp: dC * 100, dMdd_pp: dD * 100, pass: Math.abs(dC) <= 0.0005 && Math.abs(dD) <= 0.0010 }
}
// 核对目标：从各研究已入库的结果文件读全精度值（DIAG 第 9 节写的是四舍五入到 1e-6 的同一批数字）
const T055 = readJSON('docs/research/managed-futures-2026-11-28/results.json')
const T037 = readJSON('docs/research/sector-rotation-2026-11-26/results.json')
const T026 = readJSON('docs/research/defensive-tilt-2026-11-26/results.json').results.P2
const T042 = readJSON('docs/research/style-rotation-2026-11-28/results.json').markets.dxus.R2
const T042c = readJSON('docs/research/style-rotation-2026-11-28/confirm/results.json').markets.dxus.R2
const T036 = readJSON('docs/research/trend-momentum-2026-11-26/results.json').report
const cm = o => ({ cagr: o.cagr, mdd: o.mdd ?? o.maxDd })
const L055 = { B0: cm(T055.reports.B0), SAT: cm(T055.reports.satellite_itself), C1: cm(T055.C1.cand), E1: cm(T055.E1_report.cand) }
check('V22_B0', statOf(V22, '1987-01', MF_END), L055.B0, { window: ['1987-01', MF_END], source: 'L-055 reports.B0' })
check('MF_satellite_itself', statOf(MF, '1987-01', MF_END), L055.SAT, { window: ['1987-01', MF_END], source: 'L-055 reports.satellite_itself' })
{
  const c1 = new Map(), e1 = new Map()
  for (const t of monthRange('1987-01', MF_END)) {
    const w = W22.get(t), m = MKT.get(t), rf = RF.get(t), rm = MF.get(t)
    const port = (weq, s) => { const c = 1 - weq - s; return weq * m + s * rm + c * (c >= 0 ? rf : rf + 0.015 / 12) }
    const w13 = Math.min(1.3, 1.3 * w)
    c1.set(t, port(w13, Math.min(0.15, 1.3 - w13)))
    e1.set(t, port(w, Math.min(0.15, 1 - w)))
  }
  check('C1_V22+MF', statOf(c1, '1987-01', MF_END), L055.C1, { window: ['1987-01', MF_END], source: 'L-055 C1.cand' })
  check('E1_V22+MF', statOf(e1, '1987-01', MF_END), L055.E1, { window: ['1987-01', MF_END], source: 'L-055 E1_report.cand' })
}
check('SEC_S1', statOf(SEC, '1927-07', END), cm(T037.main.S1.vsMKT.full.cand), { window: ['1927-07', END], source: 'L-037 main.S1.vsMKT.full.cand' })
check('TILT_P2_1934-1972', statOf(TILT, '1934-01', '1972-12'), cm(T026.main.S), { window: ['1934-01', '1972-12'], source: 'L-026 results.P2.main.S' })
check('TILT_P2_1973-2026', statOf(TILT, '1973-01', END), cm(T026.later['1973-2026'].S), { window: ['1973-01', END], source: 'L-026 results.P2.later["1973-2026"].S' })
check('TILT_M_1934-1972', statOf(MLEG, '1934-01', '1972-12'), cm(T026.main.M), { window: ['1934-01', '1972-12'], source: 'L-026 results.P2.main.M' })
check('TILT_M_1973-2026', statOf(MLEG, '1973-01', END), cm(T026.later['1973-2026'].M), { window: ['1973-01', END], source: 'L-026 results.P2.later["1973-2026"].M' })
check('STY_R2_1991-2023', statOf(STY, '1991-11', '2023-10'), cm(T042), { window: ['1991-11', '2023-10'], source: 'L-042 markets.dxus.R2' })
{
  const lock = simR2('2023-11', END); const r = [...lock.values()]
  const got = { cum: cum(r), mdd: maxDD(r), n: r.length }; const tgt = { cum: T042c.cum, mdd: T042c.maxDd }
  rec['STY_R2_lockbox_restart'] = { window: ['2023-11', END], source: 'L-042 confirm markets.dxus.R2（2023-11 重新建仓）', got, target: tgt, dCum_pp: (got.cum - tgt.cum) * 100, dMdd_pp: (got.mdd - tgt.mdd) * 100, dAnnualized_pp: ((1 + got.cum) ** (12 / got.n) - (1 + tgt.cum) ** (12 / got.n)) * 100, pass: Math.abs(got.mdd - tgt.mdd) <= 0.0010 && Math.abs((1 + got.cum) ** (12 / got.n) - (1 + tgt.cum) ** (12 / got.n)) <= 0.0005 }
}
// L-036 静态组合（evaluate 口径：漂移再平衡成本 + 持有费）
{
  const COUNTRIES = ['Australia', 'Belgium', 'Canada', 'France', 'Germany', 'Italy', 'Japan', 'Netherlands', 'Norway', 'Spain', 'Sweden', 'Switzerland', 'UK']
  const ctry = COUNTRIES.map(c => new Map(readCSV(`docs/research/defensive-trend-2026-11-26/inputs/processed/${c}.csv`).map(r => [r.month, num(r.equity_usd)])))
  for (const c of COUNTRIES) SHA[`docs/research/defensive-trend-2026-11-26/inputs/processed/${c}.csv`] = sha256(P(`docs/research/defensive-trend-2026-11-26/inputs/processed/${c}.csv`))
  const EXUS = new Map(); for (const t of monthRange('1978-01', '2025-12')) { const xs = ctry.map(m => m.get(t)); if (xs.some(x => x == null)) fail(`EXUS 缺 ${t}`); EXUS.set(t, xs.reduce((s, x) => s + x, 0) / xs.length) }
  const ASSET = { BOND, EXUS, GOLD, US: MKT, CASH: RF }
  const COST = { US: 0.0010, EXUS: 0.0010, BOND: 0.0005, GOLD: 0.0015, CASH: 0 }
  const FEE = { US: 0.0003, EXUS: 0.0007, BOND: 0.0015, GOLD: 0.0040, CASH: 0 }
  function staticMix(mix) {
    const ks = Object.keys(mix); const ms = monthRange('1978-01', '2025-12'); const net = []
    for (let i = 0; i < ms.length; i++) {
      const t = ms[i]; const g = ks.reduce((s, k) => s + mix[k] * ASSET[k].get(t), 0)
      let tc = 0
      if (i > 0) {
        const p = ms[i - 1]; const grown = ks.map(k => mix[k] * (1 + ASSET[k].get(p))); const sg = grown.reduce((s, x) => s + x, 0)
        ks.forEach((k, j) => { tc += COST[k] * Math.abs(mix[k] - grown[j] / sg) })
      }
      net.push(g - tc - ks.reduce((s, k) => s + mix[k] * FEE[k], 0) / 12)
    }
    return { cagr: cagr(net), mdd: maxDD(net), n: net.length }
  }
  check('BOND_6040', staticMix({ US: 0.6, BOND: 0.4 }), cm(T036.refs['6040'].full), { window: ['1978-01', '2025-12'], source: 'L-036 report.refs["6040"].full' })
  check('GOLD_fixedAvg_T1', staticMix({ BOND: 180 / 1152, EXUS: 331 / 1152, GOLD: 212 / 1152, US: 344 / 1152, CASH: 85 / 1152 }), cm(T036.fixedAvg.T1.cand), { window: ['1978-01', '2025-12'], source: 'L-036 report.fixedAvg.T1.cand', weights: 'BOND 180/1152, EXUS 331/1152, GOLD 212/1152, US 344/1152, CASH 85/1152（DIAG 七位小数的精确分数）' })
  // T2 平均权重 DIAG 未写出，取 L-036 results.json report.avgWeights.T2（已公开汇总值）
  check('GOLD_fixedAvg_T2', staticMix({ BOND: 0.1875, EXUS: 0.18446180555555555, GOLD: 0.14756944444444445, US: 0.1931423611111111, CASH: 0.2873263888888889 }), cm(T036.fixedAvg.T2.cand), { window: ['1978-01', '2025-12'], source: 'L-036 report.fixedAvg.T2.cand', weights: 'L-036 report.avgWeights.T2' })
}
const recFail = Object.entries(rec).filter(([, v]) => !v.pass).map(([k]) => k)

// ---------------------------------------------------------------- 5. 危机段（规则重算并与 DIAG 冻结表比对）
function crisisWindows() {
  const v = [1]; for (const t of FF_MONTHS) v.push(v.at(-1) * (1 + MKT.get(t)))
  const lab = j => addM(FF_MONTHS[0], j - 1) // 位置 j 对应第 j 个月末
  const eps = []; let pk = 0, cur = null
  for (let j = 1; j < v.length; j++) {
    if (v[j] >= v[pk]) { if (cur) { eps.push({ ...cur, rec: true }); cur = null } pk = j; continue }
    if (!cur) cur = { p: pk, t: j }; else if (v[j] < v[cur.t]) cur.t = j
  }
  if (cur) eps.push({ ...cur, rec: false })
  return eps.map(e => ({ peak: lab(e.p), first: lab(e.p + 1), trough: lab(e.t), months: e.t - e.p, depth: v[e.t] / v[e.p] - 1, recovered: e.rec })).filter(e => e.depth <= -0.15)
}
const CW = crisisWindows()
const DIAG_CW = [['1929-08', '1932-06', 34, -0.837], ['1946-05', '1947-05', 12, -0.243], ['1961-12', '1962-06', 6, -0.231], ['1966-01', '1966-09', 8, -0.155], ['1968-11', '1970-06', 19, -0.336], ['1972-12', '1974-09', 21, -0.465], ['1980-11', '1982-07', 20, -0.163], ['1987-08', '1987-11', 3, -0.299], ['1990-05', '1990-10', 5, -0.169], ['1998-06', '1998-08', 2, -0.173], ['2000-08', '2002-09', 25, -0.450], ['2007-10', '2009-02', 16, -0.503], ['2020-01', '2020-03', 2, -0.202], ['2021-12', '2022-09', 9, -0.248]]
if (CW.length !== 14) fail(`危机段 ${CW.length} ≠ 14`)
CW.forEach((c, i) => { const [p, t, n, d] = DIAG_CW[i]; if (c.peak !== p || c.trough !== t || c.months !== n || Math.abs(c.depth - d) > 0.0005 || !c.recovered) fail(`危机段 ${i + 1} 与 DIAG 不符`) })
const WINDOWS = [
  ...CW.map((c, i) => ({ id: `C${String(i + 1).padStart(2, '0')}`, kind: 'crisis', peak: c.peak, first: c.first, last: c.trough, months: c.months, mktDepth: c.depth })),
  { id: 'R1', kind: 'rate', first: '1994-02', last: '1994-11', months: 10 },
  { id: 'R2', kind: 'rate', first: '2013-05', last: '2013-08', months: 4 },
  { id: 'R3', kind: 'rate', first: '2022-01', last: '2022-10', months: 10 },
]
const CRISIS_MONTHS = new Set(CW.flatMap(c => monthRange(c.first, c.trough)))
if (CRISIS_MONTHS.size !== 182) fail(`危机月 ${CRISIS_MONTHS.size}`)

// ---------------------------------------------------------------- 6. 相关矩阵（DIAG 第 4、6 节）
const EX = {
  MKT: new Map([...MKT].map(([t, v]) => [t, v - RF.get(t)])),
  V22: new Map([...V22].map(([t, v]) => [t, v - RF.get(t)])),
  SEC: new Map([...SEC].map(([t, v]) => [t, v - MKT.get(t)])),
  TILT: new Map([...TILT].map(([t, v]) => [t, v - MLEG.get(t)])),
  STY: new Map([...STY].map(([t, v]) => [t, v - MKTX.get(t)])),
  MF: new Map([...MF].map(([t, v]) => [t, v - RF.get(t)])),
  BOND: new Map([...BOND].map(([t, v]) => [t, v - RF.get(t)])),
  GOLD: new Map([...GOLD].map(([t, v]) => [t, v - RF.get(t)])),
}
for (const [k, s] of Object.entries(EX)) for (const [t, v] of s) if (!Number.isFinite(v)) fail(`${k} ${t} 超额非数`)
const LABELS = ['MKT', 'V22', 'SEC', 'TILT', 'STY', 'MF', 'BOND', 'GOLD']

function pairMatrix(ex, filt) {
  const k = LABELS.length; const r = [], n = []
  for (let i = 0; i < k; i++) { r.push([]); n.push([]) }
  for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) {
    const a = ex[LABELS[i]], b = ex[LABELS[j]]
    const ms = [...a.keys()].filter(t => b.has(t) && filt(t)).sort()
    n[i][j] = ms.length
    r[i][j] = i === j ? 1 : pearson(ms.map(t => a.get(t)), ms.map(t => b.get(t)))
  }
  return { labels: LABELS, r, n }
}
function commonMatrix(ex, labels, a, b) {
  const ms = monthRange(a, b)
  const cols = labels.map(l => ms.map(t => { const v = ex[l].get(t); if (v == null) fail(`${l} 缺 ${t}`); return v }))
  return { labels, window: [a, b], months: ms.length, r: corrMatrix(cols), cols }
}
const corrFull = pairMatrix(EX, () => true)
const corr2000 = pairMatrix(EX, t => t >= '2000-01')
const corrCrisis = pairMatrix(EX, t => CRISIS_MONTHS.has(t))
const W1 = ['1991-11', MF_END], W2 = ['1987-01', MF_END]
const cW1 = commonMatrix(EX, LABELS, ...W1)
const cW2 = commonMatrix(EX, LABELS.filter(l => l !== 'STY'), ...W2)
if (cW1.months !== 415 || cW2.months !== 473) fail('共同窗口月数')

// 重叠月数核对
const EXP_FULL = [[1203, 644, 1191, 1113, 419, 473, 776, 620], [0, 644, 644, 644, 419, 473, 644, 620], [0, 0, 1191, 1113, 419, 473, 776, 620], [0, 0, 0, 1113, 419, 473, 776, 620], [0, 0, 0, 0, 419, 415, 419, 419], [0, 0, 0, 0, 0, 473, 473, 473], [0, 0, 0, 0, 0, 0, 776, 620], [0, 0, 0, 0, 0, 0, 0, 620]]
const EXP_CRI = [[182, 102, 182, 148, 54, 62, 135, 82], [0, 102, 102, 102, 54, 62, 102, 82], [0, 0, 182, 148, 54, 62, 135, 82], [0, 0, 0, 148, 54, 62, 135, 82], [0, 0, 0, 0, 54, 54, 54, 54], [0, 0, 0, 0, 0, 62, 62, 62], [0, 0, 0, 0, 0, 0, 135, 82], [0, 0, 0, 0, 0, 0, 0, 82]]
const overlapMismatch = []
for (let i = 0; i < 8; i++) for (let j = i; j < 8; j++) {
  if (corrFull.n[i][j] !== EXP_FULL[i][j]) overlapMismatch.push(`full ${LABELS[i]}-${LABELS[j]} ${corrFull.n[i][j]}≠${EXP_FULL[i][j]}`)
  if (corrCrisis.n[i][j] !== EXP_CRI[i][j]) overlapMismatch.push(`crisis ${LABELS[i]}-${LABELS[j]} ${corrCrisis.n[i][j]}≠${EXP_CRI[i][j]}`)
  const e2000 = (LABELS[i] === 'MF' || LABELS[j] === 'MF') ? 317 : 321
  if (corr2000.n[i][j] !== e2000) overlapMismatch.push(`2000 ${LABELS[i]}-${LABELS[j]} ${corr2000.n[i][j]}≠${e2000}`)
}
if (overlapMismatch.length) fail(`重叠月数不符：${overlapMismatch.join('; ')}`)

// ---------------------------------------------------------------- 7. ENB（DIAG 第 7 节 + CLARIFY-1）
function enbEntropy(C) {
  const lam = jacobiEig(C).values.map(x => Math.max(0, x)); const s = lam.reduce((a, b) => a + b, 0)
  let h = 0; for (const l of lam) { const p = l / s; if (p > 0) h -= p * Math.log(p) }
  return Math.exp(h)
}
function minTorsion(C) {
  const k = C.length
  const c = symSqrt(C); const cInv = symInv(c)
  let d = new Array(k).fill(1), fPrev = null, it = 0, pi = null, stopReason = 'maxIter'
  while (it < 10000) {
    it++
    const U = matmul(matmul(diagM(d), C), diagM(d)); const u = symSqrt(U); const uInv = symInv(u)
    const q = matmul(matmul(uInv, diagM(d)), c)
    const qc = matmul(q, c); const dNew = qc.map((r, i) => r[i])
    pi = matmul(diagM(dNew), q)
    let f = 0; for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) f += (c[i][j] - pi[i][j]) ** 2
    f = Math.sqrt(f)
    const dChange = Math.max(...dNew.map((x, i) => Math.abs(x - d[i])))
    d = dNew
    if (fPrev != null && Math.abs(f - fPrev) / f / k <= 1e-12 && dChange <= 1e-12) { stopReason = 'converged'; break }
    fPrev = f
  }
  const t = matmul(pi, cInv)
  const tCt = matmul(matmul(t, C), transpose(t))
  let offMax = 0; for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) if (i !== j) offMax = Math.max(offMax, Math.abs(tCt[i][j]))
  const w = new Array(k).fill(1 / k)
  const tInvT = transpose(genInv(t))
  const b = tInvT.map(r => r.reduce((s, x, j) => s + x * w[j], 0))
  const wCw = w.reduce((s, wi, i) => s + wi * C[i].reduce((a, cij, j) => a + cij * w[j], 0), 0)
  const contrib = b.map((x, i) => x * x * tCt[i][i] / wCw)
  const ent = ps => Math.exp(-ps.reduce((s, p) => s + (p > 0 ? p * Math.log(p) : 0), 0))
  const sb2 = b.reduce((s, x) => s + x * x, 0)
  return {
    value: ent(contrib), iterations: it, stop: stopReason, offDiagMax: offMax, converged: offMax <= 1e-6,
    contribSumMinus1: contrib.reduce((s, x) => s + x, 0) - 1, contributions: contrib,
    literal_diag_formula_value: ent(b.map(x => x * x / sb2)),
  }
}
function bootstrapENB(cols, T) {
  const rng = new PCG64Generator(20261129); const nb = Math.ceil(T / 12); const draws = []
  for (let b = 0; b < 2000; b++) {
    const starts = rng.integers(T, nb); const idx = []
    for (const s of starts) for (let j = 0; j < 12; j++) idx.push((s + j) % T)
    idx.length = T
    draws.push(enbEntropy(corrMatrix(cols.map(c => idx.map(i => c[i])))))
  }
  return { ci: [percentile(draws, 2.5), percentile(draws, 97.5)], drawsMean: draws.reduce((s, x) => s + x, 0) / draws.length }
}
const LAYERS = {
  W1: { equityExcess: ['SEC', 'TILT', 'STY'], satellite: ['MF', 'BOND', 'GOLD'], combined: ['V22', 'SEC', 'TILT', 'STY', 'MF', 'BOND', 'GOLD'] },
  W2: { equityExcess: ['SEC', 'TILT'], satellite: ['MF', 'BOND', 'GOLD'], combined: ['V22', 'SEC', 'TILT', 'MF', 'BOND', 'GOLD'] },
}
const enb = {}
for (const [wname, [a, b]] of Object.entries({ W1, W2 })) {
  enb[wname] = { window: [a, b] }
  for (const [layer, labels] of Object.entries(LAYERS[wname])) {
    const cm = commonMatrix(EX, labels, a, b)
    const eig = jacobiEig(cm.r).values.slice().sort((x, y) => y - x)
    const mt = minTorsion(cm.r)
    enb[wname][layer] = { labels, k: labels.length, months: cm.months, eigenvalues: eig, entropy: enbEntropy(cm.r), bootstrap: bootstrapENB(cm.cols, cm.months), minTorsion: mt }
  }
}

// ---------------------------------------------------------------- 8. 危机段表（DIAG 第 8 节）
const BENCH = { SEC: MKT, TILT: MLEG, STY: MKTX }
function covers(s, ms) { return ms.every(t => s.has(t) && s.get(t) != null) }
const crisisTable = WINDOWS.map(w => {
  const ms = monthRange(w.first, w.last)
  if (ms.length !== w.months) fail(`${w.id} 月数`)
  const row = { ...w, modules: {} }
  for (const k of ['MKT', 'V22', 'M13', 'MF', 'BOND', 'GOLD', 'SEC', 'TILT', 'STY']) {
    const s = SERIES[k]
    if (!covers(s, ms)) { row.modules[k] = null; continue }
    const r = ms.map(t => s.get(t))
    const o = { cum: cum(r), mdd: maxDD(r) }
    if (BENCH[k]) {
      const bs = BENCH[k]
      if (!covers(bs, ms)) fail(`${k} 基准缺 ${w.id}`)
      let a = 1, bb = 1; const rel = []
      for (const t of ms) { a *= 1 + s.get(t); bb *= 1 + bs.get(t); rel.push(a / bb) }
      o.relCum = rel.at(-1) - 1; o.relMdd = maxDDNav(rel)
    }
    row.modules[k] = o
  }
  const neg = ['V22', 'MF', 'BOND', 'GOLD'].filter(k => row.modules[k])
  row.countNegative = { n: neg.filter(k => row.modules[k].cum < 0).length, of: neg.length }
  const eq = ['SEC', 'TILT', 'STY'].filter(k => row.modules[k])
  row.countLagBench = { n: eq.filter(k => row.modules[k].relCum < 0).length, of: eq.length }
  return row
})

// ---------------------------------------------------------------- 9. 敏感性：页面现行档位时间线
const V22page = buildV22(tiersPage).r
const diffMonths = monthRange('1973-01', addM(END, -1)).filter(m => tiersFrozen.get(m) !== tiersPage.get(m))
const EXp = { ...EX, V22: new Map([...V22page].map(([t, v]) => [t, v - RF.get(t)])) }
function maxRowDelta(A, B, label) {
  const i = A.labels.indexOf(label); let mx = 0, at = null
  A.labels.forEach((l, j) => { if (j === i) return; const d = Math.abs(A.r[i][j] - B.r[i][j]); if (d > mx) { mx = d; at = l } })
  return { maxAbs: mx, at }
}
const sens = {
  differingSignalMonths: diffMonths,
  full: maxRowDelta(corrFull, pairMatrix(EXp, () => true), 'V22'),
  since2000: maxRowDelta(corr2000, pairMatrix(EXp, t => t >= '2000-01'), 'V22'),
  crisis: maxRowDelta(corrCrisis, pairMatrix(EXp, t => CRISIS_MONTHS.has(t)), 'V22'),
  W1: maxRowDelta(cW1, commonMatrix(EXp, LABELS, ...W1), 'V22'),
  W2: maxRowDelta(cW2, commonMatrix(EXp, cW2.labels, ...W2), 'V22'),
}
sens.overallMaxAbs = Math.max(sens.full.maxAbs, sens.since2000.maxAbs, sens.crisis.maxAbs, sens.W1.maxAbs, sens.W2.maxAbs)

// ---------------------------------------------------------------- 10. 写出
const strip = m => ({ labels: m.labels, ...(m.window ? { window: m.window, months: m.months } : {}), r: m.r, ...(m.n ? { n: m.n } : {}) })
const out = {
  study: 'L-061 组合诊断 · 独立第二实现（Node.js）',
  spec: 'DIAG.md（c79df3ea）+ CLARIFY-1.md',
  attribution: '数据：AQR Capital Management, LLC.（TSMOM 因子）；Kenneth R. French Data Library；FRED；黄金现货见 gold_daily.csv',
  note: '只含汇总统计，不含任何 MF 月度序列或净值（AQR 条款）。描述，不是检验，也不是推荐。',
  inputSha256: SHA,
  coverage,
  reconciliation: { allPass: recFail.length === 0, failed: recFail, items: rec },
  crisisWindows: { matchesDiag: true, windows: CW, crisisMonths: CRISIS_MONTHS.size },
  corr: { full: strip(corrFull), since2000: strip(corr2000), crisis: strip(corrCrisis), W1: strip(cW1), W2: strip(cW2) },
  overlapCountsMatchDiag: overlapMismatch.length === 0,
  enb,
  crisisTable,
  sensitivityV22PageTimeline: sens,
}
writeFileSync(path.join(HERE, 'results.json'), JSON.stringify(out, null, 1) + '\n')

// 控制台摘要
const f4 = x => (x == null ? '  —  ' : x.toFixed(4))
console.log('核对：', recFail.length ? `未通过 ${recFail.join(', ')}` : '全部通过')
for (const [k, v] of Object.entries(rec)) console.log(`  ${k.padEnd(24)} ${v.dCagr_pp != null ? `dCAGR ${(v.dCagr_pp / 100).toExponential(2)}` : `dCum ${(v.dCum_pp / 100).toExponential(2)}`} dMDD ${(v.dMdd_pp / 100).toExponential(2)} ${v.pass ? 'OK' : 'FAIL'}`)
console.log('全期相关：'); corrFull.r.forEach((r, i) => console.log(`  ${LABELS[i].padEnd(5)} ${r.map(f4).join(' ')}`))
for (const w of ['W1', 'W2']) for (const l of Object.keys(LAYERS[w])) { const e = enb[w][l]; console.log(`ENB ${w} ${l.padEnd(13)} ${e.entropy.toFixed(4)} [${e.bootstrap.ci.map(x => x.toFixed(4)).join(', ')}]  MT ${e.minTorsion.value.toFixed(4)} (lit ${e.minTorsion.literal_diag_formula_value.toFixed(4)}, it ${e.minTorsion.iterations}, off ${e.minTorsion.offDiagMax.toExponential(1)})`) }
console.log('V22 档位敏感性：', sens.overallMaxAbs.toFixed(4), diffMonths.join(','))
