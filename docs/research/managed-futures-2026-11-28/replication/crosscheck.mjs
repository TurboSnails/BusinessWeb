// Compare replication/results.json (this implementation) with ../results.json (main run.py).
// Run only after replication/results.json was produced. Prints a markdown table.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const mine = JSON.parse(readFileSync(join(HERE, 'results.json'), 'utf8'));
const main = JSON.parse(readFileSync(join(HERE, '../results.json'), 'utf8'));

const rows = [];
// kind: 'pct' (compare in percentage points), 't', 'p', 'num', 'str', 'bool'
function add(section, label, a, b, kind = 'pct') { rows.push({ section, label, a, b, kind }); }

function gateBlock(tag, m, x) {
  const S = `${tag} 判定`;
  add(S, `${tag} 年化`, m.full.cand.cagr, x.cand.cagr);
  add(S, `${tag} 最大回撤`, m.full.cand.mdd, x.cand.mdd);
  add(S, `${tag} 回撤峰→谷`, `${m.full.cand.mddPeak}→${m.full.cand.mddTrough}`, `${x.cand.mdd_peak}→${x.cand.mdd_trough}`, 'str');
  add(S, `${tag} 夏普`, m.full.cand.sharpe, x.cand.sharpe, 'num');
  add(S, `${tag} 年化波动`, m.full.cand.vol, x.cand.vol);
  add(S, `基准年化`, m.full.base.cagr, x.base.cagr);
  add(S, `基准最大回撤`, m.full.base.mdd, x.base.mdd);
  add(S, `基准回撤峰→谷`, `${m.full.base.mddPeak}→${m.full.base.mddTrough}`, `${x.base.mdd_peak}→${x.base.mdd_trough}`, 'str');
  add(S, `基准夏普`, m.full.base.sharpe, x.base.sharpe, 'num');
  add(S, `大盘 H 年化`, m.full.H.cagr, x.H.cagr);
  add(S, `大盘 H 最大回撤`, m.full.H.mdd, x.H.mdd);
  add(S, `大盘 H 回撤峰→谷`, `${m.full.H.mddPeak}→${m.full.H.mddTrough}`, `${x.H.mdd_peak}→${x.H.mdd_trough}`, 'str');
  add(S, `大盘 H 夏普`, m.full.H.sharpe, x.H.sharpe, 'num');
  add(S, `G2 ΔCAGR`, m.G2.deltaCagr, x.dcagr);
  add(S, `G2 NW t`, m.G2.t, x.nw.t, 't');
  add(S, `G2 单侧 p`, m.G2.p, x.nw.p, 'p');
  add(S, `G2 回撤差（候选 − 基准）`, m.G2.mddDiff, x.cand.mdd - x.base.mdd);
  for (const [k, xk] of [['1987-2009', 'half1'], ['2010-2026', 'half2']]) {
    add(S, `子期 ${k} ΔCAGR`, m.subperiods[k].deltaCagr, x.halves[xk].dcagr);
    add(S, `子期 ${k} 回撤差`, m.subperiods[k].mddDiff, x.halves[xk].dmdd);
    add(S, `子期 ${k} 候选年化`, m.subperiods[k].cand.cagr, x.halves[xk].cand.cagr);
    add(S, `子期 ${k} 候选回撤`, m.subperiods[k].cand.mdd, x.halves[xk].cand.mdd);
    add(S, `子期 ${k} 候选对大盘（年化更高且回撤更浅）`, m.subperiods[k].beatsMarketBothWays.cand, x.halves[xk].vs_market, 'bool');
  }
  add(S, `G4 费率 3% 年化`, m.G4.cand3.cagr, x.stress.cand.cagr);
  add(S, `G4 费率 3% 回撤`, m.G4.cand3.mdd, x.stress.cand.mdd);
  add(S, `G4 费率 3% ΔCAGR`, m.G4.deltaCagr, x.stress.dcagr);
  add(S, `D1 晚一个月 候选年化`, m.D1.candLate.cagr, x.late.cand.cagr);
  add(S, `D1 晚一个月 基准年化`, m.D1.baseLate.cagr, x.late.base.cagr);
  add(S, `D1 晚一个月 ΔCAGR`, m.D1.deltaCagr, x.late.dcagr);
  add(S, `D1 晚一个月 候选回撤`, m.D1.candLate.mdd, x.late.cand.mdd);
  add(S, `D2 代理 候选年化`, m.D2.cand.cagr, x.veto.cand.cagr);
  add(S, `D2 代理 基准年化`, m.D2.base.cagr, x.veto.base.cagr);
  add(S, `D2 代理 ΔCAGR`, m.D2.deltaCagr, x.veto.dcagr);
  add(S, `D2 代理 候选回撤`, m.D2.cand.mdd, x.veto.cand.mdd);
  add(S, `D2 代理 基准回撤`, m.D2.base.mdd, x.veto.base.mdd);
  add(S, `D2 代理 回撤差`, m.D2.mddDiff, x.veto.dmdd);
  add(S, `D3 去掉两年后 ΔCAGR`, m.D3.deltaCagr, x.concentration.dcagr_without_top2);
  add(S, `D3 增量最大的两年`, m.D3.top2Years.map((y) => y.year).join('、'), x.concentration.top2_years.map((y) => y.year).join('、'), 'str');
  for (const g of ['G1', 'G2', 'G3', 'G4']) add(S, `门槛 ${g}`, m[g].pass, x[g], 'bool');
  for (const d of ['D1', 'D2', 'D3']) add(S, `降级 ${d} 触发`, m[d].triggered, x[d], 'bool');
  add(S, `G2 容差 0 成立`, m.zeroTolerance.G2zero, x.G2_mdd_tol0, 'bool');
  add(S, `等级`, m.grade, x.tier, 'str');
  add(S, `等级（G2 容差 0，报告）`, m.zeroTolerance.gradeZeroToleranceG2, x.tier_if_mdd_tol0_report, 'str');
}
gateBlock('C1', mine.C1, main.C1);
gateBlock('C2', mine.reportOnly.C2, main.C2_report);
gateBlock('E1', mine.reportOnly.E1, main.E1_report);

const R = mine.reportOnly, X = main.reports;
let S = '报告项：对照';
add(S, 'E+ 年化', R.comparisons.full.Eplus.cagr, X.E_plus.cagr);
add(S, 'E+ 回撤', R.comparisons.full.Eplus.mdd, X.E_plus.mdd);
add(S, 'C1 − E+', R.comparisons.full.C1minusEplus, X.E_plus.c1_minus);
add(S, 'M_σ 的 c', R.comparisons.McSigma_c, X.M_sigma.c, 'num');
add(S, 'M_σ 年化', R.comparisons.full.Msigma.cagr, X.M_sigma.cagr);
add(S, 'M_σ 回撤', R.comparisons.full.Msigma.mdd, X.M_sigma.mdd);
add(S, 'C1 − M_σ', R.comparisons.full.C1minusMsigma, X.M_sigma.c1_minus);
add(S, 'C1 − M_σ 1987–2009', R.comparisons['1987-2009'].C1minusMsigma, X.M_sigma.halves_c1_minus.half1);
add(S, 'C1 − M_σ 2010–2026', R.comparisons['2010-2026'].C1minusMsigma, X.M_sigma.halves_c1_minus.half2);
S = '报告项：危机';
add(S, '损失比 L（7 段）', R.crisisC1.L7, X.crisis.L7, 'num');
add(S, '逐段胜出（7 段）', R.crisisC1.wins7, X.crisis.wins7, 'num');
add(S, '损失比 L（≥20% 5 段）', R.crisisC1.L5, X.crisis.L5_ge20, 'num');
add(S, '逐段胜出（5 段）', R.crisisC1.wins5, X.crisis.wins5_ge20, 'num');
add(S, '去一段 L 最小', R.crisisC1.leaveOneOutL.min, X.crisis.L7_leave_one_out_range[0], 'num');
add(S, '去一段 L 最大', R.crisisC1.leaveOneOutL.max, X.crisis.L7_leave_one_out_range[1], 'num');
R.crisisC1.episodes.forEach((e, i) => add(S, `谷后 6 个月差 ${e.peak}`, e.post6Diff, X.crisis.episodes[i].post6_diff));
S = '报告项：敏感性（ΔCAGR）';
const sensMap = [['borrowSpread3pct', 'borrow_rf_plus_3'], ['turnoverCost10bp', 'cost_0.1pct'], ['satellite10pct', 'sat_10pct'], ['satellite20pct', 'sat_20pct'], ['hop2and20', 'hop_2_20'], ['noVolScaling', 'unscaled_k1'], ['subfactor_TSMOM^CM', 'subfactor_CM'], ['subfactor_TSMOM^EQ', 'subfactor_EQ'], ['subfactor_TSMOM^FI', 'subfactor_FI'], ['subfactor_TSMOM^FX', 'subfactor_FX']];
for (const [a, b] of sensMap) {
  add(S, `${b} ΔCAGR`, R.sensitivities[a].deltaCagr, X.sensitivity[b].dcagr);
  if (X.sensitivity[b].C1_mdd !== undefined) add(S, `${b} C1 回撤`, R.sensitivities[a].mddCand, X.sensitivity[b].C1_mdd);
}
S = '报告项：卫星本身与版本核对';
add(S, '卫星年化（费后 1.5%）', R.satelliteDescriptives.cagrNet15, X.satellite_itself.cagr);
add(S, '卫星波动', R.satelliteDescriptives.volNet15, X.satellite_itself.vol);
add(S, '卫星夏普', R.satelliteDescriptives.sharpeNet15, X.satellite_itself.sharpe, 'num');
add(S, 'k 最小', R.satelliteDescriptives.kMin, X.satellite_itself.k_min, 'num');
add(S, 'k 最大', R.satelliteDescriptives.kMax, X.satellite_itself.k_max, 'num');
add(S, '卫星与大盘相关', R.satelliteDescriptives.corrWithMarketExcess, X.satellite_itself.corr_with_market, 'num');
add(S, '版本核对 相关（TSMOM）', R.versionCheck.TSMOM.corr, X.version_check.corr, 'num');
add(S, '版本核对 平均绝对差', R.versionCheck.TSMOM.meanAbsDiff, X.version_check.mean_abs_diff, 'num');
S = '报告项：ETF / 共同基金';
for (const t of Object.keys(R.etf)) {
  add(S, `${t} ΔCAGR`, R.etf[t].deltaCagr, X.etf.products[t].dcagr);
  add(S, `${t} C1 回撤`, R.etf[t].mddC1, X.etf.products[t].C1.mdd);
  add(S, `${t} 与 AQR 卫星相关`, R.etf[t].corrWithAqrSatellite, X.etf.products[t].corr_with_aqr_satellite, 'num');
}
for (const t of Object.keys(R.etfCommonWindow2011_02)) add(S, `共同窗口 ${t} ΔCAGR`, R.etfCommonWindow2011_02[t].deltaCagr, X.etf.common_2011_02[t].dcagr);

function fmt(v, kind) {
  if (typeof v === 'boolean') return v ? '是' : '否';
  if (typeof v === 'string') return v;
  if (v === undefined || v === null) return '—';
  if (kind === 'pct') return (v * 100).toFixed(4) + '%';
  if (kind === 'p') return v.toExponential(6);
  return v.toFixed(6);
}
let maxAbs = { pct: 0, t: 0 };
const flagged = [];
console.log('| 部分 | 量 | 第二实现 | 主实现 | 差 | 一致 |');
console.log('|---|---|---:|---:|---:|:-:|');
for (const r of rows) {
  let diff = '', ok;
  if (['str', 'bool'].includes(r.kind) || typeof r.a !== 'number') { ok = r.a === r.b; diff = ok ? '' : '不同'; }
  else {
    const d = r.a - r.b;
    if (r.kind === 'pct') { diff = (d * 100).toExponential(2) + ' pp'; ok = Math.abs(d * 100) <= 0.05; maxAbs.pct = Math.max(maxAbs.pct, Math.abs(d)); }
    else if (r.kind === 't') { diff = d.toExponential(2); ok = Math.abs(d) <= 0.1; maxAbs.t = Math.max(maxAbs.t, Math.abs(d)); }
    else if (r.kind === 'p') { diff = d.toExponential(2); ok = Math.abs(d) <= 1e-6 || Math.abs(d / r.b) < 1e-6; }
    else { diff = d.toExponential(2); ok = Math.abs(d) <= 1e-6; }
    r.absd = Math.abs(d);
  }
  if (!ok) flagged.push(r);
  console.log(`| ${r.section} | ${r.label} | ${fmt(r.a, r.kind)} | ${fmt(r.b, r.kind)} | ${diff} | ${ok ? '✓' : '✗'} |`);
}
const gateRows = rows.filter((r) => r.section.endsWith('判定') && (r.kind !== 'str' && r.kind !== 'bool'));
const maxGate = gateRows.reduce((m, r) => (r.absd > m.absd ? r : m), { absd: -1 });
console.log(`\nrows=${rows.length} flagged=${flagged.length} maxAbsDiff(pct, as fraction)=${maxAbs.pct.toExponential(3)} maxAbsDiff(t)=${maxAbs.t.toExponential(3)} largestGateRow=${maxGate.section}/${maxGate.label} ${maxGate.absd?.toExponential(3)}`);
for (const r of flagged) console.log('FLAG', r.section, r.label, r.a, r.b);
