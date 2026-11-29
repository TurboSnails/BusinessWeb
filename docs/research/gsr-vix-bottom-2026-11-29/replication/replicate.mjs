// L-060 independent second implementation (Node.js, no dependencies).
// Written only from PREREG.md v2 (frozen), REVIEW-1.md, CLARIFY-1.md, SCOPE.md and the frozen inputs.
// Usage: node docs/research/gsr-vix-bottom-2026-11-29/replication/replicate.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const STUDY = join(HERE, '..');
const ROOT = join(STUDY, '..', '..', '..');
const P_IN = join(STUDY, 'inputs.json');
const P_RO = join(ROOT, 'docs/research/return-objective-2026-11-28/inputs.json');
const SHA_IN = 'a674428f9b8d7764363ab5533cb02967300c37411b7c38fee0f07b89f801e215';
const SHA_RO = '1152386f16137b37d65287981d7bd900c365633d21f91727169af0a00e5c4a38';

const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
if (sha(P_IN) !== SHA_IN) throw new Error('inputs.json sha mismatch');
if (sha(P_RO) !== SHA_RO) throw new Error('return-objective inputs sha mismatch');
const IN = JSON.parse(readFileSync(P_IN, 'utf8'));
const RO = JSON.parse(readFileSync(P_RO, 'utf8'));

// ---------- month arithmetic (integer month ordinal) ----------
const mo = (s) => { const [y, m] = s.slice(0, 7).split('-').map(Number); return y * 12 + (m - 1); };
const ms = (o) => `${Math.floor(o / 12)}-${String((o % 12) + 1).padStart(2, '0')}`;
const START = mo('1973-03'), END = mo('2026-10');
const N = END - START + 1; // 644
if (N !== 644) throw new Error('N');

// ---------- monthly base data ----------
const rMap = new Map(RO.monthly.returns.map(([m, r, c]) => [mo(m), { r, c }]));
const tierMap = new Map(RO.monthly.timeline.map(([m, t]) => [mo(m), t]));
const avgPMap = new Map(RO.monthly.price.map(([m, p]) => [mo(m), p]));
const share = RO.equityShare;
const wbMap = new Map(IN.monthly.wb.map(([m, g, s]) => [mo(m), { g, s }]));

const months = Array.from({ length: N }, (_, k) => START + k);
const r = months.map((m) => rMap.get(m).r);
const c = months.map((m) => rMap.get(m).c);
const xSilver = months.map((m) => wbMap.get(m).s / wbMap.get(m - 1).s - 1 - 0.005 / 12);
const v22 = months.map((m) => share[tierMap.get(m - 2)]);
const m13 = v22.map((q) => Math.min(1.3, 1.3 * q));

// ---------- signals ----------
// percentile on a monthly series (array of {m, v}) with 120 window, min 60, ties counted (<=)
function percentiles(series) {
  const out = new Map();
  for (let i = 0; i < series.length; i++) {
    const lo = Math.max(0, i - 119);
    const len = i - lo + 1;
    if (len < 60) continue;
    let cnt = 0;
    for (let j = lo; j <= i; j++) if (series[j].v <= series[i].v) cnt++;
    out.set(series[i].m, cnt / len);
  }
  return out;
}
const gsrSeries = IN.monthly.wb.filter(([m]) => mo(m) >= mo('1968-04')).map(([m, g, s]) => ({ m: mo(m), v: g / s }));
const gsrMap = new Map(gsrSeries.map((o) => [o.m, o.v]));
const PG = percentiles(gsrSeries);

// realized vol
const spx = IN.daily.spx;
const rvDaily = []; // {m, v}
for (let i = 20; i < spx.length; i++) {
  const rets = [];
  for (let j = i - 19; j <= i; j++) rets.push(Math.log(spx[j][1] / spx[j - 1][1]));
  const mean = rets.reduce((a, b) => a + b, 0) / 20;
  const v = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / 19;
  rvDaily.push({ m: mo(spx[i][0]), v: Math.sqrt(v) * Math.sqrt(252) * 100 });
}
function monthlyMean(daily) {
  const acc = new Map();
  for (const { m, v } of daily) { const a = acc.get(m) || [0, 0]; a[0] += v; a[1]++; acc.set(m, a); }
  return [...acc.entries()].sort((a, b) => a[0] - b[0]).map(([m, [s, n]]) => ({ m, v: s / n }));
}
const rvSeries = monthlyMean(rvDaily).filter((o) => o.m >= mo('1960-02') && o.m <= END);
const rvMap = new Map(rvSeries.map((o) => [o.m, o.v]));
const PRV = percentiles(rvSeries);

const ivDaily = [
  ...IN.daily.vxo.filter(([d]) => d <= '1989-12-31').map(([d, v]) => ({ m: mo(d), v })),
  ...IN.daily.vix.filter(([d]) => d >= '1990-01-01').map(([d, v]) => ({ m: mo(d), v })),
];
const ivSeries = monthlyMean(ivDaily).filter((o) => o.m <= END);
const ivMap = new Map(ivSeries.map((o) => [o.m, o.v]));
const PIV = percentiles(ivSeries);

// detrended GSR (E8): GSR / mean of last 36 months incl t (requires full 36 months)
const dtSeries = [];
for (let i = 35; i < gsrSeries.length; i++) {
  let s = 0; for (let j = i - 35; j <= i; j++) s += gsrSeries[j].v;
  dtSeries.push({ m: gsrSeries[i].m, v: gsrSeries[i].v / (s / 36) });
}
const PDT = percentiles(dtSeries);
// Added after cross-check (see CROSSCHECK.md): primary's reading -- fewer than 36 months -> mean of all available
const dtSeriesP = gsrSeries.map((o, i) => { const lo = Math.max(0, i - 35); let s = 0; for (let j = lo; j <= i; j++) s += gsrSeries[j].v; return { m: o.m, v: o.v / (s / (i - lo + 1)) }; });
const PDTP = percentiles(dtSeriesP);

// month-end S&P close (E5 GD)
const meClose = new Map();
for (const [d, p] of spx) meClose.set(mo(d), p);

const ge = (map, m, th) => map.has(m) && map.get(m) >= th - 0; // no reading -> false
const sigOf = (fn) => months.map((m) => (fn(m) ? 1 : 0));
const J = sigOf((m) => ge(PG, m, 0.9) && ge(PRV, m, 0.9));
const VOsig = sigOf((m) => ge(PRV, m, 0.9));
const JI = sigOf((m) => ge(PG, m, 0.9) && ge(PIV, m, 0.9));
const IVonly = sigOf((m) => ge(PIV, m, 0.9));
const Gonly = sigOf((m) => ge(PG, m, 0.9));
const GD = sigOf((m) => {
  if (!ge(PG, m, 0.9)) return false;
  let mx = -Infinity; for (let q = m - 12; q <= m; q++) mx = Math.max(mx, meClose.get(q));
  return meClose.get(m) / mx - 1 <= -0.15;
});
const DTJ = sigOf((m) => ge(PDT, m, 0.9) && ge(PRV, m, 0.9));
const DTJP = sigOf((m) => ge(PDTP, m, 0.9) && ge(PRV, m, 0.9));
const J80 = sigOf((m) => ge(PG, m, 0.8) && ge(PRV, m, 0.8));
const J95 = sigOf((m) => ge(PG, m, 0.95) && ge(PRV, m, 0.95));

// window months: signal at position t -> positions t+a .. t+b, truncated to main window
function windowMask(sig, a = 2, b = 7) {
  const w = new Array(N).fill(0);
  for (let t = 0; t < N; t++) if (sig[t]) for (let q = t + a; q <= t + b; q++) if (q < N) w[q] = 1;
  return w;
}
function runs(mask) {
  const out = []; let s = -1;
  for (let k = 0; k <= N; k++) {
    if (k < N && mask[k]) { if (s < 0) s = k; } else if (s >= 0) { out.push([s, k - 1]); s = -1; }
  }
  return out;
}

// ---------- monthly engine ----------
function simulate(e, s, spread = 0.015, withCost = true) {
  const net = new Array(N), gross = new Array(N);
  let eD = 0, sD = 0, liquidated = false;
  for (let k = 0; k < N; k++) {
    if (e[k] + s[k] >= 2.0) liquidated = true;
    const R = e[k] * r[k] + s[k] * xSilver[k] + (1 - e[k] - s[k]) * c[k] - Math.max(0, e[k] + s[k] - 1) * spread / 12;
    const cost = k === 0 || !withCost ? 0 : 0.001 * (Math.abs(e[k] - eD) + Math.abs(s[k] - sD));
    gross[k] = R;
    net[k] = (1 + R) * (1 - cost) - 1;
    eD = e[k] * (1 + r[k]) / (1 + R);
    sD = s[k] * (1 + xSilver[k]) / (1 + R);
  }
  return { net, gross, liquidated };
}
function stats(net, k0 = 0, k1 = N - 1) {
  let nav = 1, peak = 1, peakK = k0 - 1, mdd = 0, mddPeak = k0 - 1, mddTrough = null, liq = false;
  const ex = [];
  for (let k = k0; k <= k1; k++) {
    nav *= 1 + net[k];
    if (nav <= 0) liq = true;
    if (nav > peak) { peak = nav; peakK = k; }
    const dd = nav / peak - 1;
    if (dd < mdd) { mdd = dd; mddPeak = peakK; mddTrough = k; }
    ex.push(net[k] - c[k]);
  }
  const n = k1 - k0 + 1;
  const mean = ex.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(ex.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1));
  return {
    cagr: Math.pow(nav, 12 / n) - 1, mdd, sharpe: (mean / sd) * Math.sqrt(12), navEnd: nav, months: n,
    mddPeak: ms(START + mddPeak), mddTrough: mddTrough === null ? null : ms(START + mddTrough), liquidated: liq,
  };
}
const kOf = (s) => mo(s) - START;
const SUB = {
  first: [kOf('1973-03'), kOf('1999-12')],
  second: [kOf('2000-01'), kOf('2026-10')],
  from1991: [kOf('1991-01'), kOf('2026-10')],
};

// rule constructors (base exposure outside window, exposure inside)
const ZERO = new Array(N).fill(0);
function rule(mask, inE, inS, baseE = m13) {
  return {
    e: months.map((_, k) => (mask[k] ? inE : baseE[k])),
    s: months.map((_, k) => (mask[k] ? inS : 0)),
  };
}
const C1of = (mask) => rule(mask, 1.3, 0);
const C2of = (mask) => rule(mask, 1.0, 0.3);

const base = {
  M13: { e: m13, s: ZERO },
  BH: { e: new Array(N).fill(1), s: ZERO },
  v22: { e: v22, s: ZERO },
};
function fullReport(ex, spread = 0.015) {
  const sim = simulate(ex.e, ex.s, spread, true);
  const simNC = simulate(ex.e, ex.s, spread, false);
  const st = stats(sim.net);
  return {
    ...st, liquidatedExposure: sim.liquidated, noCost: { cagr: stats(simNC.net).cagr, mdd: stats(simNC.net).mdd },
    sub: Object.fromEntries(Object.entries(SUB).map(([k, [a, b]]) => [k, (({ cagr, mdd, sharpe, mddPeak, mddTrough }) => ({ cagr, mdd, sharpe, mddPeak, mddTrough }))(stats(sim.net, a, b))])),
    avgExposure: ex.e.reduce((a, v, k) => a + v + ex.s[k], 0) / N,
    _net: sim.net,
  };
}
const cagrOf = (ex, spread = 0.015, k0 = 0, k1 = N - 1) => stats(simulate(ex.e, ex.s, spread).net, k0, k1).cagr;
const M13cagr = { 0.015: cagrOf(base.M13, 0.015), 0.03: cagrOf(base.M13, 0.03) };
const M13sub = Object.fromEntries(Object.entries(SUB).map(([k, [a, b]]) => [k, cagrOf(base.M13, 0.015, a, b)]));
const dC = (ex, spread = 0.015) => cagrOf(ex, spread) - M13cagr[spread];

// ---------- daily engine ----------
const spxDays = spx.filter(([d]) => d <= '2026-10-31');
const silverRaw = new Map(IN.daily.gsrYahoo.map(([d, , s]) => [d, s]));
// silver forward-filled onto S&P trading days
const silverOnSpx = new Map();
{ let last = null; const ys = IN.daily.gsrYahoo; let yi = 0;
  for (const [d] of spx) {
    while (yi < ys.length && ys[yi][0] <= d) { last = ys[yi][2]; yi++; }
    silverOnSpx.set(d, last);
  }
}
const divOf = (m) => rMap.get(m).r - (avgPMap.get(m) / avgPMap.get(m - 1) - 1);

// exposures by month ordinal for daily engine
function dailyRun(ex, startMonthStr, spread = 0.015) {
  // start: last trading day close of month before startMonth (startMonth = first held month)
  const m0 = mo(startMonthStr);
  const eAt = (m) => ex.e[m - START], sAt = (m) => ex.s[m - START];
  let i0 = -1;
  for (let i = 0; i < spxDays.length; i++) if (mo(spxDays[i][0]) === m0 - 1) i0 = i;
  let nav = 1, Ve = eAt(m0) * nav, Vs = sAt(m0) * nav, Vc = nav - Ve - Vs;
  const startDate = spxDays[i0][0];
  let peak = 1, peakD = startDate, mdd = 0, mddPeak = startDate, mddTrough = null;
  let i = i0 + 1;
  while (i < spxDays.length) {
    const m = mo(spxDays[i][0]);
    let j = i; while (j < spxDays.length && mo(spxDays[j][0]) === m) j++;
    const n = j - i;
    const e = eAt(m), s = sAt(m), dv = divOf(m), ck = c[m - START];
    for (let d = i; d < j; d++) {
      const [date, P] = spxDays[d];
      const Pp = spxDays[d - 1][1];
      Ve = Ve * (P / Pp + dv / n);
      if (Vs !== 0) {
        const S = silverOnSpx.get(date), Sp = silverOnSpx.get(spxDays[d - 1][0]);
        Vs = Vs * (S / Sp - 0.005 / 12 / n);
      }
      const Vc0 = Vc;
      Vc = Vc0 * (1 + ck / n);
      if (Vc0 < 0) Vc -= Math.abs(Vc0) * spread / 12 / n;
      nav = Ve + Vs + Vc;
      if (nav > peak) { peak = nav; peakD = date; }
      const dd = nav / peak - 1;
      if (dd < mdd) { mdd = dd; mddPeak = peakD; mddTrough = date; }
    }
    // month-end rebalance to next month's target
    if (m + 1 <= END) {
      const e2 = eAt(m + 1), s2 = sAt(m + 1);
      const cost = 0.001 * (Math.abs(e2 * nav - Ve) + Math.abs(s2 * nav - Vs));
      nav -= cost; Ve = e2 * nav; Vs = s2 * nav; Vc = nav - Ve - Vs;
    }
    i = j;
    if (m === END) break;
  }
  const endDate = spxDays[i - 1][0];
  const days = (Date.parse(endDate) - Date.parse(startDate)) / 86400000;
  return { cagr: Math.pow(nav, 365.25 / days) - 1, mdd, mddPeak, mddTrough, start: startDate, end: endDate, navEnd: nav };
}

// ---------- assemble candidate evaluation ----------
const winJ = windowMask(J);
const winJlate = windowMask(J, 3, 8);
const winVO = windowMask(VOsig);
const winJI = windowMask(JI);
const winIV = windowMask(IVonly);

function placebo(sig, ruleOf, obs) {
  const out = [];
  for (let tau = 12; tau <= 632; tau++) {
    const sh = months.map((_, i) => sig[(i - tau + N) % N]);
    out.push(dC(ruleOf(windowMask(sh))));
  }
  const ge = out.filter((d) => d >= obs).length;
  return { p: (1 + ge) / 622, nShifts: out.length, countGE: ge, min: Math.min(...out), max: Math.max(...out), median: [...out].sort((a, b) => a - b)[310] };
}
function concentration(mask, ruleOf, obs) {
  const ws = runs(mask);
  const contrib = ws.map(([a, b]) => {
    const m2 = mask.map((v, k) => (k >= a && k <= b ? 0 : v));
    const d = dC(ruleOf(m2));
    return { start: ms(START + a), end: ms(START + b), months: b - a + 1, dWithout: d, contribution: obs - d };
  });
  const sorted = [...contrib.keys()].sort((x, y) => contrib[y].contribution - contrib[x].contribution);
  const rm = (idx) => { const m2 = mask.map((v, k) => (idx.some((q) => k >= ws[q][0] && k <= ws[q][1]) ? 0 : v)); return dC(ruleOf(m2)); };
  return { windows: contrib, top1: contrib[sorted[0]], dWithoutTop1: rm([sorted[0]]), top2: [contrib[sorted[0]], contrib[sorted[1]]], dWithoutTop2: rm(sorted.slice(0, 2)) };
}
function evaluate(name, mask, ruleOf, opts) {
  const ex = ruleOf(mask);
  const rep = fullReport(ex);
  const d015 = rep.cagr - M13cagr[0.015];
  const d030 = dC(ex, 0.03);
  const stress = stats(simulate(ex.e, ex.s, 0.03).net);
  const subD = Object.fromEntries(Object.keys(SUB).map((k) => [k, rep.sub[k].cagr - M13sub[k]]));
  const late = dC(ruleOf(opts.lateMask));
  const plc = placebo(opts.sig, (m) => ruleOf(m), d015);
  const conc = concentration(mask, ruleOf, d015);
  const ws = runs(mask);
  const Kbar = rep.avgExposure;
  const kRep = fullReport({ e: new Array(N).fill(Kbar), s: ZERO });
  const v1ex = ruleOf(opts.v1Mask);
  const v1 = stats(simulate(v1ex.e, v1ex.s).net, ...SUB.from1991).cagr - M13sub.from1991;
  delete rep._net; delete kRep._net;
  return {
    name, cagr: rep.cagr, mdd: rep.mdd, mddPeak: rep.mddPeak, mddTrough: rep.mddTrough, sharpe: rep.sharpe, noCost: rep.noCost, avgExposure: Kbar,
    sub: rep.sub, dCAGR: d015, dCAGR_spread030: d030, stress030: { cagr: stress.cagr, mdd: stress.mdd },
    dSub: subD, dLate: late, placebo: plc, concentration: conc,
    nSignalMonths: opts.sig.reduce((a, b) => a + b, 0), nWindows: ws.length, nWindowMonths: mask.reduce((a, b) => a + b, 0),
    windowList: ws.map(([a, b]) => [ms(START + a), ms(START + b)]),
    Kbar: { K: Kbar, cagr: kRep.cagr, mdd: kRep.mdd, sharpe: kRep.sharpe },
    v1dCAGR_from1991: v1, liquidated: rep.liquidated || rep.liquidatedExposure,
    _ex: ex,
  };
}
const C1 = evaluate('C1', winJ, C1of, { sig: J, lateMask: winJlate, v1Mask: winJI });
const C2 = evaluate('C2', winJ, C2of, { sig: J, lateMask: winJlate, v1Mask: winJI });
const VO = evaluate('VO', winVO, C1of, { sig: VOsig, lateMask: windowMask(VOsig, 3, 8), v1Mask: winIV });

// Holm across C1, C2
{
  const ps = [['C1', C1.placebo.p], ['C2', C2.placebo.p]].sort((a, b) => a[1] - b[1]);
  const a1 = Math.min(1, ps[0][1] * 2), a2 = Math.max(a1, Math.min(1, ps[1][1]));
  const adj = { [ps[0][0]]: a1, [ps[1][0]]: a2 };
  C1.placebo.holm = adj.C1; C2.placebo.holm = adj.C2;
}

const ctrl = {
  BH: fullReport(base.BH), M13: fullReport(base.M13), v22: fullReport(base.v22),
};
for (const k of Object.keys(ctrl)) delete ctrl[k]._net;
ctrl.BH.stress030 = stats(simulate(base.BH.e, base.BH.s, 0.03).net);
ctrl.M13.stress030 = stats(simulate(base.M13.e, base.M13.s, 0.03).net);
ctrl.v22.stress030 = stats(simulate(base.v22.e, base.v22.s, 0.03).net);

// daily runs
const daily = {
  from1973: {
    C1: dailyRun(C1._ex, '1973-03'), M13: dailyRun(base.M13, '1973-03'), BH: dailyRun(base.BH, '1973-03'), VO: dailyRun(VO._ex, '1973-03'),
  },
  from2000: {
    C2: dailyRun(C2._ex, '2000-09'), C1: dailyRun(C1._ex, '2000-09'), M13: dailyRun(base.M13, '2000-09'), BH: dailyRun(base.BH, '2000-09'),
  },
};

// ---------- gates ----------
function gates(X, which) {
  const dly = which === 'C2' ? { c: daily.from2000.C2, bh: daily.from2000.BH, m13: daily.from2000.M13 }
    : which === 'C1' ? { c: daily.from1973.C1, bh: daily.from1973.BH, m13: daily.from1973.M13 }
      : { c: daily.from1973.VO, bh: daily.from1973.BH, m13: daily.from1973.M13 };
  const g = {};
  g.G1_monthly = X.cagr > ctrl.BH.cagr && X.mdd > ctrl.BH.mdd;
  g.G1_daily = dly.c.cagr > dly.bh.cagr && dly.c.mdd > dly.bh.mdd;
  g.G1 = g.G1_monthly && g.G1_daily;
  g.G2 = X.dCAGR > 0 && X.dCAGR_spread030 >= 0;
  g.G3_monthly = X.mdd >= ctrl.M13.mdd - 0.02;
  g.G3_daily = dly.c.mdd >= dly.m13.mdd - 0.02;
  g.G3 = g.G3_monthly && g.G3_daily;
  g.G4 = X.dSub.first > 0 && X.dSub.second > 0;
  g.G5 = X.dLate > 0;
  const p = which === 'VO' ? X.placebo.p : X.placebo.holm;
  g.G6 = p <= 0.10;
  g.G7 = X.concentration.dWithoutTop1 > 0;
  g.G8 = X.nWindows >= 8;
  if (which === 'C1') g.G9 = X.dCAGR > VO.dCAGR;
  if (which === 'C2') g.G9prime = X.dCAGR > C1.dCAGR;
  if (which === 'VO') g.G9_VOvsC1_info = null;
  g.G10 = X.cagr > X.Kbar.cagr && X.mdd > X.Kbar.mdd;
  g.V1_veto = X.v1dCAGR_from1991 < 0;
  const core = ['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8', 'G10'].every((k) => g[k]) && !g.V1_veto;
  const g9 = which === 'C1' ? g.G9 : which === 'C2' ? g.G9prime : true;
  let grade;
  if (!core) grade = '证伪：不通过';
  else if (!g9) grade = which === 'C2' ? '不通过：白银没有胜过标普' : '不通过：作用来自波动，不是金银比';
  else {
    const strong = X.placebo.holm <= 0.05 && X.dCAGR_spread030 >= 0.005 && X.concentration.dWithoutTop2 > 0;
    grade = strong ? '历史未证伪（强）' : '历史未证伪';
  }
  g.strong_checks = { holm_le_005: (which === 'VO' ? X.placebo.p : X.placebo.holm) <= 0.05, d030_ge_0005: X.dCAGR_spread030 >= 0.005, dWithoutTop2_gt0: X.concentration.dWithoutTop2 > 0 };
  return { gates: g, grade, pageStatus: 'fail', daily: dly };
}
const gC1 = gates(C1, 'C1'), gC2 = gates(C2, 'C2'), gVO = gates(VO, 'VO');

// ---------- report-only items ----------
function quick(name, ex, baseName = 'M13') {
  const rep = fullReport(ex); delete rep._net;
  const baseC = baseName === 'M13' ? ctrl.M13.cagr : ctrl[baseName].cagr;
  return { name, cagr: rep.cagr, mdd: rep.mdd, sharpe: rep.sharpe, dCAGR_vsM13: rep.cagr - ctrl.M13.cagr, dCAGR_vsBase: rep.cagr - baseC, base: baseName, sub: rep.sub, avgExposure: rep.avgExposure };
}
const nW = (mask) => runs(mask).length;
const E = {
  E1_Gonly: { ...quick('E1', C1of(windowMask(Gonly))), nSignalMonths: Gonly.reduce((a, b) => a + b), nWindows: nW(windowMask(Gonly)) },
  E3_JI: { ...quick('E3', C1of(winJI)), nSignalMonths: JI.reduce((a, b) => a + b), nWindows: nW(winJI), windowList: runs(winJI).map(([a, b]) => [ms(START + a), ms(START + b)]), dCAGR_from1991: C1.v1dCAGR_from1991, C2_dCAGR_from1991: C2.v1dCAGR_from1991 },
  E4_hold3: quick('E4-3', C1of(windowMask(J, 2, 4))),
  E4_hold12: quick('E4-12', C1of(windowMask(J, 2, 13))),
  E4_C2_hold3: quick('E4-C2-3', C2of(windowMask(J, 2, 4))),
  E4_C2_hold12: quick('E4-C2-12', C2of(windowMask(J, 2, 13))),
  E5_GD: { ...quick('E5', C1of(windowMask(GD))), nSignalMonths: GD.reduce((a, b) => a + b), nWindows: nW(windowMask(GD)) },
  E6_BHbase: quick('E6', rule(winJ, 1.3, 0, base.BH.e), 'BH'),
  E8_detrended: { ...quick('E8', C1of(windowMask(DTJ))), nSignalMonths: DTJ.reduce((a, b) => a + b), nWindows: nW(windowMask(DTJ)) },
  E8_detrended_partial36_postCrosscheck: { ...quick('E8-partial', C1of(windowMask(DTJP))), nSignalMonths: DTJP.reduce((a, b) => a + b), nWindows: nW(windowMask(DTJP)), note: 'added after cross-check: 36-month mean uses all available months when fewer than 36 (primary run.py reading)' },
  E10_v22base: quick('E10', rule(winJ, 1.0, 0, v22), 'v22'),
  E11_th080: { ...quick('E11-0.80', C1of(windowMask(J80))), nWindows: nW(windowMask(J80)) },
  E11_th095: { ...quick('E11-0.95', C1of(windowMask(J95))), nWindows: nW(windowMask(J95)) },
};

// ---------- E9 event table ----------
function zigzag(th = 0.15, from = '1968-01-01') {
  const d = spx.filter(([x]) => x >= from);
  const segs = []; let state = 'up', hi = d[0][1], hiD = d[0][0], lo = null, loD = null;
  for (const [x, p] of d) {
    if (state === 'up') {
      if (p > hi) { hi = p; hiD = x; } else if (p <= hi * (1 - th)) { state = 'down'; lo = p; loD = x; }
    } else {
      if (p < lo) { lo = p; loD = x; } else if (p >= lo * (1 + th)) { segs.push({ peak: hiD, peakClose: hi, bottom: loD, bottomClose: lo, decline: lo / hi - 1 }); state = 'up'; hi = p; hiD = x; }
    }
  }
  return segs;
}
const Jmap = new Map(months.map((m, k) => [m, J[k]]));
const wbS = (m) => (wbMap.has(m) ? wbMap.get(m).s : null);
const spxIdx = new Map(spx.map(([d], i) => [d, i]));
const events = zigzag().map((sg) => {
  const mT = mo(sg.bottom);
  const inMain = (m) => m >= START && m <= END;
  let sigNear = null;
  if (inMain(mT - 3) || inMain(mT + 1)) { sigNear = false; for (let q = mT - 3; q <= mT + 1; q++) if (Jmap.get(q)) sigNear = true; }
  let firstJ = null; for (let q = mT - 6; q <= mT + 6; q++) if (Jmap.get(q)) { firstJ = q - mT; break; }
  const mret = (h) => {
    if (mT + h > END) return null;
    const sv = wbS(mT + h) / wbS(mT) - 1;
    if (!rMap.has(mT + 1)) return { spx: null, silver: sv, silverMinusSpx: null }; // S&P monthly returns start 1972-01 -> "—"
    let sp = 1; for (let q = mT + 1; q <= mT + h; q++) sp *= 1 + rMap.get(q).r;
    return { spx: sp - 1, silver: sv, silverMinusSpx: sv - (sp - 1) };
  };
  const dret = (h) => {
    if (sg.bottom < '2000-09-01') return null;
    const i = spxIdx.get(sg.bottom); if (i + h >= spx.length) return null;
    const sp = spx[i + h][1] / spx[i][1] - 1;
    const sv = silverOnSpx.get(spx[i + h][0]) / silverOnSpx.get(sg.bottom) - 1;
    return { spx: sp, silver: sv, silverMinusSpx: sv - sp, endDate: spx[i + h][0] };
  };
  return {
    ...sg, bottomMonth: ms(mT), gsr: gsrMap.get(mT) ?? null, PG: PG.get(mT) ?? null, PRV: PRV.get(mT) ?? null, PIV: PIV.get(mT) ?? null,
    signalFired_mT_minus3_to_plus1: sigNear, firstJ_rel_months: firstJ,
    monthly3: mret(3), monthly6: mret(6), daily63: dret(63), daily126: dret(126),
  };
});
const windowSilver = runs(winJ).map(([a, b]) => {
  let sv = 1, sp = 1, wins = 0;
  for (let k = a; k <= b; k++) {
    const xs = wbMap.get(START + k).s / wbMap.get(START + k - 1).s - 1;
    sv *= 1 + xs; sp *= 1 + r[k]; if (xs > r[k]) wins++;
  }
  return { start: ms(START + a), end: ms(START + b), months: b - a + 1, silver: sv - 1, spx: sp - 1, silverMinusSpx: sv - sp, silverWinMonths: wins };
});

// ---------- signal table ----------
const signalMonths = months.filter((_, k) => J[k]).map(ms);

const strip = (o) => { const { _ex, ...rest } = o; return rest; };
const summ = (X, G) => ({
  cagr: X.cagr, mdd: X.mdd, sharpe: X.sharpe, dCAGR: X.dCAGR, dCAGR_spread030: X.dCAGR_spread030,
  dFirstHalf: X.dSub.first, dSecondHalf: X.dSub.second, dFrom1991: X.dSub.from1991, dLate: X.dLate,
  placeboP: X.placebo.p, holmP: X.placebo.holm ?? null, dWithoutTop1: X.concentration.dWithoutTop1, dWithoutTop2: X.concentration.dWithoutTop2,
  top1Window: X.concentration.top1.start, nWindows: X.nWindows, Kbar: X.Kbar.K, KbarCagr: X.Kbar.cagr, KbarMdd: X.Kbar.mdd,
  v1dCAGR_from1991: X.v1dCAGR_from1991, dailyCagr: G.daily.c.cagr, dailyMdd: G.daily.c.mdd,
  dailyBHcagr: G.daily.bh.cagr, dailyBHmdd: G.daily.bh.mdd, dailyM13cagr: G.daily.m13.cagr, dailyM13mdd: G.daily.m13.mdd,
  gates: G.gates, grade: G.grade,
});
const out = {
  summary: {
    controls: { BH: { cagr: ctrl.BH.cagr, mdd: ctrl.BH.mdd }, M13: { cagr: ctrl.M13.cagr, mdd: ctrl.M13.mdd }, v22: { cagr: ctrl.v22.cagr, mdd: ctrl.v22.mdd } },
    C1: summ(C1, gC1), C2: summ(C2, gC2), VO: summ(VO, gVO),
    G9_margin_C1minusVO: C1.dCAGR - VO.dCAGR, G9prime_margin_C2minusC1: C2.dCAGR - C1.dCAGR,
  },
  meta: {
    study: 'L-060', implementation: 'independent second implementation (Node.js), from PREREG v2 + CLARIFY-1 only',
    inputs: { gsrVix: SHA_IN, returnObjective: SHA_RO }, N, window: ['1973-03', '2026-10'],
    signalChecks: { JsignalMonths: signalMonths.length, JwindowCount: runs(winJ).length, JwindowMonths: winJ.reduce((a, b) => a + b), VOsignalMonths: VOsig.reduce((a, b) => a + b), VOwindows: runs(winVO).length, JIsignalMonths: JI.reduce((a, b) => a + b), JIwindows: runs(winJI).length },
    JsignalMonths: signalMonths,
  },
  controls: {
    BH: ctrl.BH, M13: ctrl.M13, v22: ctrl.v22,
    daily: { from1973: { M13: daily.from1973.M13, BH: daily.from1973.BH }, from2000: { M13: daily.from2000.M13, BH: daily.from2000.BH, C1: daily.from2000.C1 } },
  },
  C1: { ...strip(C1), daily: daily.from1973.C1, ...gC1, daily: undefined, dailyRuns: gC1.daily },
  C2: { ...strip(C2), ...gC2, daily: undefined, dailyRuns: gC2.daily },
  VO: { ...strip(VO), ...gVO, daily: undefined, dailyRuns: gVO.daily, note: 'report item E0; placebo p uncorrected; V1-type uses P_IV>=0.90 alone (CLARIFY-1 #5)' },
  holm: { C1: C1.placebo.holm, C2: C2.placebo.holm, rawC1: C1.placebo.p, rawC2: C2.placebo.p },
  reportOnly: E,
  E9: { events, C1windowsSilverVsSpx: windowSilver },
};
writeFileSync(join(HERE, 'results.json'), JSON.stringify(out, (k, v) => (v === undefined ? undefined : v), 2));

const pct = (x) => (x * 100).toFixed(3) + '%';
console.log('J months', signalMonths.length, 'windows', runs(winJ).length, 'win months', winJ.reduce((a, b) => a + b));
console.log('BH', pct(ctrl.BH.cagr), pct(ctrl.BH.mdd), '| M13', pct(ctrl.M13.cagr), pct(ctrl.M13.mdd), '| v22', pct(ctrl.v22.cagr), pct(ctrl.v22.mdd));
for (const [X, G] of [[C1, gC1], [C2, gC2], [VO, gVO]]) {
  console.log(X.name, pct(X.cagr), pct(X.mdd), 'dCAGR', pct(X.dCAGR), 'd030', pct(X.dCAGR_spread030), 'halves', pct(X.dSub.first), pct(X.dSub.second), 'late', pct(X.dLate),
    'p', X.placebo.p.toFixed(4), 'holm', X.placebo.holm?.toFixed(4), '-top1', pct(X.concentration.dWithoutTop1), '-top2', pct(X.concentration.dWithoutTop2), 'K', X.Kbar.K.toFixed(4), pct(X.Kbar.cagr), pct(X.Kbar.mdd), 'V1', pct(X.v1dCAGR_from1991));
  console.log('  daily', pct(G.daily.c.cagr), pct(G.daily.c.mdd), 'bh', pct(G.daily.bh.cagr), pct(G.daily.bh.mdd), 'm13', pct(G.daily.m13.cagr), pct(G.daily.m13.mdd));
  console.log('  ', JSON.stringify(G.gates), G.grade);
}
