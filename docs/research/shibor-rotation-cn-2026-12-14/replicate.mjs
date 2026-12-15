import { readFileSync, writeFileSync } from 'fs';
import { gunzipSync } from 'zlib';
import { fileURLToPath } from 'url';
import { join, dirname } from 'path';

const dir = dirname(fileURLToPath(import.meta.url));
const inp = JSON.parse(gunzipSync(readFileSync(join(dir, 'inputs.json.gz'))));

// calendar from H00300
const cal = inp.csi_H00300.map(r => r[0]).sort();
const calIdx = new Map(cal.map((d, i) => [d, i]));
const N = cal.length;

function ffill(raw) {
  const m = new Map(raw.map(([d, v]) => [d, +v]));
  const p = new Float64Array(N);
  let last = NaN;
  for (let i = 0; i < N; i++) { const v = m.get(cal[i]); if (v !== undefined) last = v; p[i] = last; }
  return p;
}

const pG = ffill(inp.cni_399606), pD1 = ffill(inp.csi_H00922);
const pD2 = ffill(inp.csi_H20269), pH = ffill(inp.csi_H00300);

function rets(p) {
  const r = new Float64Array(N);
  for (let i = 1; i < N; i++) r[i] = p[i] / p[i - 1] - 1;
  return r;
}
const rG = rets(pG), rD1 = rets(pD1), rD2 = rets(pD2), rH = rets(pH);

// month-ends: last trading day of each YYYY-MM, excluding incomplete Dec 2026
const mends = [];
for (let i = 0; i < N; i++)
  if (i + 1 === N || cal[i + 1].slice(0, 7) !== cal[i].slice(0, 7)) mends.push(cal[i]);
const mendsF = mends.filter(d => d <= '2026-11-30');

// shibor: last quote dated <= d
const shd = inp.shibor_3m.map(r => r[0]).sort();
const shm = new Map(inp.shibor_3m.map(([d, v]) => [d, +v]));
function shibAt(d) {
  let lo = 0, hi = shd.length - 1, a = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (shd[m] <= d) { a = m; lo = m + 1; } else hi = m - 1; }
  return a >= 0 ? shm.get(shd[a]) : NaN;
}

function sig(i) {
  if (i < 2) return null;
  const s0 = Math.round(shibAt(mendsF[i - 2]) * 10000);
  const s1 = Math.round(shibAt(mendsF[i - 1]) * 10000);
  const s2 = Math.round(shibAt(mendsF[i]) * 10000);
  return 3 * s2 <= s0 + s1 + s2 ? 'G' : 'D';
}

// build execution schedule; offset=1→first trading day after m-end, 2→second
function buildSch(offset) {
  const ai = mendsF.indexOf('2010-06-30') - 1; // CLARIFY-2：含 2010-05 月末，使晚一天口径在锚点前也有执行日
  const sch = [];
  for (let i = ai; i < mendsF.length; i++) {
    const s = sig(i); if (!s) continue;
    const ci = calIdx.get(mendsF[i]) + offset;
    if (ci < N && cal[ci] <= '2026-11-30') sch.push({ d: cal[ci], leg: s });
  }
  return sch;
}
const sch1 = buildSch(1), sch2 = buildSch(2);

const WIN_S = '2010-07-01', WIN_E = '2026-11-30';
const wsI = calIdx.get(WIN_S), weI = calIdx.get(WIN_E);
const nMain = weI - wsI; // number of daily returns
const calYrs = (new Date(WIN_E) - new Date(WIN_S)) / 86400000 / 365.25;
const T = nMain / calYrs; // trading days per calendar year (constant for all windows)

function cagr(arr) {
  let p = 1; for (const r of arr) p *= (1 + r);
  return Math.pow(p, T / arr.length) - 1;
}
function mdd(arr) {
  let peak = 1, nav = 1, mx = 0;
  for (const r of arr) {
    nav *= (1 + r);
    if (nav > peak) peak = nav;
    const d = (peak - nav) / peak; if (d > mx) mx = d;
  }
  return mx;
}

const FEE = 0.005 / 244;

// simulate portfolio; returns Float64Array of length nMain (2010-07-02..2026-11-30)
function simulate(legD, sch, mode, kappa) {
  const execMap = new Map(sch.map(e => [e.d, e]));
  // initial position: last exec <= WIN_S; default to first exec's target
  let initLeg = sch[0].leg;
  for (const e of sch) { if (e.d <= WIN_S) initLeg = e.leg; else break; }
  let wG = mode === 'C' ? (initLeg === 'G' ? 1 : 0) : 0.5;
  let wD = 1 - wG;
  const out = new Float64Array(nMain);
  let first = true;
  for (let i = wsI + 1; i <= weI; i++) {
    const rg = rG[i], rd = legD[i];
    const pgN = wG * (1 + rg - FEE), pdN = wD * (1 + rd - FEE);
    const navN = pgN + pdN;
    const f0 = first ? 1 - kappa : 1; // CLARIFY-2：建仓成本在锚点收盘付，之后再复利
    first = false;
    let dr = f0 * navN - 1;
    const exec = execMap.get(cal[i]);
    if (exec) {
      const tG = mode === 'C' ? (exec.leg === 'G' ? 1 : 0) : 0.5;
      const tD = 1 - tG;
      const dwG = navN > 0 ? pgN / navN : wG;
      dr = f0 * navN * (1 - kappa * (Math.abs(tG - dwG) + Math.abs(tD - (1 - dwG)))) - 1;
      wG = tG; wD = tD;
    } else {
      wG = navN > 0 ? pgN / navN : wG; wD = 1 - wG;
    }
    out[i - wsI - 1] = dr;
  }
  return out;
}

function runPair(legD, sch, kappa = 0.001) {
  return { C: simulate(legD, sch, 'C', kappa), B: simulate(legD, sch, 'B', kappa) };
}

const { C: rC1, B: rB1 } = runPair(rD1, sch1);
const { C: rC2, B: rB2 } = runPair(rD2, sch1);
const rHw = rH.slice(wsI + 1, weI + 1); // Float64Array

function sc(cC, mC, cX, mX) { return 100 * ((cC - cX) - (mC - mX)); }
function navFinal(arr) { let p = 1; for (const r of arr) p *= (1 + r); return p; }

function subStats(arr, s, e) {
  const sub = arr.slice(s, e);
  return { cagr: cagr(sub), mdd: mdd(sub) };
}

function computeR3(legD, sch, cagr0) {
  sch = sch.filter(e => e.d >= WIN_S); // CLARIFY-2：平移只用锚点及之后的持有段
  const M = sch.length, labels = sch.map(e => e.leg);
  let K = 0, cnt = 0;
  for (let k = 3; k <= M - 3; k++) {
    K++;
    const shifted = labels.map((_, i) => labels[(i + k) % M]);
    const newSch = sch.map((e, i) => ({ ...e, leg: shifted[i] }));
    if (cagr(simulate(legD, newSch, 'C', 0.001)) >= cagr0 - 1e-15) cnt++;
  }
  return { p: (1 + cnt) / (K + 1), K, M };
}

function computeR4(rCa, rBa) {
  const years = Array.from({ length: nMain }, (_, j) => cal[wsI + 1 + j].slice(0, 4));
  const ySet = [...new Set(years)];
  let best = null, bestD = -Infinity;
  for (const y of ySet) {
    let lc = 0, lb = 0;
    for (let j = 0; j < nMain; j++) if (years[j] === y) { lc += Math.log1p(rCa[j]); lb += Math.log1p(rBa[j]); }
    if (lc - lb > bestD) { bestD = lc - lb; best = y; }
  }
  const noC = [], noB = [];
  for (let j = 0; j < nMain; j++) if (years[j] !== best) { noC.push(rCa[j]); noB.push(rBa[j]); }
  return { bestYear: best, C: cagr(noC), B: cagr(noB), pass: cagr(noC) > cagr(noB) };
}

function computeCand(rCa, rBa, legD, schM, schR2) {
  const Hm = { cagr: cagr(rHw), mdd: mdd(rHw) };
  const C = { cagr: cagr(rCa), mdd: mdd(rCa), final: navFinal(rCa) };
  const B = { cagr: cagr(rBa), mdd: mdd(rBa), final: navFinal(rBa) };
  const svH = sc(C.cagr, C.mdd, Hm.cagr, Hm.mdd);
  const svB = sc(C.cagr, C.mdd, B.cagr, B.mdd);
  const G1 = svH > 0 && C.cagr >= Hm.cagr - 0.01;
  const G2 = C.cagr > B.cagr && svB > 0;

  // R1: two halves
  const h = Math.floor(nMain / 2);
  const h1 = { C: subStats(rCa, 0, h), B: subStats(rBa, 0, h), H: subStats(rHw, 0, h) };
  const h2 = { C: subStats(rCa, h, nMain), B: subStats(rBa, h, nMain), H: subStats(rHw, h, nMain) };
  const R1 = {
    pass: (h1.C.cagr > h1.B.cagr && sc(h1.C.cagr, h1.C.mdd, h1.H.cagr, h1.H.mdd) > 0) &&
      (h2.C.cagr > h2.B.cagr && sc(h2.C.cagr, h2.C.mdd, h2.H.cagr, h2.H.mdd) > 0),
    halves: [h1, h2]
  };

  // R2
  const { C: rCr2, B: rBr2 } = runPair(legD, schR2);
  const Cr2 = { cagr: cagr(rCr2), mdd: mdd(rCr2) }, Br2 = { cagr: cagr(rBr2), mdd: mdd(rBr2) };
  const R2 = {
    pass: sc(Cr2.cagr, Cr2.mdd, Hm.cagr, Hm.mdd) > 0 && Cr2.cagr >= Hm.cagr - 0.01 &&
      Cr2.cagr > Br2.cagr && sc(Cr2.cagr, Cr2.mdd, Br2.cagr, Br2.mdd) > 0,
    C: Cr2, B: Br2
  };

  // R4
  const R4 = computeR4(rCa, rBa);

  // R5
  const { C: rCr5, B: rBr5 } = runPair(legD, schM, 0.002);
  const Cr5 = { cagr: cagr(rCr5), mdd: mdd(rCr5) }, Br5 = { cagr: cagr(rBr5), mdd: mdd(rBr5) };
  const R5 = {
    pass: sc(Cr5.cagr, Cr5.mdd, Hm.cagr, Hm.mdd) > 0 && Cr5.cagr >= Hm.cagr - 0.01 &&
      Cr5.cagr > Br5.cagr && sc(Cr5.cagr, Cr5.mdd, Br5.cagr, Br5.mdd) > 0,
    C: Cr5, B: Br5
  };

  // R6: subwindow from 2018-01-02
  const r6i = cal.findIndex(d => d >= '2018-01-02') - (wsI + 1);
  const Cr6 = subStats(rCa, r6i, nMain), Br6 = subStats(rBa, r6i, nMain), Hr6 = subStats(rHw, r6i, nMain);
  const R6 = { pass: Cr6.cagr > Br6.cagr && sc(Cr6.cagr, Cr6.mdd, Hr6.cagr, Hr6.mdd) > 0, C: Cr6, B: Br6, H: Hr6 };

  // R3
  const r3 = computeR3(legD, schM, C.cagr);

  // switches (initial build not counted)
  let sw = 0, prev = null;
  for (const e of schM) { if (prev !== null && e.leg !== prev) sw++; prev = e.leg; }

  return { C, B, scoreVsH: svH, scoreVsB: svB, G1, G2, _r3: r3, R1, R2, R4, R5, R6, switches: sw };
}

const res1 = computeCand(rC1, rB1, rD1, sch1, sch2);
const res2 = computeCand(rC2, rB2, rD2, sch1, sch2);

// Holm correction over {0.220, 0.045, p_C1, p_C2}
function holm4(ps) {
  const m = 4, idx = ps.map((p, i) => ({ p, i })).sort((a, b) => a.p - b.p);
  const adj = new Array(m); let rm = 0;
  for (let j = 0; j < m; j++) { rm = Math.max(rm, (m - j) * idx[j].p); adj[idx[j].i] = Math.min(1, rm); }
  return adj;
}
const adjArr = holm4([0.220, 0.045, res1._r3.p, res2._r3.p]);

function finalize(r, adjP) {
  const { _r3, ...rest } = r;
  const G3 = adjP <= 0.10;
  const R3 = { ..._r3, pHolm: adjP };
  const allR = r.R1.pass && r.R2.pass && r.R4.pass && r.R5.pass && r.R6.pass;
  const verdict = r.G1 && r.G2 && G3 ? (allR ? '历史未证伪' : '部分成立（历史）') : '不通过';
  return { ...rest, G3, R3, verdict };
}

const C1 = finalize(res1, adjArr[2]);
const C2 = finalize(res2, adjArr[3]);

// current signal (last full month-end)
const lmi = mendsF.length - 1;
const current = {
  m: mendsF[lmi],
  s: [shibAt(mendsF[lmi - 2]), shibAt(mendsF[lmi - 1]), shibAt(mendsF[lmi])],
  leg: sig(lmi)
};

const H = { cagr: cagr(rHw), mdd: mdd(rHw) };
const out = { H, C1, C2, current };
writeFileSync(join(dir, 'replication.json'), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
