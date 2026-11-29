// Cross-check: replication/results.json (mine) vs ../results.json (primary run.py). Run after both are final.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = dirname(fileURLToPath(import.meta.url));
const A = JSON.parse(readFileSync(join(HERE, 'results.json'), 'utf8'));
const B = JSON.parse(readFileSync(join(HERE, '..', 'results.json'), 'utf8'));
const S = B.strategies, G = B.gates, R = B.reports;
const rows = [];
const add = (label, mine, prim, kind = 'pp') => rows.push({ label, mine, prim, kind });

for (const [k, pk] of [['BH', 'BH'], ['M13', 'M13'], ['v22', 'V22']]) {
  const c = A.controls[k];
  add(`${k} CAGR`, c.cagr, S[pk].full.cagr); add(`${k} MDD`, c.mdd, S[pk].full.mdd, 'dd');
  add(`${k} Sharpe`, c.sharpe, S[pk].full.sharpe, 'x');
  add(`${k} CAGR no cost`, c.noCost.cagr, S[pk].noCost.cagr); add(`${k} CAGR spread 3%`, c.stress030.cagr, S[pk].stress.cagr);
  add(`${k} CAGR 1973-99`, c.sub.first.cagr, S[pk].h1.cagr); add(`${k} CAGR 2000-26`, c.sub.second.cagr, S[pk].h2.cagr); add(`${k} CAGR 1991-`, c.sub.from1991.cagr, S[pk].s1991.cagr);
  add(`${k} MDD 1973-99`, c.sub.first.mdd, S[pk].h1.mdd, 'dd'); add(`${k} MDD 2000-26`, c.sub.second.mdd, S[pk].h2.mdd, 'dd');
}
add('BH daily CAGR (1973)', A.controls.daily.from1973.BH.cagr, S.BH.daily.cagr); add('BH daily MDD (1973)', A.controls.daily.from1973.BH.mdd, S.BH.daily.mdd, 'dd');
add('M13 daily CAGR (1973)', A.controls.daily.from1973.M13.cagr, S.M13.daily.cagr); add('M13 daily MDD (1973)', A.controls.daily.from1973.M13.mdd, S.M13.daily.mdd, 'dd');
add('BH daily CAGR (2000-08)', A.controls.daily.from2000.BH.cagr, S.BH.daily2000.cagr); add('BH daily MDD (2000-08)', A.controls.daily.from2000.BH.mdd, S.BH.daily2000.mdd, 'dd');
add('M13 daily CAGR (2000-08)', A.controls.daily.from2000.M13.cagr, S.M13.daily2000.cagr); add('M13 daily MDD (2000-08)', A.controls.daily.from2000.M13.mdd, S.M13.daily2000.mdd, 'dd');
add('C1 daily CAGR (2000-08)', A.controls.daily.from2000.C1.cagr, S.C1.daily2000.cagr); add('C1 daily MDD (2000-08)', A.controls.daily.from2000.C1.mdd, S.C1.daily2000.mdd, 'dd');

for (const k of ['C1', 'C2', 'VO']) {
  const m = A[k], s = S[k], g = k === 'VO' ? B.voReadings : G[k];
  add(`${k} CAGR`, m.cagr, s.full.cagr); add(`${k} MDD`, m.mdd, s.full.mdd, 'dd'); add(`${k} Sharpe`, m.sharpe, s.full.sharpe, 'x');
  add(`${k} CAGR no cost`, m.noCost.cagr, s.noCost.cagr); add(`${k} CAGR spread 3%`, m.stress030.cagr, s.stress.cagr);
  add(`${k} MDD spread 3%`, m.stress030.mdd, s.stress.mdd, 'dd');
  add(`${k} CAGR 1973-99`, m.sub.first.cagr, s.h1.cagr); add(`${k} CAGR 2000-26`, m.sub.second.cagr, s.h2.cagr); add(`${k} CAGR 1991-`, m.sub.from1991.cagr, s.s1991.cagr);
  add(`${k} MDD 1973-99`, m.sub.first.mdd, s.h1.mdd, 'dd'); add(`${k} MDD 2000-26`, m.sub.second.mdd, s.h2.mdd, 'dd');
  add(`${k} G2 ΔCAGR`, m.dCAGR, g.G2.delta); add(`${k} G2 ΔCAGR spread 3%`, m.dCAGR_spread030, g.G2.deltaStress);
  add(`${k} G4 Δ 1973-99`, m.dSub.first, g.G4.h1); add(`${k} G4 Δ 2000-26`, m.dSub.second, g.G4.h2);
  add(`${k} G5 Δ late`, m.dLate, g.G5.deltaLate);
  add(`${k} G6 p raw`, m.placebo.p, g.G6.p, 'p'); add(`${k} G6 null median`, m.placebo.median, g.G6.nullMedian);
  if (k !== 'VO') add(`${k} G6 p Holm`, m.placebo.holm, g.G6.holm, 'p');
  add(`${k} G7 Δ without top1`, m.concentration.dWithoutTop1, g.G7.top.deltaWithout); add(`${k} G7 top1 contribution`, m.concentration.top1.contribution, g.G7.top.contribution);
  add(`${k} Δ without top2`, m.concentration.dWithoutTop2, g.G7.deltaWithoutTop2);
  add(`${k} G8 windows`, m.nWindows, g.G8.windows, 'n'); add(`${k} K̄`, m.Kbar.K, g.G10.K, 'x');
  add(`${k} G10 K̄ CAGR`, m.Kbar.cagr, g.G10.kCagr); add(`${k} G10 K̄ MDD`, m.Kbar.mdd, g.G10.kMdd, 'dd');
  add(`${k} V1 Δ 1991-`, m.v1dCAGR_from1991, g.V1.delta1991 ?? g.V1.delta1991);
  const dly = k === 'C2' ? s.daily2000 : s.daily;
  add(`${k} daily CAGR`, m.dailyRuns.c.cagr, dly.cagr); add(`${k} daily MDD`, m.dailyRuns.c.mdd, dly.mdd, 'dd');
}
// report items
const E = A.reportOnly;
for (const [mk, pk] of [['E1_Gonly', 'G'], ['E3_JI', 'JI'], ['E5_GD', 'GD'], ['E8_detrended', 'DT'], ['E11_th080', 'J80'], ['E11_th095', 'J95'], ['E4_hold3', 'E4_3m'], ['E4_hold12', 'E4_12m']]) {
  add(`${pk} CAGR`, E[mk].cagr, R[pk].full.cagr); add(`${pk} MDD`, E[mk].mdd, R[pk].full.mdd, 'dd'); add(`${pk} Δ vs M13`, E[mk].dCAGR_vsM13, R[pk].deltaVsM13);
  if (R[pk].windows !== undefined) add(`${pk} windows`, E[mk].nWindows, R[pk].windows, 'n');
  if (R[pk].signalMonths !== undefined && E[mk].nSignalMonths !== undefined) add(`${pk} signal months`, E[mk].nSignalMonths, R[pk].signalMonths, 'n');
}
add('E6 CAGR', E.E6_BHbase.cagr, R.E6.full.cagr); add('E6 MDD', E.E6_BHbase.mdd, R.E6.full.mdd, 'dd'); add('E6 Δ vs BH', E.E6_BHbase.dCAGR_vsBase, R.E6.deltaVsBH);
add('E10 CAGR', E.E10_v22base.cagr, R.E10.full.cagr); add('E10 MDD', E.E10_v22base.mdd, R.E10.full.mdd, 'dd'); add('E10 Δ vs v2.2', E.E10_v22base.dCAGR_vsBase, R.E10.deltaVsV22);

// E9 events
const ev = A.E9.events, pev = R.E9_events;
add('E9 event count', ev.length, pev.length, 'n');
let evMax = { pp: 0 }, evMismatch = [];
for (let i = 0; i < Math.min(ev.length, pev.length); i++) {
  const a = ev[i], b = pev[i];
  if (a.bottom !== b.trough || a.peak !== b.peak) evMismatch.push(`${i}: dates ${a.bottom}/${b.trough}`);
  const pairs = [[a.decline, b.depth], [a.PG, b.pG], [a.PRV, b.pRV], [a.PIV, b.pIV],
    [a.monthly3?.spx, b.spx3m], [a.monthly3?.silver, b.silver3m], [a.monthly6?.spx, b.spx6m], [a.monthly6?.silver, b.silver6m],
    [a.daily63?.spx, b.spx3mD], [a.daily63?.silver, b.silver3mD], [a.daily126?.spx, b.spx6mD], [a.daily126?.silver, b.silver6mD]];
  for (const [x, y] of pairs) {
    if ((x ?? null) === null && (y ?? null) === null) continue;
    if ((x ?? null) === null || (y ?? null) === null) { evMismatch.push(`${a.bottom}: one side null (${x} vs ${y})`); continue; }
    evMax.pp = Math.max(evMax.pp, Math.abs(x - y));
  }
  if ((a.signalFired_mT_minus3_to_plus1 ?? false) !== b.jNear) evMismatch.push(`${a.bottom}: jNear ${a.signalFired_mT_minus3_to_plus1} vs ${b.jNear}`);
  if (a.firstJ_rel_months !== b.firstJ) evMismatch.push(`${a.bottom}: firstJ ${a.firstJ_rel_months} vs ${b.firstJ}`);
}
const ww = A.E9.C1windowsSilverVsSpx; let wwMax = 0;
ww.forEach((w, i) => { wwMax = Math.max(wwMax, Math.abs(w.silverMinusSpx - R.E9_windows[i].silverMinusSpx), Math.abs(w.spx - R.E9_windows[i].spx), Math.abs(w.silver - R.E9_windows[i].silver)); });

// gates
const gateRows = [];
for (const k of ['C1', 'C2']) {
  const mg = A[k].gates, pg = G[k];
  for (const gk of ['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8', 'G10']) gateRows.push([k, gk, mg[gk], pg[gk].pass]);
  gateRows.push([k, 'V1 (veto triggered)', mg.V1_veto, pg.V1.triggered]);
  if (k === 'C1') gateRows.push([k, 'G9', mg.G9, pg.G9.pass]); else gateRows.push([k, "G9'", mg.G9prime, pg.G9p.pass]);
  gateRows.push([k, 'grade', A[k].grade, B.verdict[k].label]);
}
const vg = A.VO.gates, pv = B.voReadings;
for (const gk of ['G1', 'G2', 'G3', 'G4', 'G5', 'G7', 'G8', 'G10']) gateRows.push(['VO', gk, vg[gk], pv[gk].pass]);
gateRows.push(['VO', 'V1-type triggered', vg.V1_veto, pv.V1.triggered]);

const fmt = (r) => {
  const d = r.mine - r.prim;
  if (r.kind === 'n') return `| ${r.label} | ${r.mine} | ${r.prim} | ${d} |`;
  if (r.kind === 'p' || r.kind === 'x') return `| ${r.label} | ${r.mine.toFixed(6)} | ${r.prim.toFixed(6)} | ${d.toExponential(2)} |`;
  return `| ${r.label} | ${(r.mine * 100).toFixed(4)}% | ${(r.prim * 100).toFixed(4)}% | ${(d * 100).toExponential(2)} pp |`;
};
console.log('| 量 | 第二实现 | 主实现 | 差 |\n|---|---:|---:|---:|');
for (const r of rows) console.log(fmt(r));
const maxAbs = rows.reduce((a, r) => (Math.abs(r.mine - r.prim) > Math.abs(a.mine - a.prim) ? r : a));
const flagged = rows.filter((r) => Math.abs(r.mine - r.prim) > 1e-9);
console.log('\nflagged (>1e-9):', flagged.map((r) => `${r.label}: ${r.mine} vs ${r.prim}`).join('\n  '));
console.log('largest abs diff overall:', maxAbs.label, maxAbs.mine - maxAbs.prim);
console.log('E9 max abs numeric diff:', evMax.pp, 'mismatches:', evMismatch);
console.log('E9 window table max abs diff:', wwMax);
console.log('\n| 候选 | 门槛 | 第二实现 | 主实现 | 一致 |\n|---|---|---|---|---|');
for (const [k, g, a, b] of gateRows) console.log(`| ${k} | ${g} | ${a} | ${b} | ${a === b ? '是' : '**否**'} |`);
