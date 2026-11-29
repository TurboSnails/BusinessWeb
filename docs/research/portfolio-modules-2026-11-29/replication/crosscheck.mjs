#!/usr/bin/env node
// 第二实现 replication/results.json 与主实现 ../results.json 逐项比对（结果定稿后才运行）。
// 用法：node docs/research/portfolio-modules-2026-11-29/replication/crosscheck.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const mine = JSON.parse(readFileSync(path.join(HERE, 'results.json'), 'utf8'))
const prim = JSON.parse(readFileSync(path.join(HERE, '../results.json'), 'utf8'))

const groups = {}
const add = (g, key, a, b, tol) => {
  groups[g] ??= { n: 0, maxDiff: 0, at: null, tol, mismatches: [] }
  const G = groups[g]; G.n++
  if (typeof a === 'number' || typeof b === 'number') {
    const d = (a == null || b == null) ? Infinity : Math.abs(a - b)
    if (d > G.maxDiff) { G.maxDiff = d; G.at = key }
    if (!(d <= tol)) G.mismatches.push(`${key}: ${a} vs ${b}`)
  } else if (JSON.stringify(a) !== JSON.stringify(b)) G.mismatches.push(`${key}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`)
}
const L = mine.corr.full.labels
const TOL = 1e-9

// 覆盖
for (const k of Object.keys(prim.coverage)) { const [a, b, n] = prim.coverage[k]; const c = mine.coverage[k]; add('coverage', k, [c.first, c.last, c.n], [a, b, n]) }
// 危机段
prim.crisis_windows.forEach((w, i) => { const c = mine.crisisWindows.windows[i]; add('crisis_windows', w.id, [c.peak, c.first, c.trough, c.months], [w.peak, w.first, w.trough, w.months]) })
// 相关矩阵与月数
for (const [mk, pk] of [['full', 'full'], ['since2000', 'from_2000'], ['crisis', 'crisis_months']]) {
  const A = mine.corr[mk], B = prim.correlation[pk]
  for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
    add(`corr_${mk}`, `${L[i]}-${L[j]}`, A.r[i][j], B.matrix[i][j], TOL)
    add(`months_${mk}`, `${L[i]}-${L[j]}`, A.n[i][j], B.months[i][j], 0)
  }
}
for (const w of ['W1', 'W2']) {
  const A = mine.corr[w], B = prim.correlation[w]
  add(`corr_${w}`, 'labels', A.labels, B.labels); add(`corr_${w}`, 'months', A.months, B.months, 0)
  A.labels.forEach((li, i) => A.labels.forEach((lj, j) => add(`corr_${w}`, `${li}-${lj}`, A.r[i][j], B.matrix[i][j], TOL)))
}
// ENB
const LAY = { equityExcess: '股票腿超额', satellite: '卫星', combined: '合并' }
for (const w of ['W1', 'W2']) for (const [lk, pk] of Object.entries(LAY)) {
  const A = mine.enb[w][lk], B = prim.enb[w].layers[pk]
  add('enb_layers', `${w}/${lk}`, A.labels, B.modules)
  add('enb_eig', `${w}/${lk}`, A.entropy, B.enb_eig, TOL)
  add('enb_bootstrap_ci', `${w}/${lk} lo`, A.bootstrap.ci[0], B.ci95[0], TOL)
  add('enb_bootstrap_ci', `${w}/${lk} hi`, A.bootstrap.ci[1], B.ci95[1], TOL)
  add('enb_min_torsion', `${w}/${lk}`, A.minTorsion.value, B.enb_mt_equal_weight.value, 1e-6)
  add('enb_min_torsion_literal', `${w}/${lk}`, A.minTorsion.literal_diag_formula_value, B.enb_mt_equal_weight.literal_diag_formula_value, 1e-6)
  A.minTorsion.contributions.forEach((x, i) => add('enb_min_torsion_contrib', `${w}/${lk}[${i}]`, x, B.enb_mt_equal_weight.contrib[i], 1e-6))
  add('enb_min_torsion_iterations', `${w}/${lk}`, A.minTorsion.iterations, B.enb_mt_equal_weight.iterations, 0)
}
// 危机段表 + 利率冲击
const ptab = [...prim.crisis_table, ...prim.rate_shock_table]
for (const P of ptab) {
  const M = mine.crisisTable.find(r => r.id === P.id)
  add('crisis_meta', P.id, [M.first, M.last, M.months], [P.first, P.last, P.months])
  for (const k of Object.keys(P.modules)) {
    const a = M.modules[k], b = P.modules[k]
    if (a == null || b == null) { add('crisis_null_pattern', `${P.id}/${k}`, a == null, b == null); continue }
    add('crisis_null_pattern', `${P.id}/${k}`, false, false)
    add('crisis_cum', `${P.id}/${k}`, a.cum, b.cum, TOL)
    add('crisis_mdd', `${P.id}/${k}`, a.mdd, b.mdd, TOL)
    if ('rel_cum' in b || 'relCum' in a) { add('crisis_rel_cum', `${P.id}/${k}`, a.relCum, b.rel_cum, TOL); add('crisis_rel_mdd', `${P.id}/${k}`, a.relMdd, b.rel_mdd, TOL) }
  }
  add('crisis_counts', `${P.id} neg`, [M.countNegative.n, M.countNegative.of], P.neg_total)
  add('crisis_counts', `${P.id} lag`, [M.countLagBench.n, M.countLagBench.of], P.sleeves_lag)
}
// 核对 B：按顺序配对
const recMap = [
  ['V22', 'reports.B0', 'V22_B0'], ['MF', 'reports.satellite_itself', 'MF_satellite_itself'], ['MF', 'C1.cand', 'C1_V22+MF'], ['MF', 'E1_report.cand', 'E1_V22+MF'],
  ['SEC', 'main.S1', 'SEC_S1'], ['TILT', 'results.P2.main.S', 'TILT_P2_1934-1972'], ['TILT', 'results.P2.main.M', 'TILT_M_1934-1972'],
  ['TILT', 'results.P2.later["1973-2026"].S', 'TILT_P2_1973-2026'], ['TILT', 'results.P2.later["1973-2026"].M', 'TILT_M_1973-2026'],
]
const unmatched = []
for (const it of prim.reconciliation.B_reimplementation) {
  const m = recMap.find(([mod, tgt]) => it.module === mod && it.target.startsWith(tgt))
  let key = m?.[2]
  if (!key) {
    const t = it.target
    if (it.module === 'STY' && /confirm|锁箱|2023-11/.test(t + it.window)) key = 'STY_R2_lockbox_restart'
    else if (it.module === 'STY') key = 'STY_R2_1991-2023'
    else if (it.module === 'BOND') key = 'BOND_6040'
    else if (it.module === 'GOLD' && /T2/.test(t)) key = 'GOLD_fixedAvg_T2'
    else if (it.module === 'GOLD') key = 'GOLD_fixedAvg_T1'
  }
  const R = mine.reconciliation.items[key]
  if (!R) { unmatched.push(`${it.module} ${it.target}`); continue }
  const g = R.got
  const a = [g.cagr ?? g.cum, g.mdd]
  add('reconciliation_B_values', `${key}`, a[0], it.mine[0], TOL); add('reconciliation_B_values', `${key} mdd`, a[1], it.mine[1], TOL)
  add('reconciliation_B_pass', key, R.pass, it.pass)
}
// 敏感性
add('v22_sensitivity', 'diff months', mine.sensitivityV22PageTimeline.differingSignalMonths, prim.v22_tier_sensitivity.tiers_diff_months)
add('v22_sensitivity', 'full maxAbs', mine.sensitivityV22PageTimeline.full.maxAbs, prim.v22_tier_sensitivity.max_abs_corr_change_V22_row_full, TOL)

const summary = Object.fromEntries(Object.entries(groups).map(([g, v]) => [g, { compared: v.n, maxAbsDiff: v.maxDiff, at: v.at, tol: v.tol ?? 'exact', mismatches: v.mismatches }]))
writeFileSync(path.join(HERE, 'crosscheck.json'), JSON.stringify({ unmatchedPrimaryReconItems: unmatched, groups: summary }, null, 1) + '\n')
for (const [g, v] of Object.entries(summary)) console.log(`${g.padEnd(30)} n=${String(v.compared).padStart(4)} max=${v.maxAbsDiff.toExponential(2)} ${v.at ?? ''} ${v.mismatches.length ? 'MISMATCH ' + v.mismatches.slice(0, 5).join(' | ') : 'ok'}`)
if (unmatched.length) console.log('未配对的主实现核对项：', unmatched)
