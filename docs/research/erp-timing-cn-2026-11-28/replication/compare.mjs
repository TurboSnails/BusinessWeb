// L-057 两实现逐字段比对。主实现 results.json（schema：../results.schema.json）↔ 第二实现 replication/results.json。
// 做法：把第二实现的结果按 schema 映射成与主实现同形的对象（view），再遍历主实现的每个叶子比对。
//   - 数值：确定性结果 |a − b| ≤ 1e-9；字符串、布尔、整数：完全相等；数组逐元素。
//   - 主实现有、映射里没有的叶子列为「未映射」（这也算差异，不会被静默跳过）。
//   - 随机类：主实现 results.json 不含模拟结果；第二实现的模拟与 diag-results.json 的蒙特卡洛比对在 results.json.mc_comparison_vs_diag，这里汇总。
// 人为改值检查（--selftest，默认开启）：对主实现每个可比叶子逐个改值（数值 +2e-9·max(1,|x|)、字符串加后缀、布尔取反），确认每一处都被报出；另删一个字段确认报「缺失」。
// 用法：node docs/research/erp-timing-cn-2026-11-28/replication/compare.mjs  → 输出 replication/compare-results.json，并打印摘要。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MAIN = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'results.json'), 'utf8'));
const SCHEMA = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'results.schema.json'), 'utf8'));
const MINE = JSON.parse(fs.readFileSync(path.join(HERE, 'results.json'), 'utf8'));
const TOL = 1e-9;

// 只报告、不比对的元数据叶子（说明文字、提交号、口径清单）
const SKIP = [/^study$/, /^prereg_commit$/, /^ledger_commit$/, /^conventions/, /^E3\.note$/, /^clarify_alternatives\.keep_2018_06_18_row_note$/];

// ---------------------------------------------------------------- 映射：第二实现 → 主实现形状
const stats = (m) => m && { sigma: m.sigma, mdd: m.mdd, sharpe: m.sharpe, ann_return: m.ann_return, mdd_peak: m.mdd_peak, mdd_trough: m.mdd_trough };
const evaluation = (x) => x && {
  window: [x.from, x.to], days: x.days, wbar: x.w_bar, jensen: x.jensen_daily, C: stats(x.C), Bc: stats(x.Bc), B0: stats(x.B0), sigma_ratio: x.sigma_ratio, mdd_diff_pp: x.mdd_diff_pp,
};
const segKey = (s) => `${s.peak}~${s.trough}`;
function buildView(M) {
  const ds = M.drawdown_segments, dg = M.downgrades, g = M.gates;
  const dgList = [];
  if (dg.V1.triggered) dgList.push('V1'); if (dg.V2prime.triggered) dgList.push('V2prime'); if (dg.V3.triggered) dgList.push('V3'); if (dg.single_event.triggered) dgList.push('single_event');
  const inputs = {};
  for (const [k, v] of Object.entries(M.inputs)) { const b = path.basename(k); inputs[b === 'counts.json' ? 'counts.json(lowvol)' : b] = v; }
  const c1d = M.C1_decisions_affecting_main;
  return {
    inputs,
    verdict: M.verdict.conclusion,
    gates: Object.fromEntries(['G1', 'G2', 'G3', 'G4', 'G5', 'G6'].map((k) => [k, g[k].pass])),
    downgrades: dgList, // 主实现是中文描述字符串数组，按前缀归一化后比较（见 normalizeMain）
    C1: {
      main: evaluation(M.main_window.C1), H1: evaluation(M.halves.H1), H2: evaluation(M.halves.H2),
      decision_months_main: c1d.decision_months, tier_months_main: c1d.tier_months, switches_main: c1d.switches, expensive_entries_main: c1d.expensive_entries,
    },
    G5: { K: g.G5.K, k_first: g.G5.k_first, k_last: g.G5.k_last, p: g.G5.p, ratio_min: g.G5.ratio_min, ratio_median: g.G5.ratio_median, ratio_max: g.G5.ratio_max },
    G6: {
      episodes: ds.segments.map((s, i) => ({ peak: s.peak, trough: s.trough, C: s.C1, Bc: s.Bc, B0: ds.segments_B0[i].B0, delta: s.delta })),
      L: ds.L,
      leave_one_out: Object.fromEntries(ds.leave_one_out.map((x) => [x.dropped.replace('..', '~'), x.L])),
      L_2015_merged: ds.merged_2015_as_one_segment.L,
      merged_2015: { C: ds.merged_2015_as_one_segment.merged.C1, Bc: ds.merged_2015_as_one_segment.merged.Bc },
      top_episode: dg.single_event.max_delta_segment.replace('..', '~'),
      top_share: dg.single_event.max_share,
      L_without_top: dg.single_event.L_without_max,
      truncated_2021: { C: ds.open_2021_02_10_to_2023_10_31.C1, Bc: ds.open_2021_02_10_to_2023_10_31.Bc },
    },
    mdd_attribution: {
      C_peak: M.main_window.mdd_attribution.C1.peak, C_trough: M.main_window.mdd_attribution.C1.trough,
      Bc_peak: M.main_window.mdd_attribution.Bc.peak, Bc_trough: M.main_window.mdd_attribution.Bc.trough,
      C_in_truncated_2021: M.main_window.mdd_attribution.C1.in_2021_02_10_open_drawdown, Bc_in_truncated_2021: M.main_window.mdd_attribution.Bc.in_2021_02_10_open_drawdown,
    },
    vetoes: {
      V1: evaluation(M.vetoes.V1.primary), V2prime: evaluation(M.vetoes.V2prime.primary),
      V3: Object.fromEntries(Object.entries(M.vetoes.V3).map(([k, v]) => [k, evaluation(v)])),
      V3_count_over_1: dg.V3.windows_ratio_gt_1,
    },
    E1: { ...evaluation(M.explore.E1), rule_7_4_triggered: M.verdict.E1_no_increment_statement_required },
    E2prime: evaluation(M.explore.E2prime),
    E3: { reduced_months_in_main_decisions: c1d.E3_reduced_months, decision_months: c1d.decision_months },
    E4: { ...evaluation(M.explore.E4), overlap_with_C1: { months: M.explore.E4.overlap_with_C1.months, e4_reduced: M.explore.E4.overlap_with_C1.e4_reduced, c1_50: M.explore.E4.overlap_with_C1.c1_50, both: M.explore.E4.overlap_with_C1.both } },
    E5: evaluation(M.explore.E5), E6: evaluation(M.explore.E6),
    E7: { k: M.E7_Bc_star.k, sigma: M.E7_Bc_star.sigma, mdd: M.E7_Bc_star.mdd, sharpe: M.E7_Bc_star.sharpe, ann_return: M.E7_Bc_star.ann_return },
    sensitivity: { cash_shibor3m: evaluation(M.explore.cash_shibor_3m), 'cost_0.3pct': evaluation(M.explore.cost_0_3pct) },
    holdout_2023_11_2026_11: evaluation(M.post_2023_11),
    clarify_alternatives: M.clarify_alternatives,
  };
}
// 主实现的降级字符串数组 → 规范键
const normalizeDowngrades = (arr) => arr.map((s) => (s.startsWith('V1') ? 'V1' : s.startsWith('V2') ? 'V2prime' : s.startsWith('V3') ? 'V3' : s.startsWith('单一事件') ? 'single_event' : `?${s}`)).sort();

// ---------------------------------------------------------------- 比对
// 路径用键数组表示（键里可能含「.」，如 "cost_0.3pct"、"0.5"、"lg_pe_csi300.json"）；显示时用 JSON 数组串
const P = (keys) => JSON.stringify(keys);
function leaves(obj, keys = [], out = []) {
  if (obj !== null && typeof obj === 'object' && !Array.isArray(obj)) { for (const [k, v] of Object.entries(obj)) leaves(v, [...keys, k], out); }
  else if (Array.isArray(obj) && obj.some((x) => x !== null && typeof x === 'object')) obj.forEach((v, i) => leaves(v, [...keys, i], out));
  else out.push([keys, obj]);
  return out;
}
function get(obj, keys) { let o = obj; for (const k of keys) { if (o == null) return undefined; o = o[k]; } return o; }
function compare(main, view) {
  const diffs = []; let compared = 0, skipped = 0;
  for (const [ks, a] of leaves(main)) {
    const p = ks.join('.');
    if (SKIP.some((re) => re.test(p))) { skipped++; continue; }
    let b = get(view, ks); let av = a;
    if (p === 'downgrades') { av = normalizeDowngrades(a); b = b ? [...b].sort() : b; }
    compared++;
    if (b === undefined) { diffs.push({ path: P(ks), kind: 'unmapped_or_missing', main: av }); continue; }
    const eq = (x, y) => (typeof x === 'number' && typeof y === 'number' ? (Number.isInteger(x) && Number.isInteger(y) && Math.abs(x) > 1 ? x === y : Math.abs(x - y) <= TOL) : x === y);
    let ok;
    if (Array.isArray(av)) ok = Array.isArray(b) && av.length === b.length && av.every((x, i) => eq(x, b[i]));
    else ok = eq(av, b);
    if (!ok) diffs.push({ path: P(ks), kind: typeof av === 'number' ? 'numeric' : 'value', main: av, second: b, abs_diff: typeof av === 'number' && typeof b === 'number' ? Math.abs(av - b) : undefined });
  }
  // 反向：view 里有、主实现没有的（只列出，不算差异）
  const mainPaths = new Set(leaves(main).map(([k]) => P(k)));
  const extra = leaves(view).map(([k]) => P(k)).filter((p) => !mainPaths.has(p));
  return { compared, skipped, diffs, view_only_paths: extra };
}

// schema 覆盖检查：schema 顶层 properties 中的每个键都应在主实现 results.json 里出现并被比对或明确跳过
const schemaKeys = Object.keys(SCHEMA.properties);
const missingInMain = schemaKeys.filter((k) => !(k in MAIN));

const view = buildView(MINE);
const result = compare(MAIN, view);

// ---------------------------------------------------------------- 人为改值检查
function selftest() {
  const all = leaves(MAIN).filter(([k]) => !SKIP.some((re) => re.test(k.join('.'))) && k.join('.') !== 'downgrades');
  const base = compare(MAIN, view); const baseSet = new Set(base.diffs.map((d) => d.path));
  let tested = 0, caught = 0; const missed = [];
  // 对每个可比叶子改值；无论基线是否已不同都测（基线已不同的叶子，改值后仍须报出）
  for (const [parts, v] of all) {
    const p = P(parts);
    const m = structuredClone(MAIN); let o = m; for (const k of parts.slice(0, -1)) o = o[k]; const last = parts.at(-1);
    if (typeof v === 'number') o[last] = Number.isInteger(v) && Math.abs(v) > 1 ? v + 1 : v + 2e-9 * Math.max(1, Math.abs(v));
    else if (typeof v === 'string') o[last] = v + 'x';
    else if (typeof v === 'boolean') o[last] = !v;
    else if (Array.isArray(v)) { o[last] = [...v]; o[last][0] = typeof v[0] === 'string' ? v[0] + 'x' : v[0] + 1; }
    else continue;
    tested++;
    const r = compare(m, view);
    if (r.diffs.some((d) => d.path === p)) caught++; else missed.push(p);
  }
  // 降级数组：加一个条目
  const md = structuredClone(MAIN); md.downgrades = [...md.downgrades, 'V3：≥ 3 个窗口'];
  const dgCaught = compare(md, view).diffs.some((d) => d.path === P(['downgrades']));
  // 删除第二实现的一个字段 → 报「缺失」
  const v2 = structuredClone(view); delete v2.C1.main.C.sharpe;
  const delCaught = compare(MAIN, v2).diffs.some((d) => d.path === P(['C1', 'main', 'C', 'sharpe']) && d.kind === 'unmapped_or_missing');
  // 第二实现侧改值（容差边界）：+1.5e-9 必须报出，+0.5e-9 不应报出
  const v3 = structuredClone(view); v3.C1.main.sigma_ratio += 1.5e-9; const edgeCaught = compare(MAIN, v3).diffs.some((d) => d.path === P(['C1', 'main', 'sigma_ratio']));
  const v4 = structuredClone(view); v4.C1.main.sigma_ratio += 0.5e-9; const edgeQuiet = !compare(MAIN, v4).diffs.some((d) => d.path === P(['C1', 'main', 'sigma_ratio']));
  // 降级数组改值也测：去掉一个条目
  const md2 = structuredClone(MAIN); md2.downgrades = md2.downgrades.slice(1); const dgCaught2 = compare(md2, view).diffs.some((d) => d.path === P(['downgrades']));
  return { leaves_mutated: tested, caught, missed, downgrades_extra_entry_caught: dgCaught, downgrades_removed_entry_caught: dgCaught2, deleted_field_caught: delCaught, tolerance_edge_1_5e9_caught: edgeCaught, tolerance_edge_0_5e9_quiet: edgeQuiet,
    pass: caught === tested && dgCaught && dgCaught2 && delCaught && edgeCaught && edgeQuiet };
}
const st = selftest();

const mc = MINE.mc_comparison_vs_diag;
const out = {
  generated_at: new Date().toISOString(), tolerance_deterministic: TOL,
  schema_top_level_keys_missing_in_main: missingInMain,
  deterministic: { leaves_compared: result.compared, leaves_skipped_metadata: result.skipped, differences: result.diffs.length, diffs: result.diffs },
  view_only_paths_not_in_main: result.view_only_paths,
  stochastic: { note: '主实现 results.json 不含模拟结果；随机类只能与冻结前 diag-results.json 比对（蒙特卡洛容差 |p₁−p₂| ≤ 3·√(p̄(1−p̄)/N) + 1/N）', summary: mc?.summary, forward_c: mc?.forward_threshold?.c },
  selftest: st,
};
fs.writeFileSync(path.join(HERE, 'compare-results.json'), JSON.stringify(out, null, 1));
console.log(JSON.stringify({ compared: result.compared, skipped: result.skipped, differences: result.diffs.length, view_only: result.view_only_paths.length, selftest_pass: st.pass, selftest: { ...st, missed: st.missed.slice(0, 10) }, stochastic: out.stochastic.summary }, null, 1));
for (const d of result.diffs) console.log('DIFF', d.kind, d.path, JSON.stringify(d.main), '↔', JSON.stringify(d.second), d.abs_diff ?? '');
